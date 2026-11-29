import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
// @ts-expect-error desktop modules are plain JS
import { mainWindowLifecycle } from '../desktop/window-lifecycle.js';
// @ts-expect-error desktop modules are plain JS
import { createTray, unavailableTrayMenu } from '../desktop/tray.js';
// @ts-expect-error desktop modules are plain JS
import { checkForUpdates, macAssist } from '../desktop/updater.js';
// @ts-expect-error desktop modules are plain JS
import { latestRelease, downloadVerified } from '../desktop/updater-mac.js';
// @ts-expect-error desktop modules are plain JS
import { failedPage } from '../desktop/pages.js';
const cleanup: Array<() => void> = [];
afterEach(() => { cleanup.splice(0).forEach(f => f()); vi.unstubAllGlobals(); });
it('liveMain recreates a destroyed window and coalesces simultaneous relaunches until loaded', async () => {
  let window = { isDestroyed: () => true }, resolve!: () => void;
  const loaded = new Promise<void>(r => { resolve = r; });
  const create = vi.fn(async () => { window = { isDestroyed: () => false }; await loaded; });
  const liveMain = mainWindowLifecycle(() => window, create);
  const one = liveMain(), two = liveMain(); await Promise.resolve(); expect(create).toHaveBeenCalledTimes(1);
  let delivered = false; void one.then(() => { delivered = true; }); await Promise.resolve(); expect(delivered).toBe(false);
  resolve(); expect(await one).toBe(window); expect(await two).toBe(window); expect(await liveMain()).toBe(window); expect(create).toHaveBeenCalledTimes(1);
});
it('liveMain can retry window creation after a failure', async () => {
  let window: any = null; const create = vi.fn().mockRejectedValueOnce(new Error('unavailable')).mockImplementationOnce(() => { window = { isDestroyed: () => false }; });
  const liveMain = mainWindowLifecycle(() => window, create); await expect(liveMain()).rejects.toThrow('unavailable'); expect(await liveMain()).toBe(window);
});
for (const response of [0, 1]) {
  it(`updater feed failure opens Releases only on button 0 (response ${response})`, async () => {
    const openReleases = vi.fn();
    await checkForUpdates({ version: '2.1.0', refusal: null, dialog: { showMessageBox: async () => ({ response }) }, autoUpdater: { checkForUpdates: async () => { throw new Error('network'); } }, openReleases });
    expect(openReleases).toHaveBeenCalledTimes(response === 0 ? 1 : 0);
  });
  it(`updater download failure opens Releases only on button 0 (response ${response})`, async () => {
    const openReleases = vi.fn(); let shown = 0;
    await checkForUpdates({ version: '2.1.0', refusal: null, dialog: { showMessageBox: async () => ({ response: shown++ === 0 ? 0 : response }) }, autoUpdater: { checkForUpdates: async () => ({ updateInfo: { version: '2.2.0' } }), downloadUpdate: async () => { throw new Error('network'); } }, openReleases });
    expect(openReleases).toHaveBeenCalledTimes(response === 0 ? 1 : 0);
  });
  it(`mac release failure opens Releases only on button 0 (response ${response})`, async () => {
    const openReleases = vi.fn();
    await macAssist({ version: '2.1.0', brew: null, dialog: { showMessageBox: async () => ({ response }) }, mac: { latestRelease: async () => { throw new Error('network'); } }, openReleases });
    expect(openReleases).toHaveBeenCalledTimes(response === 0 ? 1 : 0);
  });
  it(`mac download failure opens Releases only on button 0 (response ${response})`, async () => {
    const openReleases = vi.fn(); let shown = 0;
    await macAssist({ version: '2.1.0', brew: null, dialog: { showMessageBox: async () => ({ response: shown++ === 0 ? 0 : response }) }, mac: { latestRelease: async () => ({ version: '2.2.0', assets: [] }), pickAsset: () => null, downloadVerified: async () => { throw new Error('checksum'); } }, openReleases });
    expect(openReleases).toHaveBeenCalledTimes(response === 0 ? 1 : 0);
  });
}
it('mac release fetch has an abort timeout', async () => {
  let signal: AbortSignal | undefined;
  await latestRelease(async (_url: string, init: RequestInit) => { signal = init.signal as AbortSignal; return { ok: true, json: async () => ({ tag_name: 'v2.2.0', assets: [] }) }; });
  expect(signal).toBeInstanceOf(AbortSignal);
});
it('the failure page offers Retry without raw error text or a stack', () => {
  const html = decodeURIComponent(failedPage('#000', 'Error: PRIVATE\n at stack', { packaged: true, logPath: path.join(os.tmpdir(), 'loom.log') }));
  expect(html).toContain('Retry'); expect(html).not.toContain('PRIVATE'); expect(html).not.toContain('Error:');
});
it('the unavailable tray menu always includes Quit', () => {
  expect(unavailableTrayMenu({ chat() {} }).some((item: any) => item.role === 'quit')).toBe(true);
});
it('unchanged tray data does not rebuild the menu, while changed destinations do', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-tray-test-')); cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  const app = Object.assign(new EventEmitter(), { getPath: () => dir, quit: vi.fn() }); cleanup.push(() => app.emit('before-quit'));
  const setContextMenu = vi.fn();
  class Tray extends EventEmitter { setToolTip() {} setTitle() {} setContextMenu = setContextMenu; destroy() {} }
  let chat = 'one', fail = false;
  vi.stubGlobal('fetch', async (url: string) => { if (fail) throw new Error('offline'); return { ok: true, json: async () => url.endsWith('/mission') ? { runningTurns: 1, chats: [{ project: 'p', chat, title: 'Chat', projectName: 'Project' }] } : { count: 0, items: [] } }; });
  const tray = createTray({ app, Tray, Menu: { buildFromTemplate: (t: unknown) => t }, nativeImage: { createFromPath: () => ({ resize: () => ({}) }) }, daemon: () => ({ base: 'http://localhost', adminToken: 'test' }), actions: { chat() {}, quick() {} }, platform: 'darwin', hostAvailable: async () => true });
  for (let i = 0; i < 20; i++) await Promise.resolve(); expect(setContextMenu).toHaveBeenCalledTimes(1);
  await tray.refresh(); expect(setContextMenu).toHaveBeenCalledTimes(1);
  chat = 'two'; await tray.refresh(); expect(setContextMenu).toHaveBeenCalledTimes(2);
  fail = true; await tray.refresh(); expect(setContextMenu.mock.lastCall![0].some((i: any) => i.role === 'quit')).toBe(true);
  await tray.refresh(); expect(setContextMenu).toHaveBeenCalledTimes(3);
});

it('an interrupted mac download reports progress and removes the partial file after closing it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-download-test-'));
  cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  const signals: AbortSignal[] = [], onProgress = vi.fn();
  await expect(downloadVerified({ dir, arch: 'arm64', onProgress,
    release: { version: '2.2.0', assets: [{ name: 'Loom-arm64.dmg', url: 'dmg', size: 10 }, { name: 'SHA256SUMS.txt', url: 'sums' }] },
    fetchImpl: async (url: string, init: RequestInit) => {
      signals.push(init.signal as AbortSignal);
      return url === 'sums' ? { ok: true, text: async () => 'a'.repeat(64) + '  Loom-arm64.dmg' } : {
        ok: true, body: (async function* () { yield Buffer.from('part'); throw new Error('download interrupted'); })(),
      };
    },
  })).rejects.toThrow('download interrupted');
  expect(signals).toHaveLength(2); expect(signals.every(signal => signal instanceof AbortSignal)).toBe(true);
  expect(onProgress).toHaveBeenCalledWith({ got: 4, total: 10 });
  expect(fs.readdirSync(dir)).toEqual([]);
});

it('a window closed while starting returns null safely to tray and pet callers', async () => {
  const liveMain = mainWindowLifecycle(() => null, async () => {}); expect(await liveMain()).toBeNull();
  const { runInNewContext } = await import('node:vm');
  const source = fs.readFileSync('desktop/main.js', 'utf8');
  const trayBody = source.slice(source.indexOf('async function openTrayChat('), source.indexOf('function createChatWindow('));
  await runInNewContext(trayBody + '; openTrayChat({project:"p"})', { liveMain });
  const start = source.indexOf('    openChat: async (target) => {');
  const body = source.slice(start + '    openChat: '.length, source.indexOf('\n    onToggle:', start)).trim().replace(/,$/, '');
  await runInNewContext('(' + body + ')({project:"p"})', { liveMain });
  let listener: () => void = () => {}, opened = 0, ready = false;
  const line = source.split('\n').find(line => line.includes('app.on("second-instance"'))!;
  runInNewContext(line, { app: { isReady: () => ready, on: (_name: string, fn: () => void) => { listener = fn; } }, openTrayChat: () => { opened++; } });
  listener(); expect(opened).toBe(0); ready = true; listener(); expect(opened).toBe(1);
});
it('keeps Import Chats and the palette aligned and gives DevTools its own accelerator', () => {
  const source = fs.readFileSync('desktop/main.js', 'utf8'), commands = fs.readFileSync('src/web/commands.js', 'utf8');
  expect(source).toContain('"import-chats", "CmdOrCtrl+Shift+I"'); expect(source).toContain('role: "toggleDevTools", accelerator: "F12"'); expect(commands).toMatch(/import-chats[^\n]+⌘⇧I/);
});
it('throttles native progress updates and still displays the final progress', async () => {
  const { runInNewContext } = await import('node:vm'); const source = fs.readFileSync('desktop/main.js', 'utf8');
  const body = source.slice(source.indexOf('let updating = false;'), source.indexOf('function buildMenu()'));
  const setProgressBar = vi.fn(); let now = 0;
  await runInNewContext(body + '; updateDesktop()', { Date: { now: () => now }, liveMain: async () => ({ isDestroyed: () => false, setProgressBar }), checkForUpdates: async ({ onProgress }: any) => { for (let got = 0; got <= 100; got++) { now = got * 10; onProgress({ got, total: 100 }); } } });
  expect(setProgressBar.mock.calls.map(([v]) => v)).toEqual([0, 0.25, 0.5, 0.75, 1, -1]);
});
it('coalesces double Retry clicks on the main window', async () => {
  const { runInNewContext } = await import('node:vm'); const source = fs.readFileSync('desktop/main.js', 'utf8');
  const body = source.slice(source.indexOf('  let mainLoading = false;'), source.indexOf('  await loadMain();'));
  let release!: (value: unknown) => void; const ready = new Promise(resolve => { release = resolve; }); const prepareAppUrl = vi.fn(() => ready), loadURL = vi.fn(async () => {});
  const load = runInNewContext(body + '; loadMain', { main: { isDestroyed: () => false, loadURL }, startingPage: () => 'starting', BG: '#000', prepareAppUrl, URL, tray: null });
  const first = load(), second = load(); for (let i = 0; i < 10; i++) await Promise.resolve(); expect(prepareAppUrl).toHaveBeenCalledTimes(1); release({ url: 'http://localhost/app' }); await Promise.all([first, second]); expect(loadURL).toHaveBeenCalledTimes(2);
  expect(decodeURIComponent(failedPage('#000', '', { logPath: 'log' }))).toContain('role="button"');
});
it('tray native menu failures do not reject refresh', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-tray-fail-')); cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  const app = Object.assign(new EventEmitter(), { getPath: () => dir }); cleanup.push(() => app.emit('before-quit'));
  class Tray extends EventEmitter { setToolTip() {} setContextMenu() { throw new Error('native menu failed'); } destroy() {} }
  const tray = createTray({ app, Tray, Menu: { buildFromTemplate: (t: unknown) => t }, nativeImage: { createFromPath: () => ({ resize: () => ({}) }) }, daemon: () => null, actions: {}, platform: 'darwin', hostAvailable: async () => true });
  for (let i = 0; i < 10; i++) await Promise.resolve(); await expect(tray.refresh()).resolves.toBeUndefined();
});
for (const stall of [false, true]) {
  it(stall ? 'aborts a stalled download and removes the partial file' : 'lets a progressing download exceed the idle timeout in total', async () => {
    const { PassThrough } = await import('node:stream'), { createHash } = await import('node:crypto');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-idle-')); cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const bytes = Buffer.from('abcd'), sum = createHash('sha256').update(bytes).digest('hex'); let signal!: AbortSignal;
    const promise = downloadVerified({ dir, arch: 'arm64', idleTimeoutMs: 150, release: { version: '2', assets: [{ name: 'Loom-arm64.dmg', url: 'dmg', size: 4 }, { name: 'SHA256SUMS.txt', url: 'sums' }] }, fetchImpl: async (url: string, init: RequestInit) => {
      if (url === 'sums') return { ok: true, text: async () => sum + '  Loom-arm64.dmg' };
      signal = init.signal as AbortSignal; const body = new PassThrough(); signal.addEventListener('abort', () => body.destroy(new Error('stalled'))); let i = 0;
      const timer = setInterval(() => { if (signal.aborted) { clearInterval(timer); return; } if (stall && i) return; body.write(bytes.subarray(i, ++i)); if (i === 4) { clearInterval(timer); body.end(); } }, 80); cleanup.push(() => clearInterval(timer));
      return { ok: true, body };
    } });
    if (stall) { await expect(promise).rejects.toThrow(); expect(signal.aborted).toBe(true); expect(fs.readdirSync(dir)).toEqual([]); }
    else { expect(await promise).toMatchObject({ bytes: 4 }); expect(signal.aborted).toBe(false); }
  });
}
