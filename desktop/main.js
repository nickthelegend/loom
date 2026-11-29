import { mainWindowLifecycle } from './window-lifecycle.js';
import { createTray, allowedWorkspaceSender, popoutUrl } from "./tray.js";
import { Tray, nativeImage } from "electron";
// Loom desktop — a thin Electron shell around the daemon's web app.
// Our own code: it starts the loom daemon and loads the same /app surface the
// phone and browser use. No IDE, no editor — the continuity layer, on desktop.
// BrowserView / webview-guard approach: Nuphos (Apache-2.0, © 2026 Zeabur Inc.).

import { readShortcuts } from "./shortcuts.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, Notification, screen, session, shell } from "electron";
import { daemonLogPath, prepareAppUrl, readDaemonConfig } from "./loom-app.js";
import { failedPage, startingPage } from "./pages.js";
import { createPet, petEnabled } from "./pet-window.js";
import { checkForUpdates } from "./updater.js";
import { attachGuard, BROWSER_PARTITION, guardBrowserSession, guardWebview } from "./webview-guard.js";

const PRELOAD = fileURLToPath(new URL("./preload.cjs", import.meta.url));
// The Loom mark. The packaged app gets its icon from electron-builder, but in
// dev (`electron .`) macOS shows the default Electron icon unless we set it, so
// the dock + window carry the same logo as the phone and the web app.
const ICON = fileURLToPath(new URL("./build/icon.png", import.meta.url));
// Name the app — dock, menu bar, About. Matches the packaged productName so the
// dev shell (`electron .`) and the built app read the same "Loom Desktop".
app.setName("Loom Desktop");

// Orca-style chrome: the window background matches the app canvas so there is
// no flash while the daemon spins up (#0a0a0a dark / #ffffff light).
const BG = "#0a0a0a";
let win = null;
let quickWindow = null;
const liveMain = mainWindowLifecycle(() => win, createWindow);
let appOrigin = null;
let pet = null;
let tray = null;
const chatWindows = new Set();

// Guard guests at creation, before their first navigation can begin.
app.on("web-contents-created", (_event, contents) => {
  if (contents.getType() === "webview") guardWebview(contents);
});

// One Loom per machine: a second launch focuses the window that's already
// open instead of racing it for the daemon.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => { if (app.isReady()) void openTrayChat(null); });
}

// The window comes back where you left it. A saved rect that no longer fits a
// display (monitor unplugged) is ignored rather than opened off-screen.
const STATE_FILE = () => path.join(app.getPath("userData"), "window-state.json");

function savedBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(STATE_FILE(), "utf8"));
    const visible = screen.getAllDisplays().some(({ workArea: a }) =>
      b.x >= a.x - 40 && b.y >= a.y - 40 && b.x + 200 <= a.x + a.width && b.y + 100 <= a.y + a.height,
    );
    return visible && b.width >= 600 && b.height >= 400 ? b : null;
  } catch {
    return null;
  }
}

function persistBounds(w) {
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (w.isDestroyed() || w.isMinimized() || w.isFullScreen()) return;
      try {
        fs.writeFileSync(STATE_FILE(), JSON.stringify({ ...w.getBounds(), maximized: w.isMaximized() }));
      } catch {
        /* losing a window position is not worth an error */
      }
    }, 400);
  };
  w.on("resize", save);
  w.on("move", save);
  w.on("close", save);
}

/** Tell the web app a native menu item was chosen (see preload's onMenu). */
async function menuAction(action) {
  const focused = BrowserWindow.getFocusedWindow();
  const target = focused && !focused.isDestroyed() ? focused : await liveMain();
  if (action === "r4:popout" && chatWindows.has(target)) return;
  target?.webContents.send("loom:menu", action);
}

async function createWindow() {
  // Orca-style: fill the work area on launch (never larger than the display).
  const area = screen.getPrimaryDisplay().workAreaSize;
  const saved = savedBounds();
  win = new BrowserWindow({
    width: saved?.width ?? Math.min(1512, area.width),
    height: saved?.height ?? Math.min(945, area.height),
    ...(saved ? { x: saved.x, y: saved.y } : {}),
    minWidth: 600,
    minHeight: 400,
    backgroundColor: BG,
    title: "Loom Desktop",
    icon: ICON,
    acceptFirstMouse: true,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    // Centered in the web app's 40px title strips (light center = 20, radius 6).
    ...(process.platform === "darwin" ? { trafficLightPosition: { x: 16, y: 14 } } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: PRELOAD,
      webviewTag: true,
    },
  });

  win.on("focus", buildMenu);
  win.webContents.on("will-attach-webview", attachGuard);

  if (saved?.maximized) win.maximize();
  // The tray and popped-out chats remain reachable after closing the main window.
  const main = win;
  win.on("closed", () => { if (win === main) win = null; if (process.platform !== "darwin" && !tray?.state().enabled && !chatWindows.size) app.quit(); });
  persistBounds(win);
  attachContextMenu(win.webContents);

  // Open external links (docs, github) in the real browser, not the shell.
  // Only this machine's own pages may open inside it — compared by parsed
  // hostname, because "http://localhost.evil.com" starts with
  // "http://localhost". The preview's "Open in browser" names its window
  // "loom-external", which always means the real browser, local or not.
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    let u = null;
    try { u = new URL(url); } catch { /* not a url at all */ }
    if (!u) return { action: "deny" };
    // No popup opens inside Loom, loopback included: a child window would
    // inherit this window's preload (window.loomNative), so a page in the
    // preview could reach the shell through it. Every link goes to the real
    // browser; a dev server's OAuth popup works there just the same.
    void frameName;
    // Only the schemes a browser or mail client is for — never file:, or a
    // custom scheme that launches some other app with arguments from a page.
    if (u.protocol === "http:" || u.protocol === "https:" || u.protocol === "mailto:") void shell.openExternal(u.href);
    return { action: "deny" };
  });

  main.webContents.on('will-navigate', (event, url) => {
    if (url === 'https://loom-retry.invalid/') { event.preventDefault(); void loadMain(); }
  });
  let mainLoading = false;
  async function loadMain(){
    if (mainLoading || main.isDestroyed()) return; mainLoading = true;
    try {
      await main.loadURL(startingPage(BG)).catch(() => {});
      const { url } = await prepareAppUrl();
      if (main.isDestroyed()) return;
      appOrigin = new URL(url).origin;
      await main.loadURL(url);
      void tray?.refresh();
    } catch (err) {
      if (!main.isDestroyed()) await main.loadURL(failedPage(BG, err, { packaged: app.isPackaged, logPath: daemonLogPath() }));
    } finally { mainLoading = false; }
  }
  await loadMain();
}

/**
 * The menu bar: everything the app can do, where a desktop app keeps it, with
 * the shortcut beside it. Items are words sent to the page (loom:menu), which
 * runs the same code the buttons do — the menu is a second door, not a second
 * implementation. Editing and windows use the OS's own roles.
 */
let shortcutOverrides = {};
ipcMain.handle("loom:shortcuts", (event, bindings) => {
  const next = readShortcuts(bindings, event.senderFrame?.url, appOrigin);
  if (!next) return false;
  shortcutOverrides = next;
  buildMenu();
  return true;
});

let updating = false;
async function updateDesktop(){
  if (updating) return;
  updating = true;
  let target;
  try {
    target = await liveMain();
    let lastProgress = -Infinity;
    await checkForUpdates({ onProgress: ({ got, total }) => { if (Date.now() - lastProgress < 250 && got !== total) return; lastProgress = Date.now(); if (target && !target.isDestroyed()) target.setProgressBar(total ? got / total : 2); } });
  } catch {
    await dialog.showMessageBox({ type: 'error', message: "Couldn't check for updates", detail: 'Check your connection and try again.', buttons: ['Close'] });
  } finally {
    updating = false;
    if (target && !target.isDestroyed()) target.setProgressBar(-1);
  }
}

function buildMenu() {
  const isMac = process.platform === "darwin";
  const send = (action) => () => menuAction(action);
  const item = (label, action, accelerator) => {
    accelerator = Object.hasOwn(shortcutOverrides, action) ? shortcutOverrides[action] : accelerator;
    return { label, click: send(action), ...(accelerator ? { accelerator } : {}) };
  };
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac
        ? [{
            label: app.name,
            submenu: [
              { role: "about" },
              { label: "Check for Updates…", click: () => void updateDesktop() },
              { type: "separator" },
              item("Settings…", "settings", "CmdOrCtrl+,"),
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          }]
        : []),
      {
        label: "File",
        submenu: [
          item("New Chat", "new-chat", "CmdOrCtrl+N"),
          item("New Task…", "new-task", "CmdOrCtrl+Shift+N"),
          item("New Orchestra…", "orchestrate", "CmdOrCtrl+Shift+O"),
          item("New Crew Goal…", "crew", "CmdOrCtrl+Shift+G"),
          item("Import Chats from Your Agents…", "import-chats", "CmdOrCtrl+Shift+I"),
          { type: "separator" },
          item("Add Project…", "add-project", "CmdOrCtrl+O"),
          item("Project Settings…", "project-settings"),
          { type: "separator" },
          item("Export Chat as Markdown…", "export-chat", "CmdOrCtrl+Shift+E"),
          { type: "separator" },
          ...(isMac ? [{ role: "close" }] : [item("Settings…", "settings", "CmdOrCtrl+,"), { type: "separator" }, { role: "quit" }]),
        ],
      },
      {
        label: "Edit",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          ...(isMac ? [{ role: "pasteAndMatchStyle" }] : []),
          { role: "delete" },
          { role: "selectAll" },
          { type: "separator" },
          item("Find in Chat…", "find", "CmdOrCtrl+F"),
          item("Command Palette…", "palette", "CmdOrCtrl+K"),
          item("Saved Prompts…", "prompts", "CmdOrCtrl+Shift+V"),
          ...(isMac ? [{ type: "separator" }, { label: "Speech", submenu: [{ role: "startSpeaking" }, { role: "stopSpeaking" }] }] : []),
        ],
      },
      {
        label: "View",
        submenu: [
          item("Chat", "tab:thread", "CmdOrCtrl+1"),
          item("Orchestra", "tab:orchestra", "CmdOrCtrl+2"),
          item("Crew", "tab:crew", "CmdOrCtrl+3"),
          item("Agents", "tab:fleet", "CmdOrCtrl+4"),
          item("Team", "tab:team"),
          item("Board", "tab:board", "CmdOrCtrl+5"),
          item("Memory", "tab:brain", "CmdOrCtrl+6"),
          item("Insights", "tab:observatory", "CmdOrCtrl+7"),
          { type: "separator" },
          item("Toggle Sidebar", "toggle-sidebar", "CmdOrCtrl+B"),
          item("Toggle Right Panel", "toggle-rail", "CmdOrCtrl+Alt+B"),
          item("Toggle Terminal", "toggle-terminal", "Ctrl+`"),
          item("Toggle Browser", "toggle-browser", "CmdOrCtrl+Shift+B"),
          item("Console", "console", "CmdOrCtrl+Shift+Y"),
          item("Focus Mode", "focus", "CmdOrCtrl+."),
          item("Split Right", "split-right", "CmdOrCtrl+D"),
          item("Split Down", "split-down", "CmdOrCtrl+Shift+D"),
          { label: "Loom Pet", type: "checkbox", checked: petEnabled(), click: (mi) => pet?.setEnabled(mi.checked) },
          { type: "separator" },
          {
            label: "Appearance",
            submenu: [item("Light", "theme:light"), item("Dark", "theme:dark"), item("Match System", "theme:system")],
          },
          { type: "separator" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
          { type: "separator" },
          { role: "reload" },
          { role: "toggleDevTools", accelerator: "F12" },
        ],
      },
      {
        label: "Agent",
        submenu: [
          item("Interrupt", "interrupt", "CmdOrCtrl+Shift+."),
          item("Choose Agent…", "pick-agent", "CmdOrCtrl+Shift+A"),
          item("Toggle Plan Mode", "plan", "CmdOrCtrl+Shift+M"),
          { type: "separator" },
          item("Approvals…", "approvals"),
          item("Add an Agent…", "add-agent"),
          item("Skills & MCP Servers…", "tools"),
        ],
      },
      {
        label: "Go",
        submenu: [
          item("Next Project", "project:next", "CmdOrCtrl+Alt+Down"),
          item("Previous Project", "project:prev", "CmdOrCtrl+Alt+Up"),
          item("Next Chat", "chat:next", "CmdOrCtrl+Shift+]"),
          item("Previous Chat", "chat:prev", "CmdOrCtrl+Shift+["),
          { type: "separator" },
          item("All Projects", "home", "CmdOrCtrl+Shift+H"),
        ],
      },
      {
        label: "Team",
        submenu: [
          item("Invite a Teammate…", "invite", "CmdOrCtrl+Shift+U"),
          item("Join with an Invite Link…", "join"),
          { type: "separator" },
          item("Team Activity", "tab:team"),
          item("Team Settings…", "team-settings"),
          { type: "separator" },
          item("Connect a Phone…", "pair", "CmdOrCtrl+Shift+P"),
          item("Loom Cloud…", "cloud"),
        ],
      },
      { role: "windowMenu", submenu: [item("Saved Layouts…", "r4:layouts"), { ...item("Pop Chat Out", "r4:popout"), visible: !chatWindows.has(BrowserWindow.getFocusedWindow()) }, { type: "separator" }, { role: "minimize" }, { role: "zoom" }, { role: "front" }] },
      {
        role: "help",
        submenu: [
          item("Keyboard Shortcuts", "shortcuts", "CmdOrCtrl+/"),
          { label: "Documentation", click: () => shell.openExternal("https://github.com/nickthelegend/loom#readme") },
          { label: "Report an Issue…", click: () => shell.openExternal("https://github.com/nickthelegend/loom/issues/new") },
          { type: "separator" },
          ...(isMac ? [] : [{ label: "Check for Updates…", click: () => void updateDesktop() }]),
          { label: "Loom on GitHub", click: () => shell.openExternal("https://github.com/nickthelegend/loom") },
        ],
      },
    ]),
  );
}

/**
 * The right-click menu the page doesn't draw itself. The app has its own for
 * messages, files, projects and chats (it calls preventDefault there); this
 * covers the rest the way a native app would: editing in any text field —
 * with spelling suggestions — copying a selection, and links.
 */
function attachContextMenu(contents) {
  contents.on("context-menu", (_e, p) => {
    const items = [];
    if (p.misspelledWord) {
      for (const s of p.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => contents.replaceMisspelling(s) });
      if (p.dictionarySuggestions.length) items.push({ type: "separator" });
      items.push({ label: "Add to Dictionary", click: () => contents.session.addWordToSpellCheckerDictionary(p.misspelledWord) });
      items.push({ type: "separator" });
    }
    if (p.linkURL && /^https?:/i.test(p.linkURL)) {
      items.push({ label: "Open Link in Browser", click: () => shell.openExternal(p.linkURL) });
      items.push({ label: "Copy Link", click: () => clipboard.writeText(p.linkURL) });
      items.push({ type: "separator" });
    }
    if (p.isEditable) {
      items.push(
        { role: "undo", enabled: p.editFlags.canUndo },
        { role: "redo", enabled: p.editFlags.canRedo },
        { type: "separator" },
        { role: "cut", enabled: p.editFlags.canCut },
        { role: "copy", enabled: p.editFlags.canCopy },
        { role: "paste", enabled: p.editFlags.canPaste },
        { role: "selectAll" },
      );
    } else if (p.selectionText && p.selectionText.trim()) {
      items.push({ role: "copy" });
      items.push({ label: "Quote in Chat", click: () => menuAction("quote:" + p.selectionText.slice(0, 4000)) });
    }
    if (!items.length) return;
    while (items.length && items[items.length - 1].type === "separator") items.pop();
    Menu.buildFromTemplate(items).popup({ window: BrowserWindow.fromWebContents(contents) ?? undefined });
  });
}


// The Browser pane's screenshot, of exactly what's on screen: the preview is
// another origin, so the page can't photograph its own frame — the shell can.
// A rectangle of the asking window only, clamped to it; a PNG data URL back.
ipcMain.handle("loom:capture", async (e, rect) => {
  const n = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
  const r = rect && typeof rect === "object" ? { x: n(rect.x), y: n(rect.y), width: n(rect.width), height: n(rect.height) } : null;
  if (!r || r.width < 2 || r.height < 2 || r.width > 10000 || r.height > 10000) return null;
  const image = await e.sender.capturePage(r);
  return image.isEmpty() ? null : image.toDataURL();
});

// "Reveal in Finder" from the Explorer: only an absolute path to something that exists.
ipcMain.handle("loom:reveal", async (_e, p) => {
  if (typeof p !== "string" || !path.isAbsolute(p) || !fs.existsSync(p)) return false;
  shell.showItemInFolder(p);
  return true;
});

// Native folder picker for "New project". The renderer only ever receives a
// path the user chose in the OS dialog themselves.
ipcMain.handle("loom:pick-folder", async () => {
  const parent = BrowserWindow.getFocusedWindow() ?? win;
  const opts = { title: "Choose a project folder", properties: ["openDirectory", "createDirectory"] };
  const r = parent
    ? await dialog.showOpenDialog(parent, opts)
    : await dialog.showOpenDialog(opts);
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

/**
 * An agent asked you something.
 *
 * The web build raises a browser notification, which the desktop shell can do
 * better: a native one that carries the question itself, and clicking it puts
 * that conversation in front of you. Nothing fires while the window is focused
 * and already showing that chat — the page decides that and only calls here
 * when it's worth interrupting for.
 */
ipcMain.handle("loom:notify", (_e, payload) => {
  if (!Notification.isSupported()) return false;
  const p = payload && typeof payload === "object" ? payload : {};
  const title = String(p.title ?? "An agent needs you").slice(0, 120);
  const body = String(p.body ?? "").slice(0, 400);
  const note = new Notification({
    title,
    body,
    // The reply arrives back through the same channel the page listens on.
    hasReply: process.platform === "darwin" && p.canReply !== false,
    replyPlaceholder: "Answer\u2026",
    silent: false,
  });
  note.on("click", async () => {
    const target = await liveMain();
    if (!target) return;
    if (target.isMinimized()) target.restore();
    target.show();
    target.focus();
    target.webContents.send("loom:notify-action", { kind: "open", chat: p.chat ?? null, project: p.project ?? null });
  });
  note.on("reply", async (_ev, reply) => {
    const target = await liveMain();
    if (!target) return;
    target.webContents.send("loom:notify-action", {
      kind: "reply",
      text: String(reply ?? ""),
      chat: p.chat ?? null,
      project: p.project ?? null,
      agentId: p.agentId ?? null,
    });
  });
  note.show();
  return true;
});

/** Does the shell's window have focus? The page asks before deciding to notify. */
ipcMain.handle("loom:focused", () => {
  const target = win && !win.isDestroyed() ? win : null;
  return Boolean(target && target.isFocused() && target.isVisible());
});

app.whenReady().then(() => {
  guardBrowserSession(session.fromPartition(BROWSER_PARTITION));
  if (process.platform === "darwin" && app.dock) {
    try {
      app.dock.setIcon(ICON);
    } catch {
      /* a missing/bad icon shouldn't stop the app launching */
    }
  }
  buildMenu();
  void liveMain();
  // The pet floats over everything and shows what the agents are doing; a
  // click brings Loom (and that chat) to the front.
  pet = createPet({
    daemon: () => {
      const c = readDaemonConfig();
      return c ? { base: `http://${c.host}:${c.port}`, adminToken: c.adminToken } : null;
    },
    openChat: async (target) => {
      const main = await liveMain(); if (!main || main.isDestroyed()) return;
      if (main.isMinimized()) main.restore();
      main.show();
      main.focus();
      if (target) main.webContents.send("loom:notify-action", { kind: "open", project: target.project, chat: target.chat ?? null });
    },
    onToggle: () => buildMenu(),
  });
  tray = createTray({ app, Tray, Menu, nativeImage, icon: ICON, hasWindows: () => !!win && !win.isDestroyed() || chatWindows.size > 0,
    daemon: () => { const c = readDaemonConfig(); return c ? { base: `http://${c.host}:${c.port}`, adminToken: c.adminToken } : null; },
    actions: {
      chat: openTrayChat,
      mission: async () => { await openTrayChat(null); menuAction("r4:mission"); },
      quick: async () => { if (!appOrigin) await openTrayChat(null); if (appOrigin) createChatWindow(appOrigin + "/app?pane=tray&quick=1#home", true); },
    },
  });
  if (petEnabled()) setTimeout(() => pet.show(), 1500);
  app.on("activate", () => {
    // the pet is a window too, so "no windows" isn't the test
    if (!win || win.isDestroyed()) void liveMain();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin" && !tray?.state().enabled) app.quit();
});

async function openTrayChat(target) {
  const main = await liveMain(); if (!main || main.isDestroyed()) return;
  if (main.isMinimized()) main.restore();
  main.show(); main.focus();
  if (target) main.webContents.send("loom:notify-action", { kind: "open", project: target.project, chat: target.chat });
}
function createChatWindow(url, quick = false) {
  if (quick && quickWindow && !quickWindow.isDestroyed()) { quickWindow.show(); quickWindow.focus(); return quickWindow; }
  const child = new BrowserWindow({ width: quick ? 480 : 820, height: quick ? 440 : 720, minWidth: 360, minHeight: 300,
    title: quick ? "Quick send · Loom" : "Loom chat", backgroundColor: BG,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: PRELOAD } });
  if (quick) quickWindow = child;
  child.on("focus", buildMenu);
  chatWindows.add(child); child.on("closed", () => { if (quickWindow === child) quickWindow = null; chatWindows.delete(child); if (process.platform !== "darwin" && !tray?.state().enabled && !chatWindows.size && (!win || win.isDestroyed())) app.quit(); });
  child.webContents.setWindowOpenHandler(({ url }) => { try { const u = new URL(url); if (["https:", "http:"].includes(u.protocol)) void shell.openExternal(u.href); } catch {} return { action: "deny" }; });
  for (const event of ["will-navigate", "will-redirect"]) child.webContents.on(event, (e, destination) => { if (destination === "https://loom-retry.invalid/") { e.preventDefault(); void loadChild(); return; } try { const u = new URL(destination); if (u.origin !== appOrigin || u.pathname !== "/app") e.preventDefault(); } catch { e.preventDefault(); } });
  let childLoading = false;
  async function loadChild(){
    if (childLoading || child.isDestroyed()) return; childLoading = true;
    try { await child.loadURL(url); }
    catch (err) { if (!child.isDestroyed()) await child.loadURL(failedPage(BG, err, { packaged: app.isPackaged, logPath: daemonLogPath() })); }
    finally { childLoading = false; }
  }
  attachContextMenu(child.webContents); void loadChild(); return child;
}
ipcMain.handle("loom:tray", (event, value) => {
  if (!allowedWorkspaceSender(event, appOrigin) || !tray) throw new Error("Not a Loom window");
  return typeof value === "boolean" ? tray.setEnabled(value) : tray.state();
});
ipcMain.handle("loom:pop-chat", (event, value) => {
  const url = popoutUrl(value, appOrigin);
  if (!allowedWorkspaceSender(event, appOrigin) || !url) throw new Error("Invalid chat window");
  if (chatWindows.has(BrowserWindow.fromWebContents(event.sender))) return false;
  createChatWindow(url); return true;
});
