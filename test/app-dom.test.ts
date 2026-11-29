/**
 * The web app, actually executed.
 *
 * app-page.test.ts greps the served HTML for markers, which proves the string
 * contains some text and nothing about whether the app runs. This file loads
 * that same HTML into a DOM, lets its JavaScript boot, and drives it by
 * clicking — against a REAL daemon on an ephemeral port, with a real project
 * and a real pairing token.
 *
 * Against the real daemon on purpose: canned fetch responses would be a third
 * copy of the API's shape, and it would drift from the server the moment
 * someone renamed a field. Here, a route that changes breaks this test.
 *
 * Ephemeral port on purpose too: a fixed one would collide with the daemon the
 * developer is running, and the loser serves someone a stale app.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM, VirtualConsole } from "jsdom";
import WebSocket from "ws";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { listProjects, readDaemonConfig, writeDaemonConfig } from "../src/core/registry.js";
import { APP_HTML } from "../src/daemon/app-page.js";
import { DaemonClient } from "../src/daemon/client.js";
import { LoomDaemon } from "../src/daemon/server.js";
import { makeProjectDir, tmpDir, waitUntil } from "./helpers.js";

/** The version the app should show: package.json's, whatever it is today. */
const PKG_VERSION: string = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

let daemon: LoomDaemon;
let baseUrl: string;
let clientToken: string;
let projectId: string;

beforeAll(async () => {
  process.env.LOOM_HOME = tmpDir("home");
  process.env.LOOM_NO_NOTIFY = "1";
  daemon = new LoomDaemon({ host: "127.0.0.1", port: 0 });
  const { host, port } = await daemon.listen();
  baseUrl = `http://${host}:${port}`;

  const client = new DaemonClient(readDaemonConfig()!);
  projectId = (await client.addProject(makeProjectDir({ name: "weave" }))).project.id;

  // pair the way the desktop shell does: mint, then claim once
  const { token } = await client.newPairingToken();
  const claim = await fetch(`${baseUrl}/api/pair/claim`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token, name: "jsdom" }),
  });
  clientToken = ((await claim.json()) as { clientToken: string }).clientToken;
}, 30_000);

/**
 * Every window a test mounts, closed after it whether it passed or threw. A
 * leaked window keeps its WebSocket open, and then daemon.close() waits on it
 * forever — a failing assertion turns into an unrelated hook timeout.
 */
const live: Mounted[] = [];
afterEach(async () => {
  while (live.length) live.pop()!.close();
  await settleTurns();
});

/**
 * Wait until no agent is mid-turn, between tests.
 *
 * These tests share one daemon, one project and one agent, and echo refuses a
 * send while it is running ('echo agent "..." is busy', src/adapters/echo.ts).
 * So a test that returns with a turn still in flight doesn't fail itself — it
 * fails whichever test sends next, which then waits for a reply that is never
 * coming. That is what made the markdown and settings tests flaky: each passed
 * alone every time and failed in the full suite, because the suite is where the
 * previous turn was still running when it started.
 *
 * Waiting on the reply *text* is not enough, and that is the subtle part: echo
 * emits its message, then turn_cost, then run_complete, and only clears its busy
 * flag in a `finally` after all three. The bubble a test asserts on is on screen
 * while the agent is still occupied. The only honest signal is the daemon's own
 * per-agent `busy`, so that is what this reads.
 */
async function settleTurns(): Promise<void> {
  await waitUntil(
    async () => {
      const r = await fetch(`${baseUrl}/api/projects/${projectId}`, {
        headers: { Authorization: `Bearer ${clientToken}` },
      });
      if (!r.ok) return true; // daemon already torn down; nothing left to settle
      const body = (await r.json()) as { project?: { agents?: Array<{ busy?: boolean }> } };
      return (body.project?.agents ?? []).every((a) => !a.busy);
    },
    { timeoutMs: 15_000 },
  );
}

afterAll(async () => {
  await daemon.close();
});

interface Mounted {
  window: JSDOM["window"];
  /** Uncaught exceptions thrown by the page's own JavaScript. */
  errors: string[];
  close: () => void;
  /**
   * Simulate the daemon restarting with a new token under a live window: every
   * API call 401s until the page bootstraps a fresh one. Exactly what happens
   * when `loom up --restart` runs with the app already open.
   */
  expireToken: () => void;
}

/**
 * Boot the app in a DOM. `desktop` drives the same media query the app uses to
 * choose its layout, so both are reachable from a test.
 */
function mount({
  desktop = true,
  hash = "",
  token = clientToken as string | null,
  bootstrap = true,
  firstRun = false,
  simple = false,
  addAgentFixture = false,
} = {}): Mounted {
  const errors: string[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (e: Error) => errors.push(e.message));
  virtualConsole.on("error", (msg: string) => errors.push(String(msg)));

  // The app is a live thing: it polls on intervals and holds a WebSocket. Both
  // outlive the assertion unless someone takes them away.
  const sockets: WebSocket[] = [];
  let closed = false;
  let stale = false;
  const never = new Promise<never>(() => {}); // settles never, so nothing runs post-teardown

  const dom = new JSDOM(APP_HTML, {
    url: `${baseUrl}/app${hash}`,
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      // Capabilities a browser has and jsdom doesn't. Supplied rather than
      // filtered out of `errors`: jsdom reports these as page errors, and a
      // test that ignores whole classes of error stops being able to tell you
      // when the app really throws. The app legitimately scrolls the thread to
      // the bottom and watches panes for resize.
      window.scrollTo = () => {};
      window.HTMLElement.prototype.scrollTo = () => {};
      window.HTMLElement.prototype.scrollIntoView = () => {};
      window.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof window.ResizeObserver;

      // jsdom has no matchMedia; the app picks its layout with one
      window.matchMedia = ((q: string) => ({
        matches: /min-width/.test(q) ? desktop : false,
        media: q,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent: () => false,
      })) as typeof window.matchMedia;
      // relative paths, resolved against the real daemon. Once the window is
      // torn down, in-flight requests are dropped rather than resolved into a
      // document that no longer exists — that noise isn't the app's fault.
      window.fetch = ((input: string, init?: RequestInit) => {
        if (closed) return never;
        // `bootstrap: false` simulates a remote (non-loopback) visitor — a phone
        // on the tailnet — for whom the local admin bootstrap is refused. The
        // real daemon would 403 by socket address, which jsdom can't fake.
        if (!bootstrap && new URL(String(input), baseUrl).pathname === "/api/bootstrap") {
          return Promise.resolve(
            new Response(JSON.stringify({ error: "not a local request" }), {
              status: 403,
              headers: { "content-type": "application/json" },
            }),
          ) as unknown as Promise<Response>;
        }
        const p = new URL(String(input), baseUrl).pathname;
        // Offer an in-process agent and model suggestions without running a CLI.
        if (addAgentFixture && p.endsWith("/agents/available")) {
          return Promise.resolve(new Response(JSON.stringify({ ades: [
            { kind: "echo", label: "Echo", tier: "adapter", installed: true, canAddAnother: true },
          ] })));
        }
        if (addAgentFixture && p.endsWith("/agents/models")) {
          return Promise.resolve(new Response(JSON.stringify({ models: ['suggested-model', 'model"<probe>'] })));
        }
        // A rotated daemon token: everything 401s until the page re-bootstraps,
        // at which point it is holding the new one and calls succeed again.
        if (stale && p.startsWith("/api/")) {
          if (p === "/api/bootstrap") stale = false;
          else
            return Promise.resolve(
              new Response(JSON.stringify({ error: "unauthorized" }), {
                status: 401,
                headers: { "content-type": "application/json" },
              }),
            ) as unknown as Promise<Response>;
        }
        return fetch(new URL(String(input), baseUrl), init).then((r) => (closed ? never : r));
      }) as typeof window.fetch;
      // jsdom has no WebSocket either. A real one, remembered so close() can
      // hang up: an open socket keeps the daemon's server.close() waiting.
      window.WebSocket = class extends WebSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols);
          sockets.push(this);
        }
      } as unknown as typeof window.WebSocket;
      if (token) window.localStorage.setItem("loomClientToken", token);
      // most of these exercise Developer mode's tools (Orchestra, Crew, the panel, the graph);
      // `simple` boots the app the way a new install sees it
      if (!simple) window.localStorage.setItem("loomDevMode", "1");
      // the first-run Setup dialog opens 400ms in and covers whatever a test is clicking
      if (!firstRun) window.localStorage.setItem("loomSetupSeen", "1");
    },
  });

  const m: Mounted = {
    window: dom.window,
    errors,
    expireToken: () => {
      stale = true;
    },
    close: () => {
      closed = true;
      for (const s of sockets) {
        try {
          // Drop the page's handlers first, then kill the socket outright.
          // A polite close() would fire the app's onclose into a document that
          // is about to stop existing. terminate() doesn't, but a socket killed
          // mid-handshake emits "closed before the connection was established" —
          // and with every listener gone, an emitted "error" on an EventEmitter
          // is thrown rather than delivered. Hence the deliberate empty ear.
          s.removeAllListeners();
          s.on("error", () => {});
          s.terminate();
        } catch {
          /* already gone */
        }
      }
      dom.window.close(); // stops the app's intervals
    },
  };
  live.push(m);
  return m;
}

const $ = (m: Mounted, sel: string) => m.window.document.querySelector(sel);
const text = (m: Mounted, sel: string) => $(m, sel)?.textContent?.trim() ?? "";
/**
 * Wait for a control to be *wired*, not merely present.
 *
 * renderProject writes its markup and binds handlers in the same pass, but it
 * can run more than once — a hashchange, a refresh — and the node you grabbed a
 * tick ago may have been replaced by one whose onclick hasn't been attached
 * yet. Clicking that is a no-op that looks exactly like a broken feature.
 */
const ready = (m: Mounted, sel: string) =>
  waitUntil(() => {
    // A form is wired by onsubmit, a button by onclick. Checking only onclick
    // means waiting eight seconds for a handler a <form> never has, then
    // blaming the feature.
    const el = $(m, sel) as (HTMLElement & { onclick?: unknown; onsubmit?: unknown }) | null;
    return !!(el?.onclick || el?.onsubmit);
  });

const click = (el: Element | null) => {
  if (!el) throw new Error("clicked an element that isn't there");
  (el as HTMLElement).dispatchEvent(new (el.ownerDocument.defaultView as Window & typeof globalThis).MouseEvent("click", { bubbles: true }));
};



describe("web app · boot", () => {
  it("an unpaired remote visitor gets the pairing screen, not a broken shell", async () => {
    // A phone on the tailnet: no stored token, and the local admin bootstrap 403s.
    const m = mount({ token: null, bootstrap: false });
    await waitUntil(() => !!$(m, "#ptok, .pairbox, .pair"));
    expect(m.errors.join("\n")).toBe("");
  });

  it("a same-machine visitor is the admin console — no pairing needed", async () => {
    // No stored token, but the loopback bootstrap hands over the admin token, so
    // the local window boots straight into the workspace.
    const m = mount({ token: null, bootstrap: true });
    await waitUntil(() => !!$(m, "#slist .srow"));
    expect(text(m, "#slist")).toContain("weave");
    expect(m.errors.join("\n")).toBe("");
  });

  it("a paired desktop client renders the workspace against the real daemon", async () => {
    const m = mount();
    // the sidebar is filled from GET /api/projects — real data, real token
    await waitUntil(() => !!$(m, "#slist .srow"));
    expect(text(m, "#slist")).toContain("weave");
    expect(m.errors.join("\n")).toBe("");
  });

  /**
   * A same-machine window must survive the daemon restarting under it.
   *
   * The daemon mints a new admin token when its home is fresh, and the open
   * window is still holding the old one. Every request then 401s — including
   * the LoomPad health pill, which polls every 5s and so is usually the first
   * to notice. That 401 went through the shared handler, which logged the
   * session out and rendered the pairing screen: a background status pill
   * ended the session, and it asked the person sitting at the machine to
   * re-authorise the machine they were sitting at.
   *
   * Loopback can always re-mint from /api/bootstrap, so a 401 re-bootstraps
   * once and replays the request instead.
   */
  it("survives the daemon restarting under it, instead of demanding a re-pair", async () => {
    const m = mount();
    await waitUntil(() => !!$(m, "#slist .srow"));

    // The daemon comes back with a different token while this window is open.
    m.expireToken();
    // Anything at all now 401s. Clicking a tab is the cheapest way to make the
    // app talk to it, and is what a person would be doing at the time.
    click($(m, '.tab[data-tab="board"]'));

    // It re-bootstraps and carries on. Before this, the first 401 — usually the
    // 5s LoomPad health poll rather than anything the human did — logged the
    // session out and dropped a pairing screen over the workspace.
    await waitUntil(() => !!$(m, "#slist .srow"));
    expect($(m, "#ptok, .pairbox, .pair")).toBeFalsy();
    expect(text(m, "#slist")).toContain("weave");
    expect(m.errors.join("\n")).toBe("");
  });

  it("still logs out a remote client whose token really was revoked", async () => {
    // The other half of the rule, so the retry can't paper over a real
    // revocation: when bootstrap refuses — i.e. this isn't the local machine —
    // a 401 means the token is genuinely gone and pairing IS the right answer.
    const m = mount({ bootstrap: false });
    await waitUntil(() => !!$(m, "#slist .srow"));
    m.expireToken();
    click($(m, '.tab[data-tab="board"]'));
    await waitUntil(() => !!$(m, "#ptok, .pairbox, .pair"));
    expect(m.errors.join("\n")).toBe("");
  });

  it("the phone layout renders the project board without throwing", async () => {
    const m = mount({ desktop: false });
    await waitUntil(() => !!$(m, "#list .card"));
    expect(text(m, "#list")).toContain("weave");
    expect(m.errors.join("\n")).toBe("");
  });
});

/**
 * The theme toggle moved out of the tab strip (it sat one pixel from Interrupt,
 * which stops an agent mid-turn) down to the sidebar foot beside unpair. A
 * layout regression that puts it back is exactly what a string-grep test can't
 * see: the markup would still contain a theme button.
 */
describe("web app · theme toggle", () => {
  it("lives in the sidebar foot next to unpair, not beside Interrupt", async () => {
    const m = mount();
    await waitUntil(() => !!$(m, ".sfoot #themebtn"));
    const foot = $(m, ".sfoot")!;
    expect(foot.querySelector("#unpair")).toBeTruthy();
    // and nowhere near the tab strip's interrupt button
    expect($(m, ".tabs #themebtn, .pane #themebtn")).toBeNull();
  });

  it("actually flips the theme and remembers it", async () => {
    const m = mount();
    await waitUntil(() => !!$(m, ".sfoot #themebtn"));
    const html = m.window.document.documentElement;
    expect(html.classList.contains("dark")).toBe(true);

    click($(m, "#themebtn"));
    expect(html.classList.contains("dark")).toBe(false);
    expect(m.window.localStorage.getItem("loomTheme")).toBe("light");

    click($(m, "#themebtn"));
    expect(html.classList.contains("dark")).toBe(true);
    expect(m.window.localStorage.getItem("loomTheme")).toBe("dark");
    expect(m.errors.join("\n")).toBe("");
  });
});

/** Open a project's board tab and wait for its columns. */
async function openBoard(): Promise<Mounted> {
  const m = mount({ hash: `#p/${projectId}` });
  await waitUntil(() => !!$(m, '.tab[data-tab="board"]'));
  click($(m, '.tab[data-tab="board"]'));
  await waitUntil(() => !!$(m, ".bcol"));
  await ready(m, '.badd[data-add="needs-you"]');
  return m;
}



describe("web app · board", () => {
  it("draws every column, even with no GitHub to talk to", async () => {
    const m = await openBoard();
    const cols = [...m.window.document.querySelectorAll(".bcol")].map((c) =>
      c.getAttribute("data-col"),
    );
    expect(cols).toEqual(["working", "needs-you", "in-review", "ready"]);
    // this project isn't a git repo and gh isn't signed in here: the PR half
    // can't load, and the board still has to draw rather than blank out
    expect(m.errors.join("\n")).toBe("");
  });

  /**
   * The board is work in flight, not a roster. An idle agent is not a card —
   * board.ts drops it on purpose — so a project whose agents are all sitting
   * still shows four empty columns, and that's correct rather than broken.
   * (Agents you can hand work to appear in the modal instead; see below.)
   */
  it("doesn't invent cards for idle agents", async () => {
    const m = await openBoard();
    expect(text(m, ".bcols")).not.toContain("plannerbot is working");
    expect(m.window.document.querySelectorAll(".bempty").length).toBe(4);
    expect(m.errors.join("\n")).toBe("");
  });
});

/**
 * "New task" on the board used to be a prompt() — a browser dialog with one
 * line and no notion of what a task is. It's a real modal now, and these drive
 * it the way a person does: click the +, type, submit, and expect a card.
 */
describe("web app · board task modal", () => {
  it("the column's + opens the modal, aimed at that column", async () => {
    const m = await openBoard();
    click($(m, '.badd[data-add="needs-you"]'));
    await waitUntil(() => !!$(m, "#bmtitle"));

    expect($(m, "#bmcol")).toBeTruthy();
    expect($(m, "#bmagsel")).toBeTruthy();
    // it lands in the column whose + you pressed, not a default
    expect(($(m, "#bmcol") as HTMLSelectElement).value).toBe("needs-you");
    // "Create & start" stays hidden until an agent is actually picked
    expect(($(m, "#bmstart") as HTMLElement).style.display).toBe("none");
    expect(m.errors.join("\n")).toBe("");
  });

  it("offers the project's agents to hand the task to", async () => {
    const m = await openBoard();
    click($(m, '.badd[data-add="working"]'));
    await waitUntil(() => !!$(m, "#bmagsel .agchip, #bmagsel .chip, #bmagsel button"));
    expect(text(m, "#bmagsel")).toContain("plannerbot");
    expect(m.errors.join("\n")).toBe("");
  });

  it("Escape closes it without creating anything", async () => {
    const m = await openBoard();
    const before = m.window.document.querySelectorAll(".bcard, .card").length;
    click($(m, '.badd[data-add="working"]'));
    await waitUntil(() => !!$(m, "#bmtitle"));

    m.window.document.dispatchEvent(
      new m.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await waitUntil(() => !$(m, ".scrim"));
    expect(m.window.document.querySelectorAll(".bcard, .card").length).toBe(before);
    expect(m.errors.join("\n")).toBe("");
  });

  it("creates a real card that survives a reload", async () => {
    const m = await openBoard();
    click($(m, '.badd[data-add="needs-you"]'));
    await waitUntil(() => !!$(m, "#bmtitle"));

    const title = `ship the fingerprint fix ${Date.now()}`;
    ($(m, "#bmtitle") as HTMLTextAreaElement).value = title;
    click($(m, "#bmcreate"));

    // the modal closes and the column redraws with it
    await waitUntil(() => !$(m, ".scrim"));
    await waitUntil(() => text(m, '.bcol[data-col="needs-you"]').includes(title));
    expect(m.errors.join("\n")).toBe("");

    // and it's the daemon's card now, not a DOM flourish: a fresh window sees it
    const m2 = await openBoard();
    await waitUntil(() => text(m2, '.bcol[data-col="needs-you"]').includes(title));
    expect(m2.errors.join("\n")).toBe("");
  });

  it("refuses an empty task instead of creating a blank card", async () => {
    const m = await openBoard();
    click($(m, '.badd[data-add="working"]'));
    await waitUntil(() => !!$(m, "#bmtitle"));

    click($(m, "#bmcreate"));
    // said inside the dialog, beside its buttons — not in a toast behind it
    await waitUntil(() => text(m, ".scrim .mferr").length > 0);
    expect(text(m, ".scrim .mferr")).toContain("what needs doing");
    expect($(m, ".scrim")).toBeTruthy(); // still open, nothing created
    expect(m.errors.join("\n")).toBe("");
  });
});

/**
 * The whole product in one gesture: type, send, an agent answers, and the reply
 * arrives over the WebSocket. It runs against the real daemon and a real echo
 * adapter, so this exercises the composer, the POST, the event log, the socket,
 * and the thread rendering together. If this passes, Loom works.
 */
describe("web app · the thread", () => {
  it("sends a message and renders the agent's reply, live over the socket", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#box"));

    const said = `hello from a dom ${Date.now()}`;
    ($(m, "#box") as HTMLInputElement).value = said;
    ($(m, "#cform") as HTMLFormElement).dispatchEvent(
      new m.window.Event("submit", { bubbles: true, cancelable: true }),
    );

    // what you said shows up as yours
    await waitUntil(() => text(m, "#thread, .thread, #pane-thread").includes(said));
    // ...and echo answers with it, delivered by the WebSocket rather than a reload
    await waitUntil(() => {
      const bubbles = [...m.window.document.querySelectorAll(".bubble")];
      return bubbles.filter((b) => (b.textContent ?? "").includes(said)).length >= 2;
    });
    expect(m.errors.join("\n")).toBe("");
  });

  it("Loop watch: an agent going in circles gets a card, and Nudge it works from there", async () => {
    const client = new DaemonClient(readDaemonConfig()!);
    const pid = (await client.addProject(makeProjectDir({ name: "loopdom", agents: [{ id: "stuck", kind: "echo" }, { id: "helper", kind: "echo" }], defaultAgent: "stuck" }))).project.id;
    const m = mount({ hash: `#p/${pid}` });
    await waitUntil(() => !!$(m, "#box"));
    // echo runs a failing npm test three times: stuck on a red test
    ($(m, "#box") as HTMLInputElement).value = "fix the adder loop:3";
    ($(m, "#cform") as HTMLFormElement).dispatchEvent(new m.window.Event("submit", { bubbles: true, cancelable: true }));
    await waitUntil(() => !!$(m, ".loopcard"), { timeoutMs: 20_000 });
    expect(text(m, ".loopcard")).toMatch(/stuck is going in circles/);
    expect(text(m, ".loopcard")).toMatch(/npm test.*3 times this turn, failing each time/);
    // the hand-off picker offers the other agent, not the stuck one
    expect([...m.window.document.querySelectorAll(".loopcard .lpto option")].map((o) => (o as HTMLOptionElement).value)).toEqual(["helper"]);
    ($(m, '.loopcard [data-loop-act="nudge"]') as HTMLElement).click();
    await waitUntil(() => [...m.window.document.querySelectorAll(".bubble")].some((b) => /Stop repeating it/.test(b.textContent ?? "")), { timeoutMs: 20_000 });
    await waitUntil(() => !!$(m, ".loopcard.lpdone"));
    expect(m.errors.join("\n")).toBe("");
  }, 60_000);

  it("clears the composer after sending, so you don't send it twice", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#box"));
    const box = $(m, "#box") as HTMLInputElement;
    box.value = `once only ${Date.now()}`;
    ($(m, "#cform") as HTMLFormElement).dispatchEvent(
      new m.window.Event("submit", { bubbles: true, cancelable: true }),
    );
    await waitUntil(() => box.value === "");
    expect(m.errors.join("\n")).toBe("");
  });

  it("Quota Relay: an agent out of quota hands the work on, and the thread says so", async () => {
    const client = new DaemonClient(readDaemonConfig()!);
    const pid = (await client.addProject(makeProjectDir({ name: "relaydom", agents: [{ id: "first", kind: "echo" }, { id: "second", kind: "echo" }], defaultAgent: "first" }))).project.id;
    const m = mount({ hash: `#p/${pid}` });
    await waitUntil(() => !!$(m, "#box"));
    // echo fails with your words: a usage-limit error, as Codex words it
    ($(m, "#box") as HTMLInputElement).value = "fail: You've hit your usage limit. Try again at 11:59 PM.";
    ($(m, "#cform") as HTMLFormElement).dispatchEvent(new m.window.Event("submit", { bubbles: true, cancelable: true }));
    await waitUntil(() => !!$(m, '.sys.quota[data-quota="quota_relay"]'), { timeoutMs: 20_000 });
    expect(text(m, '.sys.quota[data-quota="quota_relay"]')).toMatch(/first hit its usage limit — second carries on; first is back around/);
    expect(m.errors.join("\n")).toBe("");
  }, 60_000);

  it("Scorecard: a done that didn't hold shows in the leaderboard's Held up", async () => {
    const dir = makeProjectDir({ name: "scoredom", agents: [{ id: "echo", kind: "echo" }] });
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
    fs.writeFileSync(`${dir}/.gitignore`, ".loom/\n");
    execFileSync("git", ["add", "-A"], { cwd: dir });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "seed"], { cwd: dir });
    const client = new DaemonClient(readDaemonConfig()!);
    const pid = (await client.addProject(dir)).project.id;
    // echo claims the tests pass; nothing ran them — Proof says it didn't hold
    await client.send(pid, "Done. All tests pass.");
    await waitUntil(async () => (await client.chatEvents(pid, "main", { limit: 50 })).events.some((e) => e.kind === "proof"), { timeoutMs: 30_000 });
    const t = await client.turnStats(pid, { days: 7 });
    expect((t.leaderboard[0] as Record<string, any>).trust).toMatchObject({ verified: 0, contradicted: 1, holdRate: 0, costPerVerifiedUsd: null });
  }, 60_000);

  it("Replay: a chat comes back as one self-contained page, and the menu saves it", async () => {
    const client = new DaemonClient(readDaemonConfig()!);
    const pid = (await client.addProject(makeProjectDir({ name: "replaydom", agents: [{ id: "echo", kind: "echo" }] }))).project.id;
    await client.send(pid, "hello <b>there</b>");
    await waitUntil(async () => (await client.chatEvents(pid, "main", { limit: 50 })).events.some((e) => e.kind === "run_complete"));
    const html = await client.replay(pid, "main");
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain("replaydom — Main");
    expect(html).toContain("hello &lt;b&gt;there&lt;/b&gt;");
    expect(html).toContain("echo · 1 turn");
    const cfg = readDaemonConfig()!;
    const res = await fetch(`http://127.0.0.1:${cfg.port}/api/projects/${pid}/chats/main/replay?download=1`, { headers: { authorization: `Bearer ${cfg.adminToken}` } });
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="replaydom-main.replay.html"');
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect((await fetch(`http://127.0.0.1:${cfg.port}/api/projects/${pid}/chats/nope/replay`, { headers: { authorization: `Bearer ${cfg.adminToken}` } })).status).toBe(404);
  }, 60_000);

  it("Blast-Radius Shield: a force-push gets a red card, and its Stop ends the turn", async () => {
    const client = new DaemonClient(readDaemonConfig()!);
    const pid = (await client.addProject(makeProjectDir({ name: "shielddom", agents: [{ id: "echo", kind: "echo" }] }))).project.id;
    const m = mount({ hash: `#p/${pid}` });
    await waitUntil(() => !!$(m, "#box"));
    ($(m, "#box") as HTMLInputElement).value = "ship it run:git push --force origin main sleep:8000";
    ($(m, "#cform") as HTMLFormElement).dispatchEvent(new m.window.Event("submit", { bubbles: true, cancelable: true }));
    await waitUntil(() => !!$(m, ".shieldcard"), { timeoutMs: 20_000 });
    expect(text(m, ".shieldcard .sdh")).toBe("⛔ echo ran a force-push");
    expect(text(m, ".shieldcard .sdc")).toBe("git push --force origin main");
    expect(text(m, ".shieldcard .sdw")).toMatch(/rewrites the remote's history/);
    ($(m, ".shieldcard [data-shield-stop]") as HTMLElement).click();
    await waitUntil(() => text(m, ".shieldcard [data-shield-stop]") === "Stopped", { timeoutMs: 20_000 });
    expect(m.errors.join("\n")).toBe("");
  }, 60_000);

  it("Night shift: the lines in the box become tasks, and the morning report lands in the thread", async () => {
    const client = new DaemonClient(readDaemonConfig()!);
    const pid = (await client.addProject(makeProjectDir({ name: "shiftdom", agents: [{ id: "echo", kind: "echo" }] }))).project.id;
    const m = mount({ hash: `#p/${pid}` });
    await waitUntil(() => !!$(m, "#box") && !!$(m, "#morebtn"));
    ($(m, "#box") as HTMLTextAreaElement).value = "- write the notes\n- ask: which license?";
    ($(m, "#morebtn") as HTMLElement).click();
    await waitUntil(() => [...m.window.document.querySelectorAll("#loommenu [data-i]")].some((b) => /Night shift/.test(b.textContent ?? "")));
    ([...m.window.document.querySelectorAll("#loommenu [data-i]")].find((b) => /Night shift/.test(b.textContent ?? "")) as HTMLElement).click();
    await waitUntil(() => !!$(m, "#cmenu.shiftpick #shgo"));
    expect(text(m, "#shn")).toBe("2 tasks · one chat each");
    ($(m, "#shto") as HTMLSelectElement).value = "echo";
    ($(m, "#shgo") as HTMLElement).dispatchEvent(new m.window.MouseEvent("mousedown", { bubbles: true }));
    await waitUntil(() => !!$(m, ".sys.shiftline"), { timeoutMs: 20_000 });
    expect(text(m, ".sys.shiftline")).toMatch(/Night shift started — 2 tasks for echo/);
    expect(($(m, "#box") as HTMLTextAreaElement).value).toBe("");
    await waitUntil(() => !!$(m, ".shiftcard"), { timeoutMs: 40_000 });
    expect(text(m, ".shiftcard .shsum")).toBe("2 tasks: 1 done (not checked), 1 needs you");
    expect([...m.window.document.querySelectorAll(".shiftcard .shst")].map((x) => x.textContent)).toEqual(["Done", "Needs you"]);
    expect(text(m, ".shiftcard .sh-needs_you .shwhyl")).toBe("asks: which license?");
    expect($(m, ".shiftcard .shtask")!.getAttribute("data-gochat")).toBeTruthy();
    expect(m.errors.join("\n")).toBe("");
  }, 90_000);

  it("Pre-flight forecast: the composer says what a turn on this agent usually costs and takes", async () => {
    const client = new DaemonClient(readDaemonConfig()!);
    const pid = (await client.addProject(makeProjectDir({ name: "fcdom", agents: [{ id: "echo", kind: "echo" }] }))).project.id;
    for (let i = 1; i <= 3; i++) await client.send(pid, `turn ${i}`);
    const m = mount({ hash: `#p/${pid}` });
    await waitUntil(() => !!$(m, "#cctx .fcst"), { timeoutMs: 20_000 });
    expect(text(m, "#cctx .fcst")).toMatch(/^~\$\d+\.\d+ · \d+s$/);
    expect($(m, "#cctx .fcst")!.getAttribute("title")).toMatch(/A turn here usually takes .* and costs .* from its last 3 turns/);
    expect(m.errors.join("\n")).toBe("");
  }, 60_000);

  it("Review Triage: a turn's card says which file to read first, and the chip opens its diff", async () => {
    const dir = makeProjectDir({ name: "triagedom", agents: [{ id: "echo", kind: "echo" }] });
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
    fs.writeFileSync(`${dir}/.gitignore`, ".loom/\n");
    execFileSync("git", ["add", "-A"], { cwd: dir });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "seed"], { cwd: dir });
    const client = new DaemonClient(readDaemonConfig()!);
    const pid = (await client.addProject(dir)).project.id;
    const m = mount({ hash: `#p/${pid}`, desktop: true });
    await waitUntil(() => !!$(m, "#box"));
    // echo writes into the auth code: worth a look before anything else
    ($(m, "#box") as HTMLInputElement).value = "write:src/auth/session.ts";
    ($(m, "#cform") as HTMLFormElement).dispatchEvent(new m.window.Event("submit", { bubbles: true, cancelable: true }));
    await waitUntil(() => !!$(m, ".turncard .trchip"), { timeoutMs: 20_000 });
    const chip = $(m, ".turncard .trchip") as HTMLElement;
    expect(chip.getAttribute("data-triage-file")).toBe("src/auth/session.ts");
    expect(chip.textContent).toBe("session.tstouches auth or security code");
    expect(text(m, ".turncard .tctri")).toMatch(/^Review first/);
    chip.click();
    // the diff dock opens on that file, its header saying why it's first
    await waitUntil(() => !!$(m, "#pane-changes .dfile.dffocus"));
    expect($(m, "#pane-changes .dfile.dffocus .p")?.textContent).toBe("src/auth/session.ts");
    expect($(m, "#pane-changes .dfile.dffocus .trbadge")?.textContent).toBe("touches auth or security code");
    expect(m.errors.join("\n")).toBe("");
  }, 60_000);

  it("Proof: a claim that didn't hold shows as a card, and Check it re-checks a turn on demand", async () => {
    // its own git project, so a turn that edits a file gets a turn card
    const dir = makeProjectDir({ name: "proofdom", agents: [{ id: "echo", kind: "echo" }] });
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
    fs.writeFileSync(`${dir}/.gitignore`, ".loom/\n");
    execFileSync("git", ["add", "-A"], { cwd: dir });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "seed"], { cwd: dir });
    const client = new DaemonClient(readDaemonConfig()!);
    const pid = (await client.addProject(dir)).project.id;
    const m = mount({ hash: `#p/${pid}` });
    await waitUntil(() => !!$(m, "#box"));
    // echo repeats you: its reply claims the tests pass, in a project with no test command
    ($(m, "#box") as HTMLInputElement).value = "write:notes.txt Done. All tests pass.";
    ($(m, "#cform") as HTMLFormElement).dispatchEvent(new m.window.Event("submit", { bubbles: true, cancelable: true }));
    await waitUntil(() => !!$(m, ".proofcard"), { timeoutMs: 20_000 });
    const card = $(m, ".proofcard") as HTMLElement;
    expect(card.classList.contains("v-contradicted")).toBe(true);
    expect(card.querySelector(".pfh b")?.textContent).toBe("Didn\u2019t hold");
    expect(card.querySelector(".pfc li.pf-contradicted .pfw")?.textContent).toBe("no test command ran this turn");
    expect(card.querySelector(".pfauto")).toBeTruthy();
    // Check it, on the turn's card, asks again (over HTTP) and the thread gets a second card
    await waitUntil(() => !!$(m, ".turncard [data-proof-at]"), { timeoutMs: 20_000 });
    ($(m, ".turncard [data-proof-at]") as HTMLElement).click();
    await waitUntil(() => m.window.document.querySelectorAll(".proofcard").length === 2, { timeoutMs: 20_000 });
    expect(m.errors.join("\n")).toBe("");
  }, 60_000);

  it("renders an agent reply as markdown, not literal characters", async () => {
    // The echo agent replies with your text, so a markdown message round-trips
    // into an agent bubble we can inspect for real rendering.
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#box"));
    const stamp = Date.now();
    // (echo prepends "echo(id): " to the first line, so the marker + the list
    // and inline markup live on later lines where line-start rules still hold.)
    const md = `marker ${stamp}\n\n- one\n- two\n\n**bold ${stamp}** and \`code\``;
    ($(m, "#box") as HTMLInputElement).value = md;
    ($(m, "#cform") as HTMLFormElement).dispatchEvent(
      new m.window.Event("submit", { bubbles: true, cancelable: true }),
    );
    await waitUntil(() => {
      const bubbles = [...m.window.document.querySelectorAll(".msg.agent .bubble.md")];
      return bubbles.some((b) => (b.textContent ?? "").includes(`marker ${stamp}`));
    });
    const bubble = [...m.window.document.querySelectorAll(".msg.agent .bubble.md")].find((b) =>
      (b.textContent ?? "").includes(`marker ${stamp}`),
    ) as HTMLElement;
    // the - became a real list, the ** became bold, the ` became inline code
    expect(bubble.querySelectorAll(".mdlist li").length, "list items").toBeGreaterThanOrEqual(2);
    expect(bubble.querySelector("strong")?.textContent).toContain(`bold ${stamp}`);
    expect(bubble.querySelector("code.mdi"), "inline code").toBeTruthy();
    // the literal markdown syntax is gone from the output
    expect(bubble.innerHTML).not.toContain("**bold");
    expect(m.errors.join("\n")).toBe("");
  }, 20_000);
});

/**
 * A project holds conversations. Main is implicit and can't be deleted; the
 * others are yours to make and forget.
 */
describe("web app · chats", () => {
  it("lists Main under the selected project, and offers a new one", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, ".crow[data-chat]"));
    expect(text(m, ".sgroup")).toContain("Main");
    expect($(m, ".crow.add[data-newchat]")).toBeTruthy();
    // main is implicit: there is nothing to forget
    expect($(m, '.crow[data-chat="main"] [data-delchat]')).toBeNull();
    expect(m.errors.join("\n")).toBe("");
  });

  it("New chat asks which agent, instead of silently picking one", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await ready(m, ".crow.add[data-newchat]");
    click($(m, ".crow.add[data-newchat]"));
    await waitUntil(() => !!$(m, "#chatpick"));
    // every agent on the project is offered — the default weave has two
    const picks = [...m.window.document.querySelectorAll("#chatpick [data-pick]")];
    expect(picks.length).toBeGreaterThanOrEqual(2);
    expect(text(m, "#chatpick .pickhead").toLowerCase()).toContain("start this chat with");
    expect(m.errors.join("\n")).toBe("");
  });
});

describe("web app · chat folders and agent groups", () => {
  it("files threads under a folder that folds, and groups the rest by agent on request", async () => {
    const call = async (method: string, p: string, body?: unknown) => {
      const r = await fetch(`${baseUrl}/api/projects/${projectId}${p}`, {
        method,
        headers: { Authorization: `Bearer ${clientToken}`, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return (await r.json()) as { chat: { id: string } };
    };
    const a = (await call("POST", "/chats", { title: "folder one", agentId: "plannerbot" })).chat.id;
    const b = (await call("POST", "/chats", { title: "folder two", agentId: "plannerbot" })).chat.id;
    const loose = (await call("POST", "/chats", { title: "loose", agentId: "execbot" })).chat.id;
    await call("PATCH", `/chats/${a}`, { folder: "Specs" });
    await call("PATCH", `/chats/${b}`, { folder: "Specs" });

    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, '.crow.fold[data-folder="Specs"]'));
    const fold = $(m, '.crow.fold[data-folder="Specs"]')!;
    expect(fold.textContent).toContain("2");
    expect($(m, `.crow.infold[data-chat="${a}"]`)).toBeTruthy();
    expect($(m, `.crow.infold[data-chat="${loose}"]`)).toBeNull();
    // folding hides what's inside, and is remembered on this device
    click(fold);
    await waitUntil(() => !$(m, `.crow[data-chat="${a}"]`));
    expect(JSON.parse(m.window.localStorage.getItem("loomFolds") || "{}")[`${projectId}|f:Specs`]).toBe(1);
    click($(m, '.crow.fold[data-folder="Specs"]'));
    await waitUntil(() => !!$(m, `.crow[data-chat="${a}"]`));

    // grouping by agent gathers the loose threads under whoever answers them
    m.window.localStorage.setItem("loomPref:chatsByAgent", "1");
    click($(m, `.crow[data-chat="${a}"]`));
    await waitUntil(() => !!$(m, `.crow.infold[data-chat="${loose}"]`));
    const heads = [...m.window.document.querySelectorAll(".crow.fold")].map((e) => e.textContent ?? "");
    expect(heads[0]).toContain("Specs");
    expect(heads.some((h) => h.includes("execbot"))).toBe(true);
    m.window.localStorage.removeItem("loomPref:chatsByAgent");
    for (const id of [a, b, loose]) await fetch(`${baseUrl}/api/projects/${projectId}/chats/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${clientToken}` } });
    expect(m.errors.join("\n")).toBe("");
  });
});

describe("web app · who's in a shared chat (#362)", () => {
  it("shows a guest's initials in the header, and typing while they compose; gone when they leave", async () => {
    const admin = readDaemonConfig()!.adminToken;
    const made = await (await fetch(`${baseUrl}/api/pair/new`, {
      method: "POST", headers: { Authorization: `Bearer ${admin}`, "content-type": "application/json" },
      body: JSON.stringify({ guest: { project: projectId, chat: "main", role: "reply", name: "Priya Shah", hours: 1 } }),
    })).json() as { token: string };
    const claim = await (await fetch(`${baseUrl}/api/pair/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: made.token, name: "Priya Shah" }) })).json() as { clientToken: string };
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, '#box[data-bound="1"]'));
    expect(text(m, "#presence")).toBe("");
    const guest = new WebSocket(`${baseUrl.replace("http", "ws")}/ws?project=${projectId}`, [`loom.bearer.${claim.clientToken}`]);
    await new Promise<void>((resolve, reject) => { guest.once("open", () => resolve()); guest.once("error", reject); });
    try {
      await waitUntil(() => text(m, "#presence .presav") === "PS", { timeoutMs: 10_000 });
      expect($(m, "#presence .presav")!.classList.contains("guest")).toBe(true);
      // the owner's own window is never in its own row
      expect(m.window.document.querySelectorAll("#presence .presav").length).toBe(1);
      guest.send(JSON.stringify({ type: "presence", chat: "main", typing: true }));
      await waitUntil(() => text(m, "#presence").includes("Priya Shah is typing"), { timeoutMs: 10_000 });
      guest.send(JSON.stringify({ type: "presence", chat: "main", typing: false }));
      await waitUntil(() => !text(m, "#presence").includes("typing"), { timeoutMs: 10_000 });
    } finally {
      guest.close();
    }
    await waitUntil(() => text(m, "#presence") === "", { timeoutMs: 10_000 });
    expect(m.errors.join("\n")).toBe("");
  }, 40_000);
});

describe("web app · side chats (#376)", () => {
  it("/btw opens a side drawer the agent answers in, keeps it out of the thread, and Bring back quotes it", async () => {
    const events = async () => ((await (await fetch(`${baseUrl}/api/projects/${projectId}/events?limit=200&chat=main`, { headers: { Authorization: `Bearer ${clientToken}` } })).json()) as { events: Array<{ kind: string; payload: { text?: string } }> }).events;
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, '#box[data-bound="1"]'));
    const before = (await events()).length;
    const box = $(m, "#box") as HTMLTextAreaElement;
    box.value = "/btw what does the parser do?";
    click($(m, "#send"));
    await waitUntil(() => !!$(m, "#sidedrawer"));
    expect(text(m, "#sidedrawer .sdq")).toBe("what does the parser do?");
    expect(box.value).toBe("");
    // echo answers on the side
    await waitUntil(() => text(m, "#sidedrawer .sda .bubble").includes("what does the parser do?"), { timeoutMs: 15_000 });
    // a follow-up in the same side chat
    ($(m, "#sdbox") as HTMLTextAreaElement).value = "and the lexer?";
    click($(m, "#sdsend"));
    await waitUntil(() => m.window.document.querySelectorAll("#sidedrawer .sda:not(.live) .bubble").length === 2, { timeoutMs: 15_000 });
    // nothing of it reached the thread's log
    const after = await events();
    expect(after.length).toBe(before);
    expect(JSON.stringify(after)).not.toContain("what does the parser do?");
    // Bring back quotes the answer into the main composer, unsent
    click($(m, '#sidedrawer [data-sdback]'));
    expect(box.value.startsWith("> ")).toBe(true);
    expect((await events()).length).toBe(before);
    click($(m, "#sdclose"));
    await waitUntil(() => !$(m, "#sidedrawer"));
    expect(m.errors.join("\n")).toBe("");
  }, 40_000);
});

describe("web app · a chat's own model (#370)", () => {
  it("Model & effort… pins a model and effort to one bound chat, and the sidebar shows it", async () => {
    const call = async (method: string, p: string, body?: unknown) => {
      const r = await fetch(`${baseUrl}/api/projects/${projectId}${p}`, {
        method,
        headers: { Authorization: `Bearer ${clientToken}`, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return (await r.json()) as { chat: { id: string; model?: string; effort?: string } };
    };
    const id = (await call("POST", "/chats", { title: "model pick", agentId: "plannerbot" })).chat.id;
    try {
      const m = mount({ hash: `#p/${projectId}` });
      await waitUntil(() => !!$(m, `.crow[data-chat="${id}"]`));
      const row = $(m, `.crow[data-chat="${id}"]`)!;
      row.dispatchEvent(new m.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await waitUntil(() => !!$(m, ".menupop"));
      const item = [...m.window.document.querySelectorAll(".menupop .pickrow")].find((b) => (b.textContent ?? "").includes("Model & effort"));
      expect(item, "menu offers Model & effort").toBeTruthy();
      expect(item!.textContent).toContain("agent default");
      click(item as HTMLElement);
      await waitUntil(() => !!$(m, "#chatpick.chatmodel [data-model]"));
      // echo takes an effort, so the chips are there; type a model the list doesn't have
      ($(m, "#cmcustom") as HTMLInputElement).value = "claude-opus-5-5";
      click([...m.window.document.querySelectorAll("#cmeff [data-eff]")].find((b) => b.getAttribute("data-eff") === "high") as HTMLElement);
      click($(m, "#cmsave")!);
      await waitUntil(() => !$(m, "#chatpick"));
      const chats = (await (await fetch(`${baseUrl}/api/projects/${projectId}/chats`, { headers: { Authorization: `Bearer ${clientToken}` } })).json()) as { chats: Array<{ id: string; model?: string; effort?: string }> };
      const chat = chats.chats.find((c) => c.id === id)!;
      expect(chat.model).toBe("claude-opus-5-5");
      expect(chat.effort).toBe("high");
      await waitUntil(() => text(m, `.crow[data-chat="${id}"] .cwho`).includes("claude-opus-5-5"));
      // the Main thread follows the baton, so it never offers a model of its own
      $(m, '.crow[data-chat="main"]')!.dispatchEvent(new m.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await waitUntil(() => !!$(m, ".menupop"));
      expect(text(m, ".menupop")).not.toContain("Model & effort");
      expect(m.errors.join("\n")).toBe("");
    } finally {
      await fetch(`${baseUrl}/api/projects/${projectId}/chats/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${clientToken}` } });
    }
  });
});

describe("web app · steer a running turn (#373)", () => {
  it("shows Steer while a steerable turn runs, and puts the text into that turn", async () => {
    const call = (method: string, p: string, body?: unknown) => fetch(`${baseUrl}/api/projects/${projectId}${p}`, {
      method, headers: { Authorization: `Bearer ${clientToken}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
    }).then((r) => r.json());
    const status = () => call("GET", "") as Promise<{ project?: { agents: Array<{ id: string; busy: boolean }> }; agents?: Array<{ id: string; busy: boolean }> }>;
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, '#box[data-bound="1"]'));
    expect(($(m, "#steer") as HTMLElement).style.display).toBe("none");
    const agent = ((await status()).project?.agents ?? (await status()).agents ?? [])[0]!.id;
    await call("POST", "/messages", { text: "sleep:8000 long job", chat: "main", agentId: agent });
    await waitUntil(() => ($(m, "#steer") as HTMLElement).style.display !== "none", { timeoutMs: 10_000 }).catch(async (e) => {
      throw new Error(`${e.message}\nstatus: ${JSON.stringify(await status()).slice(0, 900)}\nstop: ${($(m, "#stop") as HTMLElement).style.display}`);
    });
    expect(text(m, "#hint")).toContain("Steer");
    const box = $(m, "#box") as HTMLTextAreaElement;
    box.value = "also add a test";
    click($(m, "#steer"));
    await waitUntil(() => [...m.window.document.querySelectorAll(".msg.user")].some((u) => (u.textContent ?? "").includes("also add a test") && !!u.querySelector(".usteer")), { timeoutMs: 10_000 });
    // the one turn answers with both, and nothing was left waiting in the queue
    await waitUntil(() => [...m.window.document.querySelectorAll(".msg.agent .bubble")].some((b) => (b.textContent ?? "").includes("long job") && (b.textContent ?? "").includes("also add a test")), { timeoutMs: 15_000 });
    expect(((await call("GET", "/queue")) as { queue?: unknown[]; items?: unknown[] }).items ?? []).toHaveLength(0);
    await waitUntil(() => ($(m, "#steer") as HTMLElement).style.display === "none");
    expect(m.errors.join("\n")).toBe("");
  }, 40_000);
});

describe("web app · New project from anywhere (#371)", () => {
  it("starts a project from a name, clones one from a URL, and still adds an existing folder", async () => {
    // never the real ~/Loom Projects: point the daemon at a temp root first
    const root = path.join(tmpDir("np-root"), "Loom Projects");
    writeDaemonConfig({ ...readDaemonConfig()!, projectsRoot: root });
    const m = mount({ hash: `#p/${projectId}` });
    await ready(m, "#newproj");
    click($(m, "#newproj"));
    await waitUntil(() => !!$(m, ".npmodal"));
    const tabs = [...m.window.document.querySelectorAll(".npseg [data-np]")].map((b) => b.textContent);
    expect(tabs).toEqual(["New", "Clone", "Existing folder"]);
    expect($(m, '.npseg [data-np="new"]')!.classList.contains("on")).toBe(true);
    // a name is all it takes; an empty one is refused under the field
    click($(m, "#pcreate"));
    await waitUntil(() => text(m, "#nperr").length > 0);
    ($(m, "#npname") as HTMLInputElement).value = "Landing Page";
    click($(m, "#pcreate"));
    await waitUntil(() => !$(m, ".npmodal"), { timeoutMs: 20_000 });
    const made = listProjects().find((p) => p.dir === path.join(root, "landing-page"));
    expect(made, "registered under the projects root").toBeTruthy();
    expect(fs.existsSync(path.join(root, "landing-page", ".git"))).toBe(true);
    expect(fs.readFileSync(path.join(root, "landing-page", "README.md"), "utf8")).toContain("Landing Page");

    // Clone: a local bare repo stands in for GitHub
    const src = makeProjectDir({ name: "cloneme" });
    fs.writeFileSync(path.join(src, ".gitignore"), ".loom/\n");
    const git = (args: string[], cwd: string) => execFileSync("git", args, { cwd, stdio: "pipe" });
    git(["init", "-q"], src); git(["add", "."], src);
    git(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-qm", "x"], src);
    const bare = path.join(tmpDir("np-bare"), "widgets.git");
    git(["clone", "-q", "--bare", src, bare], path.dirname(bare));
    click($(m, "#newproj"));
    await waitUntil(() => !!$(m, ".npmodal"));
    click($(m, '.npseg [data-np="clone"]'));
    expect(($(m, '.nppane[data-pane="clone"]') as HTMLElement).hidden).toBe(false);
    expect(($(m, '.nppane[data-pane="new"]') as HTMLElement).hidden).toBe(true);
    ($(m, "#npurl") as HTMLInputElement).value = pathToFileURL(bare).href;
    click($(m, "#pcreate"));
    await waitUntil(() => !$(m, ".npmodal"), { timeoutMs: 30_000 });
    expect(listProjects().some((p) => p.dir === path.join(root, "widgets"))).toBe(true);

    // and the folder you already have is one tab away, as before
    click($(m, "#newproj"));
    await waitUntil(() => !!$(m, ".npmodal"));
    click($(m, '.npseg [data-np="folder"]'));
    expect($(m, "#pdir")).toBeTruthy();
    click($(m, "#pcancel"));
    expect(m.errors.join("\n")).toBe("");
  }, 60_000);
});

describe("web app · PR feedback per chat (#378)", () => {
  it("the chat menu sets what comes back when this chat's PR needs work", async () => {
    const call = async (method: string, p: string, body?: unknown) => (await fetch(`${baseUrl}/api/projects/${projectId}${p}`, {
      method, headers: { Authorization: `Bearer ${clientToken}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
    })).json() as Promise<{ chat?: { id: string }; chats?: Array<{ id: string; prFeedback?: string }> }>;
    const id = (await call("POST", "/chats", { title: "pr loop" })).chat!.id;
    try {
      const m = mount({ hash: `#p/${projectId}` });
      await waitUntil(() => !!$(m, `.crow[data-chat="${id}"]`));
      $(m, `.crow[data-chat="${id}"]`)!.dispatchEvent(new m.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      await waitUntil(() => !!$(m, ".menupop"));
      const item = [...m.window.document.querySelectorAll(".menupop .pickrow")].find((b) => (b.textContent ?? "").includes("PR feedback"));
      expect(item?.textContent).toContain("CI failures");
      click(item as HTMLElement);
      await waitUntil(() => [...m.window.document.querySelectorAll(".menupop .pickrow")].some((b) => (b.textContent ?? "").includes("CI failures and reviews")));
      click([...m.window.document.querySelectorAll(".menupop .pickrow")].find((b) => (b.textContent ?? "").includes("CI failures and reviews")) as HTMLElement);
      await waitUntil(async () => ((await call("GET", "/chats")).chats ?? []).find((c) => c.id === id)?.prFeedback === "ci+reviews");
      expect(m.errors.join("\n")).toBe("");
    } finally {
      await fetch(`${baseUrl}/api/projects/${projectId}/chats/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${clientToken}` } });
    }
  });
});

describe("web app · versions of a message (#375)", () => {
  it("editing a prompt makes a new version, and ‹ › switches back to the original reply", async () => {
    const stamp = Date.now();
    const call = (method: string, p: string, body?: unknown) => fetch(`${baseUrl}/api/projects/${projectId}${p}`, {
      method, headers: { Authorization: `Bearer ${clientToken}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
    }).then((r) => r.json());
    const chat = ((await call("POST", "/chats", { title: `versions ${stamp}`, agentId: "plannerbot" })) as { chat: { id: string } }).chat.id;
    try {
      await call("POST", "/messages", { text: `first ${stamp}`, chat, agentId: "plannerbot" });
      const m = mount({ hash: `#p/${projectId}` });
      m.window.localStorage.setItem(`loomChat:${projectId}`, chat);
      await waitUntil(() => !!$(m, `.crow[data-chat="${chat}"]`));
      click($(m, `.crow[data-chat="${chat}"]`));
      const bubbles = () => [...m.window.document.querySelectorAll("#feed .msg .bubble")].map((b) => b.textContent ?? "");
      await waitUntil(() => bubbles().some((t) => t.includes(`echo(plannerbot): first ${stamp}`)), { timeoutMs: 15_000 });
      // edit the prompt: it goes out as a sibling, and the thread shows the new version
      m.window.prompt = () => `second ${stamp}`;
      const mine = [...m.window.document.querySelectorAll("#feed .msg.user")].find((u) => (u.textContent ?? "").includes(`first ${stamp}`))!;
      click(mine.querySelector(".uedit"));
      await waitUntil(() => bubbles().some((t) => t.includes(`echo(plannerbot): second ${stamp}`)), { timeoutMs: 15_000 });
      expect(bubbles().some((t) => t.includes(`first ${stamp}`))).toBe(false);
      await waitUntil(() => text(m, "#feed .brpager .brn") === "2/2", { timeoutMs: 10_000 });
      // back to the original — conversation only; nothing to rewind here
      click($(m, '#feed .brpager [aria-label="previous version"]'));
      await waitUntil(() => bubbles().some((t) => t.includes(`echo(plannerbot): first ${stamp}`)), { timeoutMs: 15_000 });
      await waitUntil(() => text(m, "#feed .brpager .brn") === "1/2");
      expect(bubbles().some((t) => t.includes(`second ${stamp}`))).toBe(false);
      expect(m.errors.join("\n")).toBe("");
    } finally {
      await fetch(`${baseUrl}/api/projects/${projectId}/chats/${chat}`, { method: "DELETE", headers: { Authorization: `Bearer ${clientToken}` } });
    }
  }, 60_000);
});

describe("web app · the sidebar collapses", () => {
  it("gives each project a caret that hides and shows its chats, and remembers", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, ".crow[data-chat]")); // open by default (it's selected)
    const caret = $(m, ".scaret[data-caret]");
    expect(caret, "a project row has a collapse caret").toBeTruthy();
    expect(caret?.classList.contains("open"), "the selected project starts open").toBe(true);

    click(caret);
    await waitUntil(() => !$(m, ".crow[data-chat]")); // chats gone
    expect($(m, ".scaret.open")).toBeNull();
    // the choice is persisted, not just visual
    const stored = JSON.parse(m.window.localStorage.getItem("loomProjOpen") || "{}");
    expect(stored[projectId]).toBe(false);
    expect(m.errors.join("\n")).toBe("");
  });
});

describe("web app · the composer", () => {
  it("is a real card — a growing textarea with an attach and a model control", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    // bindComposer stamps data-bound once it has wired the textarea; the form's
    // handler is an addEventListener, so ready()'s onsubmit check never fires.
    await waitUntil(() => !!$(m, '#box[data-bound="1"]'));
    const box = $(m, "#box");
    expect(box?.tagName).toBe("TEXTAREA"); // not a bare <input> any more
    expect((box as HTMLTextAreaElement).placeholder).toMatch(/@ for (teammates or )?files, \/ for actions/);
    expect($(m, "#attach"), "the attach button").toBeTruthy();
    expect($(m, "#modelpick"), "the model picker button").toBeTruthy();
    expect($(m, "#cfile"), "a hidden file input backs the paperclip").toBeTruthy();
    expect(m.errors.join("\n")).toBe("");
  });

  it("opens a file menu on @ and an actions menu on /", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, '#box[data-bound="1"]'));
    const box = $(m, "#box") as HTMLTextAreaElement;

    box.value = "/";
    box.setSelectionRange(1, 1);
    box.dispatchEvent(new m.window.Event("input", { bubbles: true }));
    await waitUntil(() => !!$(m, "#cmenu .cmi"));
    // the slash menu is real actions, not decoration
    expect(text(m, "#cmenu")).toMatch(/New task/i);
    expect(text(m, "#cmenu")).toMatch(/decision/i);
    expect(m.errors.join("\n")).toBe("");
  });

  /**
   * The agent chip was a dead label — you could read "opencode" but not change
   * it without hunting the sidebar. It's a real button now: click it, pick
   * another agent, and the composer is aimed there.
   */
  it("switches the agent from its own chip, not just the sidebar", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, '#box[data-bound="1"]'));
    // the chip shows who the composer talks to, once an agent is resolved
    await waitUntil(() => {
      const c = $(m, "#cagent") as HTMLElement | null;
      return !!c && c.style.display !== "none";
    });
    const chip = $(m, "#cagent") as HTMLButtonElement;
    expect(chip.tagName, "the agent chip is a real button, not a span").toBe("BUTTON");
    const before = (chip.textContent || "").trim();

    click(chip);
    await waitUntil(() => m.window.document.querySelectorAll("#cmenu [data-ai]").length > 0);
    // every agent in the project is offered
    expect(text(m, "#cmenu")).toMatch(/plannerbot/);
    expect(text(m, "#cmenu")).toMatch(/execbot/);

    // pick the one that isn't current (rows commit on mousedown)
    const rows = [...m.window.document.querySelectorAll("#cmenu [data-ai]")] as HTMLElement[];
    const other = rows.find((r) => !(r.textContent || "").includes(before)) ?? rows[rows.length - 1];
    other.dispatchEvent(new m.window.MouseEvent("mousedown", { bubbles: true }));

    // the chip now names the newly-selected agent, and the menu is gone
    await waitUntil(() => (($(m, "#cagent") as HTMLElement).textContent || "").trim() !== before);
    expect($(m, "#cmenu")?.getAttribute("style")).toMatch(/display:\s*none/);
    expect(m.errors.join("\n")).toBe("");
  });

  it("gives the message box two lines to start, not one cramped line", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, '#box[data-bound="1"]'));
    const box = $(m, "#box") as HTMLTextAreaElement;
    expect(box.rows, "two rows, not the old single line").toBe(2);
    // autosize floors the height at two lines (~48px) even when empty
    box.value = "";
    box.dispatchEvent(new m.window.Event("input", { bubbles: true }));
    expect(parseInt(box.style.height || "0", 10)).toBeGreaterThanOrEqual(48);
    expect(m.errors.join("\n")).toBe("");
  });
});

/**
 * The command palette — one search over the whole workspace, opened from
 * anywhere with ⌘K. Against the real daemon, so the file/code sections are the
 * project's actual contents.
 */
describe("web app · command palette", () => {
  it("⌘K opens it, lists commands and agents, and esc closes", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#slist .srow"));
    // from anywhere — a global capture handler, not tied to any field
    m.window.document.dispatchEvent(
      new m.window.KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }),
    );
    await waitUntil(() => !!$(m, ".palette #pq"));
    await waitUntil(() => m.window.document.querySelectorAll(".palette .prow").length > 0);
    // commands are there instantly, and the agents this project has
    expect(text(m, ".palette")).toMatch(/New task|Settings|Board/i);
    expect(text(m, ".palette")).toMatch(/plannerbot|execbot/);

    m.window.document.dispatchEvent(
      new m.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await waitUntil(() => !$(m, ".palette"));
    expect(m.errors.join("\n")).toBe("");
  });

  it("filters as you type, and navigates with the keyboard", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#slist .srow"));
    m.window.document.dispatchEvent(
      new m.window.KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }),
    );
    await waitUntil(() => !!$(m, ".palette #pq"));
    const q = $(m, "#pq") as HTMLInputElement;
    q.value = "settings";
    q.dispatchEvent(new m.window.Event("input", { bubbles: true }));
    // instant: the Settings command survives, unrelated ones drop out
    await waitUntil(() => /Settings/i.test(text(m, ".palette")));
    expect(text(m, ".palette")).not.toMatch(/New project/i);
    // the first result is selected, ready for Enter
    await waitUntil(() => !!$(m, ".palette .prow.on"));
    expect(m.errors.join("\n")).toBe("");
  });
});

/**
 * Setup — the onboarding screen.
 *
 * It reads /api/setup from the daemon rather than hardcoding a checklist, and
 * that's the thing worth locking: a setup screen that says the same words on
 * every machine is a brochure. These run against the real daemon, so the agent
 * list is whatever this machine actually has.
 */
describe("web app · settings", () => {
  it("opens Setup by itself on the first run, and only then", async () => {
    const m = mount({ firstRun: true });
    await waitUntil(() => !!$(m, "#setpane"));
    expect(m.window.localStorage.getItem("loomSetupSeen")).toBe("1");
    const again = mount();
    await waitUntil(() => !!$(again, ".sfoot #setupbtn"));
    await new Promise((r) => setTimeout(r, 700));
    expect($(again, "#setpane")).toBeFalsy();
  });

  it("opens from the sidebar foot and reads this machine, not a script", async () => {
    const m = mount();
    await waitUntil(() => !!$(m, ".sfoot #setupbtn"));
    click($(m, "#setupbtn"));
    await waitUntil(() => !!$(m, "#setpane .sgrouph"));
    // wait for the fetch, not just the shell
    await waitUntil(() => m.window.document.querySelectorAll("#setpane .srow2").length > 0);

    const groups = [...m.window.document.querySelectorAll(".sgrouph")].map((g) => g.textContent);
    expect(groups.join("|")).toContain("Runtime");
    expect(groups.join("|")).toContain("Agents that can take a turn");
    expect(groups.join("|")).toContain("Permissions");
    expect(m.errors.join("\n")).toBe("");
  });

  /**
   * The claim this replaces was mine and it was wrong: "Loom can't tell whether
   * a CLI is signed in". It can — codex has `login status`, opencode reads its
   * own credentials, and a signed-out claude refuses a -p probe in 30ms for
   * free. Believing otherwise put "Claude Code ✓ installed" on the screen while
   * `claude` answered "Not logged in" to anyone who asked, and cost an
   * afternoon of blaming the adapter.
   */
  it("says which agents are actually signed in, not just installed", async () => {
    const m = mount();
    await waitUntil(() => !!$(m, "#setupbtn"));
    click($(m, "#setupbtn"));
    await waitUntil(() => m.window.document.querySelectorAll("#setpane .srow2").length > 5);

    const body = text(m, "#setpane");
    // every installed agent resolves to a real verdict, never a shrug dressed
    // up as a tick
    expect(body).toMatch(/signed in|signed out|couldn|not installed|unknown/i);
    expect(m.errors.join("\n")).toBe("");
  });

  it("names every agent Loom can drive, with the command to check it", async () => {
    const m = mount();
    await waitUntil(() => !!$(m, "#setupbtn"));
    click($(m, "#setupbtn"));
    await waitUntil(() => m.window.document.querySelectorAll("#setpane .srow2").length > 5);

    const body = text(m, "#setpane");
    // Antigravity is listed among the agents that take a turn, not among the
    // ones you drive in their own window: `agy` runs it headless, so the IDE
    // is no longer part of the answer. Kiro is still the GUI case.
    for (const label of ["Claude Code", "Codex", "OpenCode", "Grok Code", "Antigravity", "Kiro"]) {
      expect(body, `${label} missing from setup`).toContain(label);
    }
    // and the phone, which is the part people never find on their own
    expect(body).toContain("loom up --restart --tailnet");
    expect(m.errors.join("\n")).toBe("");
  });

  /**
   * The refusal is a feature. People expect a tool that drives other apps to
   * want Accessibility, which makes "grant Accessibility to Loom" a convincing
   * thing for something else to ask. Saying so, in the app, is the defence.
   */
  it("says which permissions it does NOT want", async () => {
    const m = mount();
    await waitUntil(() => !!$(m, "#setupbtn"));
    click($(m, "#setupbtn"));
    await waitUntil(() => m.window.document.querySelectorAll("#setpane .srow2").length > 5);

    expect(text(m, "#setpane")).toContain("Accessibility");
    expect(text(m, "#setpane")).toMatch(/not needed/i);
    expect($(m, "#setpane .sdot.no"), "the refused row should be marked as such").toBeTruthy();
    expect(m.errors.join("\n")).toBe("");
  });

  it("closes on Escape", async () => {
    const m = mount();
    await waitUntil(() => !!$(m, "#setupbtn"));
    click($(m, "#setupbtn"));
    await waitUntil(() => !!$(m, "#setpane"));
    m.window.document.dispatchEvent(
      new m.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await waitUntil(() => !$(m, ".scrim"));
    expect(m.errors.join("\n")).toBe("");
  });

  /** Open Settings, then switch to one of its sections. */
  async function openSection(m: Mounted, section?: string) {
    await waitUntil(() => !!$(m, ".sfoot #setupbtn"));
    click($(m, "#setupbtn"));
    await waitUntil(() => !!$(m, ".setnav button"));
    if (section) {
      click($(m, `.setnav [data-sec="${section}"]`));
    }
  }

  it("offers every section, not just Setup", async () => {
    const m = mount();
    await openSection(m);
    const labels = [...m.window.document.querySelectorAll(".setnav button")].map((b) =>
      b.textContent?.trim(),
    );
    for (const s of ["Setup", "Diagnostics", "Preferences", "Updates", "Devices", "About"]) {
      expect(labels.join("|"), `${s} missing from the settings nav`).toContain(s);
    }
    expect(m.errors.join("\n")).toBe("");
  });

  it("Diagnostics runs loom doctor live, not a canned list", async () => {
    const m = mount();
    await openSection(m, "diagnostics");
    // a real /api/doctor round trip, one line per check
    await waitUntil(() => m.window.document.querySelectorAll("#setpane .dchk").length > 0);
    expect($(m, "#setpane .updpill"), "a pass/fail summary pill").toBeTruthy();
    expect(m.errors.join("\n")).toBe("");
  });

  it("Updates reports the build and version from the daemon", async () => {
    const m = mount();
    await openSection(m, "updates");
    await waitUntil(() => !!$(m, "#setpane .abgrid"));
    // the version the daemon actually reports, not a hardcoded page string
    expect(text(m, "#setpane .abgrid")).toContain(PKG_VERSION);
    expect($(m, "#setpane .updpill"), "an up-to-date / behind pill").toBeTruthy();
    expect(m.errors.join("\n")).toBe("");
  });

  it("Devices lists the paired client with a way to revoke it", async () => {
    const m = mount();
    await openSection(m, "devices");
    await waitUntil(() => m.window.document.querySelectorAll("#setpane .dev").length > 0);
    // this jsdom client paired under the name "jsdom" in beforeAll
    expect(text(m, "#setpane")).toContain("jsdom");
    expect($(m, "#setpane [data-revoke]"), "a revoke control").toBeTruthy();
    expect(m.errors.join("\n")).toBe("");
  });

  it("About shows the version and links to the repo", async () => {
    const m = mount();
    await openSection(m, "about");
    await waitUntil(() => !!$(m, "#setpane .abmark"));
    expect(text(m, "#setpane")).toContain(PKG_VERSION);
    const repo = $(m, '#setpane a[href*="github.com"]');
    expect(repo, "a GitHub link").toBeTruthy();
    expect(m.errors.join("\n")).toBe("");
  });

  /**
   * Simple is what a new install sees: five plain tabs and none of the
   * developer furniture. Developer mode, one switch in Preferences, brings
   * every tool back without a reload — and survives one.
   */
  it("boots in Simple mode, and Preferences' Developer switch brings every tool back", async () => {
    const m = mount({ simple: true, hash: `#p/${projectId}` });
    const doc = m.window.document;
    const tabs = () => [...doc.querySelectorAll("#tabsbox .tab")].map((t) => t.getAttribute("data-tab"));
    await waitUntil(() => tabs().length > 0);
    expect(doc.documentElement.classList.contains("simple")).toBe(true);
    expect(tabs()).toEqual(["thread", "team", "fleet", "board", "brain"]);
    // the developer furniture is marked, so html.simple hides it
    for (const sel of ["#termbtn", "#consolebtn", "#railbtn", "#cmode", "#modelpick", "#morebtn"]) {
      expect($(m, sel)?.classList.contains("devonly"), `${sel} should be developer-only`).toBe(true);
    }
    // and ⌘K doesn't offer what Simple mode hides
    await waitUntil(() => !!$(m, "#slist .srow"));
    m.window.document.dispatchEvent(new m.window.KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }));
    await waitUntil(() => doc.querySelectorAll(".palette .prow").length > 0);
    expect(text(m, ".palette")).toContain("Go to Memory");
    expect(text(m, ".palette")).not.toMatch(/Go to Orchestra|New crew goal|Toggle terminal|Go to Insights/);
    m.window.document.dispatchEvent(new m.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await waitUntil(() => !$(m, ".palette"));

    await openSection(m, "preferences");
    await waitUntil(() => !!$(m, '#setpane [data-seg="devmode"]'));
    expect($(m, '#setpane [data-seg="devmode"] [data-val="simple"]')?.classList.contains("on")).toBe(true);
    click($(m, '#setpane [data-seg="devmode"] [data-val="dev"]'));
    await waitUntil(() => tabs().includes("orchestra"));
    expect(tabs()).toEqual(expect.arrayContaining(["orchestra", "crew", "observatory"]));
    expect(doc.documentElement.classList.contains("simple")).toBe(false);
    expect(m.window.localStorage.getItem("loomDevMode")).toBe("1");

    // and back: Simple again, the extra tabs gone
    click($(m, '#setpane [data-seg="devmode"] [data-val="simple"]'));
    await waitUntil(() => !tabs().includes("orchestra"));
    expect(doc.documentElement.classList.contains("simple")).toBe(true);
    expect(m.errors.join("\n")).toBe("");
  });

  it("Preferences' theme toggle flips the whole app, not just a swatch", async () => {
    const m = mount();
    await openSection(m, "preferences");
    await waitUntil(() => !!$(m, '#setpane [data-seg="theme"]'));
    const root = m.window.document.documentElement;
    const wasDark = root.classList.contains("dark");
    // click the theme that isn't the current one; the class on <html> must follow
    click($(m, `#setpane [data-seg="theme"] [data-val="${wasDark ? "light" : "dark"}"]`));
    await waitUntil(() => root.classList.contains("dark") !== wasDark);
    expect(m.errors.join("\n")).toBe("");
  });

  /**
   * The whole point of Preferences is that a click here changes what the daemon
   * does. Flip the brain extractor off and prove the config actually moved —
   * read it straight back from the API the page also writes to.
   */
  it("Preferences writes a project's brain setting through to the daemon", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await openSection(m, "preferences");
    // the per-project knobs load after a second fetch
    await waitUntil(() => !!$(m, '#setpane [data-seg="extractor"] [data-val="off"]'));
    click($(m, '#setpane [data-seg="extractor"] [data-val="off"]'));

    await waitUntil(async () => {
      const r = await fetch(`${baseUrl}/api/projects/${projectId}/config`, {
        headers: { authorization: `Bearer ${clientToken}` },
      });
      const cfg = (await r.json()) as { brain: { extractor: string } };
      return cfg.brain.extractor === "off";
    });
    expect(m.errors.join("\n")).toBe("");

    // put it back so the next test starts from the default
    await fetch(`${baseUrl}/api/projects/${projectId}/config`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${clientToken}`, "content-type": "application/json" },
      body: JSON.stringify({ brain: { extractor: "auto" } }),
    });
  });
});

/**
 * One control per job.
 *
 * The right panel had two toggles wearing the same icon a few inches apart —
 * one in the tab strip that worked both ways, one in the panel that could only
 * close. And Interrupt sat up in the window chrome beside them, so the button
 * that stops an agent mid-turn lived next to the button that hides a file tree.
 */
describe("web app · one button per job", () => {
  it("has exactly one toggle for the right panel", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#railbtn"));
    // the tab strip's toggle is the one; the panel's own close button is gone
    expect($(m, "#railclose")).toBeNull();
    expect(m.window.document.querySelectorAll("#railbtn").length).toBe(1);
    expect(m.errors.join("\n")).toBe("");
  });

  it("that one toggle still opens and closes the panel", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#railbtn"));
    const shell = $(m, ".dshell")!;
    const openAtFirst = shell.classList.contains("railopen");

    click($(m, "#railbtn"));
    await waitUntil(() => shell.classList.contains("railopen") !== openAtFirst);
    click($(m, "#railbtn"));
    await waitUntil(() => shell.classList.contains("railopen") === openAtFirst);
    expect(m.errors.join("\n")).toBe("");
  });

  it("keeps Interrupt out of the window chrome, and in the composer", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#stop"));
    // not beside the panel toggle any more
    expect($(m, ".tabstrip #stop")).toBeNull();
    // it lives with the send button, because they're the same question
    expect($(m, "#cform #stop")).toBeTruthy();
    expect(m.errors.join("\n")).toBe("");
  });

  it("shows send while idle, and never both at once", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#send"));
    const send = $(m, "#send") as HTMLElement;
    const stop = $(m, "#stop") as HTMLElement;
    // echo agents are idle here: send is offered, stop is not
    await waitUntil(() => stop.style.display === "none");
    expect(send.style.display).not.toBe("none");
    const bothVisible = send.style.display !== "none" && stop.style.display !== "none";
    expect(bothVisible, "send and stop must never be on screen together").toBe(false);
    expect(m.errors.join("\n")).toBe("");
  });
});

/**
 * The Console.
 *
 * Errors used to have two fates: ~/.loom/daemon.log, which you must know about
 * and tail, or one of the codebase's many empty catch blocks, where they simply
 * stopped existing. Neither reaches the person looking at the window wondering
 * why nothing happened.
 */
describe("web app · the console", () => {
  it("has a console button beside the terminal button", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#consolebtn"));
    const strip = $(m, ".tabstrip")!;
    expect(strip.querySelector("#termbtn"), "the terminal button is its neighbour").toBeTruthy();
    expect(strip.querySelector("#consolebtn")).toBeTruthy();
    expect(m.errors.join("\n")).toBe("");
  });

  it("opens the dock and shows the log, not a blank drawer", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await ready(m, "#consolebtn");
    expect(($(m, "#conwrap") as HTMLElement).classList.contains("on")).toBe(false);

    click($(m, "#consolebtn"));
    await waitUntil(() => ($(m, "#conwrap") as HTMLElement).classList.contains("on"));
    // it says what it's for rather than showing an empty box
    await waitUntil(() => text(m, "#conlist").length > 0);
    expect(m.errors.join("\n")).toBe("");
  });

  it("shows a real daemon error, with its scope", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await ready(m, "#consolebtn");

    // Fail the actual messages handler so the Console still exercises a 500.
    const rt = await (daemon as unknown as { runtime(id: string): Promise<import("../src/daemon/runtime.js").ProjectRuntime> }).runtime(projectId);
    const send = vi.spyOn(rt, "sendMessage").mockRejectedValueOnce(new Error("test daemon send failure"));
    try {
      const response = await fetch(`${baseUrl}/api/projects/${projectId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${clientToken}` },
        body: JSON.stringify({ text: "hi" }),
      });
      expect(response.status).toBe(500);
    } finally { send.mockRestore(); }

    click($(m, "#consolebtn"));
    // the scope says which part of Loom spoke, and the message names the route
    await waitUntil(() => text(m, "#conlist").includes("api"));
    expect(text(m, "#conlist")).toContain("/messages");
    expect(m.errors.join("\n")).toBe("");
  }, 20_000);

  it("filters to errors only", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await ready(m, "#consolebtn");
    click($(m, "#consolebtn"));
    await waitUntil(() => !!$(m, '.conbar .lvl[data-lvl="error"]'));

    click($(m, '.conbar .lvl[data-lvl="error"]'));
    expect(($(m, '.conbar .lvl[data-lvl="error"]') as HTMLElement).classList.contains("on")).toBe(true);
    expect(($(m, '.conbar .lvl[data-lvl="all"]') as HTMLElement).classList.contains("on")).toBe(false);
    expect(m.errors.join("\n")).toBe("");
  });

  it("searches the text and filters by scope", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await ready(m, "#consolebtn");
    // Two records in different scopes, planted through the same API the app
    // itself uses for client-side reports.
    for (const [scope, message] of [["alpha", "needle in alpha"], ["beta", "hay in beta"]]) {
      await fetch(`${baseUrl}/api/logs`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${clientToken}` },
        body: JSON.stringify({ level: "info", scope, message }),
      });
    }
    click($(m, "#consolebtn"));
    await waitUntil(() => text(m, "#conlist").includes("needle"));

    // The scope menu is built from the records themselves.
    await waitUntil(() => text(m, "#conscope").includes("alpha"));

    // Search narrows to matching text…
    const search = $(m, "#consearch") as HTMLInputElement;
    search.value = "needle";
    search.dispatchEvent(new m.window.Event("input"));
    await waitUntil(() => !text(m, "#conlist").includes("beta"));
    expect(text(m, "#conlist")).toContain("needle in alpha");

    // …and an impossible query says so instead of showing an empty box.
    search.value = "zzz-no-such-line";
    search.dispatchEvent(new m.window.Event("input"));
    await waitUntil(() => text(m, "#conlist").includes("Nothing matches"));
    expect(m.errors.join("\n")).toBe("");
  });
});

/**
 * The Browser tab.
 *
 * A live page beside the project's Playwright specs, in the dock with the
 * terminals. What these prove: the tab opens and closes like its console peer,
 * the spec list is the daemon's answer rather than a hardcoded fixture, and a
 * project with no specs says what to do about it instead of showing an empty
 * box.
 */
describe("web app · the browser tab", () => {
  it("opens from the header and shows the specs pane", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await ready(m, "#browserbtn");
    expect(($(m, "#browwrap") as HTMLElement).classList.contains("on")).toBe(false);

    click($(m, "#browserbtn"));
    await waitUntil(() => ($(m, "#browwrap") as HTMLElement).classList.contains("on"));
    // The empty state teaches, not just informs: it names the ask that fills it.
    await waitUntil(() => text(m, "#speclist").length > 0);
    expect(text(m, "#speclist")).toContain("Playwright");
    expect(m.errors.join("\n")).toBe("");
  });

  it("lists a real spec once one exists on disk", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    // The daemon walks the real tree, so put a real file in it.
    const client = new DaemonClient(readDaemonConfig()!);
    const { projects } = await client.listProjects();
    const projDir = projects.find((p) => p.id === projectId)!.dir;
    fs.mkdirSync(path.join(projDir, "e2e"), { recursive: true });
    fs.writeFileSync(path.join(projDir, "e2e", "smoke.spec.ts"), "// spec\n");
    // specs are only offered in a project that uses Playwright (daemon/specs.ts)
    fs.writeFileSync(path.join(projDir, "playwright.config.ts"), "export default {};\n");

    const m = mount({ hash: `#p/${projectId}` });
    await ready(m, "#browserbtn");
    click($(m, "#browserbtn"));
    await waitUntil(() => text(m, "#speclist").includes("smoke.spec.ts"));
    expect(m.errors.join("\n")).toBe("");
  });

  it("closes from its tab and gives the pane back to the terminal", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await ready(m, "#browserbtn");
    click($(m, "#browserbtn"));
    await waitUntil(() => ($(m, "#browwrap") as HTMLElement).classList.contains("on"));

    await waitUntil(() => !!$(m, ".termtab[data-browser]"));
    click($(m, '[data-browclose]'));
    await waitUntil(() => !($(m, "#browwrap") as HTMLElement).classList.contains("on"));
    expect(m.errors.join("\n")).toBe("");
  });
});

/**
 * Review comments on a diff (#18): click a line, type, and everything leaves
 * as ONE staged message through the composer — the same contract as every
 * other send, no parallel channel.
 */
describe("web app · review comments", () => {
  it("collects line comments and stages them in the composer", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const client = new DaemonClient(readDaemonConfig()!);
    const { projects } = await client.listProjects();
    const projDir = projects.find((p) => p.id === projectId)!.dir;
    // A real dirty tree, so the changes dock has a real diff to annotate.
    const { execFileSync } = await import("node:child_process");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: projDir });
    try {
      git("init", "-q");
      git("config", "user.email", "t@t");
      git("config", "user.name", "t");
      fs.writeFileSync(path.join(projDir, "reviewed.txt"), "line one\n");
      git("add", "-A");
      git("commit", "-qm", "seed");
    } catch {
      /* already a repo from an earlier test — fine */
    }
    fs.writeFileSync(path.join(projDir, "reviewed.txt"), "line one\nline two\n");

    const m = mount({ hash: `#p/${projectId}` });
    await ready(m, '.rvbtn[data-view="scm"]');
    // Source-control rail, then the file's own row opens the changes dock.
    click($(m, '.rvbtn[data-view="scm"]'));
    await waitUntil(() => !!$(m, '.scmname[data-open="reviewed.txt"]'));
    click($(m, '.scmname[data-open="reviewed.txt"]'));
    await waitUntil(() => !!$(m, ".dl.cmt"));

    // Click the commentable line, type, Enter.
    click($(m, ".dl.cmt"));
    await waitUntil(() => !!$(m, ".cmteditor input"));
    const input = $(m, ".cmteditor input") as HTMLInputElement;
    input.value = "rename this";
    input.dispatchEvent(
      new m.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    await waitUntil(() => !!$(m, "#reviewbar"));
    expect(text(m, "#reviewbar")).toContain("1 review comment");

    // Stage: the composer carries file:line and the words.
    click($(m, "#reviewsend"));
    const box = $(m, "#box") as HTMLTextAreaElement;
    expect(box.value).toContain("reviewed.txt");
    expect(box.value).toContain("rename this");
    expect(m.errors.join("\n")).toBe("");
  });
});

/**
 * The agent picker.
 *
 * A project's roster used to be frozen at creation: install a new ADE and your
 * existing projects never heard of it, so a machine with six agents had a board
 * offering two. That looked like a bug in the board. The board was telling the
 * truth about a config that couldn't learn.
 */
describe("web app · the agent picker", () => {
  const openAgents = async (addAgentFixture = false): Promise<Mounted> => {
    const m = mount({ hash: `#p/${projectId}`, addAgentFixture });
    await waitUntil(() => !!$(m, '.rvbtn[data-view="tasks"]'));
    click($(m, '.rvbtn[data-view="tasks"]'));
    await waitUntil(() => !!$(m, "#addagents"));
    return m;
  };

  it("offers the agents that aren't in this project yet", async () => {
    const m = await openAgents();
    // the fixture project has echo agents only, so every real ADE is on offer
    await waitUntil(() => m.window.document.querySelectorAll("#addagents .addrow").length > 0);
    expect(text(m, "#addagents")).toContain("Claude Code");
    expect(text(m, "#addagents")).toContain("Codex");
    expect(m.errors.join("\n")).toBe("");
  }, 20_000);

  it("greys out an ADE that isn't installed, with the reason", async () => {
    const m = await openAgents();
    await waitUntil(() => m.window.document.querySelectorAll("#addagents .addrow").length > 0);
    // whichever are missing on this machine say so rather than vanishing —
    // "not in the list" and "not installed" send you somewhere different
    const off = m.window.document.querySelectorAll("#addagents .addrow.off");
    for (const row of off) {
      expect(row.textContent ?? "").toContain("not installed");
    }
    expect(m.errors.join("\n")).toBe("");
  }, 20_000);

  it("adds three agents with a freely typed model to the project for real", async () => {
    const m = await openAgents(true);
    // wait for the row to be *wired*, not just drawn — drawAddAgents fetches,
    // renders, then binds, and clicking between the last two is a silent no-op
    await ready(m, "#addagents .addrow:not(.off)");
    const row = $(m, "#addagents .addrow:not(.off)")!;
    const kind = row.getAttribute("data-add")!;

    click(row);
    await ready(m, '.cfscrim form');
    await waitUntil(() => m.window.document.querySelectorAll("#addmodels option").length === 2);
    expect(($(m, "#addmodels option") as HTMLOptionElement).value).toBe("suggested-model");
    expect(m.window.document.querySelector("#addmodels probe")).toBeNull();
    ($(m, "#addmodel") as HTMLInputElement).value = "custom-model";
    ($(m, "#addcount") as HTMLInputElement).value = "3";
    click($(m, '.cfscrim [type="submit"]'));
    // it lands in the roster above, and the daemon agrees
    // The daemon agrees, which is the only opinion that counts: the row could
    // vanish from the DOM for any number of reasons that aren't "it worked".
    await waitUntil(async () => {
      const res = await fetch(`${baseUrl}/api/projects/${projectId}`, {
        headers: { authorization: `Bearer ${clientToken}` },
      });
      const j = (await res.json()) as { project?: { agents?: { kind: string; model: string }[] } };
      return j.project?.agents?.filter((a) => a.kind === kind && a.model === "custom-model").length === 3;
    });
    expect(m.errors.join("\n")).toBe("");
  }, 25_000);

  it("validates the count and lets the user cancel without adding agents", async () => {
    const m = await openAgents(true);
    await ready(m, '#addagents [data-add="echo"]');
    click($(m, '#addagents [data-add="echo"]'));
    await ready(m, '.cfscrim form');
    const count = $(m, "#addcount") as HTMLInputElement;
    expect(count.value).toBe("1");
    count.value = "9";
    click($(m, '.cfscrim [type="submit"]'));
    expect(count.checkValidity()).toBe(false);
    expect($(m, '.cfscrim form')).not.toBeNull();
    click($(m, '.cfscrim [data-cancel]'));
    expect($(m, '.cfscrim form')).toBeNull();
    expect(m.errors.join("\n")).toBe("");
  });

  it("gives a new agent its kind as its role, not an invented job", async () => {
    // Self-contained: depending on a previous test having run is how a suite
    // starts passing for reasons nobody can name.
    const add = await fetch(`${baseUrl}/api/projects/${projectId}/agents`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${clientToken}` },
      body: JSON.stringify({ kind: "echo", id: `role-check-${Date.now()}` }),
    });
    const agent = (await add.json()) as { id: string; kind: string; role: string };
    expect(agent.role, "a role is a job you name, not one Loom picks").toBe("echo");
    for (const invented of ["planner", "executor", "reviewer"]) {
      expect(agent.role).not.toBe(invented);
    }
    await fetch(`${baseUrl}/api/projects/${projectId}/agents/${agent.id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${clientToken}` },
    });
  });
});

/**
 * The Brain.
 *
 * The whole premise of the product, and the tab was the projection dumped as
 * grey lines with one button on it. It now says what it holds, what it read
 * from your agents, and exactly what an agent receives — the claim next to its
 * evidence.
 */
describe("web app · the brain", () => {
  const openBrain = async (): Promise<Mounted> => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, '.tab[data-tab="brain"]'));
    click($(m, '.tab[data-tab="brain"]'));
    await waitUntil(() => !!$(m, ".pane-inner.brain"));
    return m;
  };

  it("offers a kind filter across the learned memories", async () => {
    const m = await openBrain();
    await waitUntil(() => !!$(m, ".bkinds .bkind"));
    // "All" is always there; the rest appear as kinds get learned.
    expect(text(m, ".bkinds")).toContain("All");
    expect(m.errors.join("\n")).toBe("");
  }, 20_000);

  /**
   * An empty brain should explain itself — it means nothing has been learned or
   * written down yet, not that the tab is broken.
   */
  it("explains an empty brain rather than showing a blank box", async () => {
    const m = await openBrain();
    await waitUntil(() => !!$(m, ".bempty"));
    const body = text(m, ".pane-inner.brain");
    expect(body).toContain("Nothing learned yet");
    expect(m.errors.join("\n")).toBe("");
  }, 20_000);

  it("adds a decision, and it lands in the brain as a memory", async () => {
    const m = await openBrain();
    await ready(m, "#decform");
    const said = `always double the backslashes ${Date.now()}`;
    ($(m, "#decbox") as HTMLInputElement).value = said;
    ($(m, "#decform") as HTMLFormElement).dispatchEvent(
      new m.window.Event("submit", { bubbles: true, cancelable: true }),
    );

    // the decision shows up as a memory card
    await waitUntil(() => text(m, ".bmems").includes(said));
    // and the brain agrees — the decision dual-wrote a memory unit
    const res = await fetch(`${baseUrl}/api/projects/${projectId}/brain`, {
      headers: { authorization: `Bearer ${clientToken}` },
    });
    const j = (await res.json()) as { memories: Array<{ text: string; kind: string }> };
    expect(j.memories.some((x) => x.text === said && x.kind === "decision")).toBe(true);
    expect(m.errors.join("\n")).toBe("");
  }, 25_000);

  it("shows a learned memory as a card with its kind and provenance", async () => {
    // seed one straight into the brain, then open the tab
    await fetch(`${baseUrl}/api/projects/${projectId}/brain`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${clientToken}` },
      body: JSON.stringify({ kind: "constraint", text: "The daemon serves from one template literal in app-page.ts." }),
    });
    const m = await openBrain();
    await waitUntil(() => !!$(m, ".bmem"));
    const card = text(m, ".bmem");
    expect(card).toContain("template literal");
    expect($(m, ".bmem .bbadge")?.textContent?.toLowerCase()).toContain("constraint");
    expect($(m, ".bmem [data-forget]"), "each memory can be forgotten").toBeTruthy();
    expect(m.errors.join("\n")).toBe("");
  }, 20_000);

  it("draws the brain as a graph: memories joined by the files they share", async () => {
    for (const [kind, text, entities] of [
      ["constraint", "graph: the router reads routes.ts at boot", ["src/routes.ts"]],
      ["decision", "graph: routes.ts owns every URL, nothing else registers one", ["src/routes.ts", "registerRoute"]],
      ["fact", "graph: registerRoute is called once per route", ["registerRoute"]],
    ] as const) {
      await fetch(`${baseUrl}/api/projects/${projectId}/brain`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${clientToken}` },
        body: JSON.stringify({ kind, text, entities }),
      });
    }
    const m = await openBrain();
    await ready(m, '[data-bgv="graph"]');
    click($(m, '[data-bgv="graph"]'));
    await waitUntil(() => !!$(m, "#bgraph svg"));
    const names = [...m.window.document.querySelectorAll("#bgraph .bge title")].map((t) => t.textContent ?? "");
    expect(names.some((n) => n.startsWith("src/routes.ts"))).toBe(true);
    expect(names.some((n) => n.startsWith("registerRoute"))).toBe(true);
    expect(m.window.document.querySelectorAll("#bgraph .bgl").length).toBeGreaterThanOrEqual(4);
    // a shared file lists the memories about it, and dims the rest
    const routes = [...m.window.document.querySelectorAll("#bgraph .bge")].find((g) => (g.querySelector("title")?.textContent ?? "").startsWith("src/routes.ts"))!;
    click(routes);
    expect(text(m, "#bgpick")).toContain("2 memories");
    expect(text(m, "#bgpick")).toContain("owns every URL");
    expect($(m, "#bgraph svg")?.classList.contains("focus")).toBe(true);
    click($(m, '[data-bgv="list"]'));
    await waitUntil(() => !!$(m, ".bmems"));
    expect(m.errors.join("\n")).toBe("");
  }, 20_000);
});

/**
 * Chat search, from the sidebar box.
 *
 * The box filtered project names, which is the easy half. The thread — where a
 * project's reasoning actually lives — wasn't searchable from anywhere.
 */
describe("web app · searching your conversations", () => {
  it("finds a message you sent, and says who said it", async () => {
    const said = `the sqlite decision ${Date.now()}`;
    // A real message through the real API, so there is something real to find.
    await fetch(`${baseUrl}/api/projects/${projectId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${clientToken}` },
      body: JSON.stringify({ text: said }),
    }).catch(() => {});

    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#sfilter"));
    const box = $(m, "#sfilter") as HTMLInputElement;
    box.value = "sqlite decision";
    box.dispatchEvent(new m.window.Event("input", { bubbles: true }));

    await waitUntil(() => !!$(m, ".chit"));
    expect(text(m, ".chit")).toContain("sqlite decision");
    expect(m.errors.join("\n")).toBe("");
  }, 25_000);

  it("highlights the match rather than making you find it again", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#sfilter"));
    const box = $(m, "#sfilter") as HTMLInputElement;
    box.value = "sqlite";
    box.dispatchEvent(new m.window.Event("input", { bubbles: true }));

    await waitUntil(() => !!$(m, ".chit mark"));
    expect(($(m, ".chit mark") as HTMLElement).textContent?.toLowerCase()).toBe("sqlite");
    expect(m.errors.join("\n")).toBe("");
  }, 25_000);

  it("doesn't search on one letter — that answers nothing", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#sfilter"));
    const box = $(m, "#sfilter") as HTMLInputElement;
    box.value = "s";
    box.dispatchEvent(new m.window.Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 500));
    expect($(m, ".chit")).toBeNull();
    expect(m.errors.join("\n")).toBe("");
  }, 20_000);

  it("Escape clears it", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#sfilter"));
    const box = $(m, "#sfilter") as HTMLInputElement;
    box.value = "sqlite";
    box.dispatchEvent(new m.window.Event("input", { bubbles: true }));
    await waitUntil(() => !!$(m, ".chit"));

    box.dispatchEvent(new m.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await waitUntil(() => !$(m, ".chit"));
    expect(box.value).toBe("");
    expect(m.errors.join("\n")).toBe("");
  }, 25_000);
});

describe("web app · the rest of the shell", () => {
  it("switches tabs between the thread, the board and the brain", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, '.tab[data-tab="brain"]'));

    click($(m, '.tab[data-tab="brain"]'));
    await waitUntil(() => ($(m, "#pane-brain") as HTMLElement).style.display !== "none");
    expect(($(m, "#pane-thread") as HTMLElement).style.display).toBe("none");

    click($(m, '.tab[data-tab="thread"]'));
    await waitUntil(() => ($(m, "#pane-thread") as HTMLElement).style.display !== "none");
    expect(($(m, "#pane-brain") as HTMLElement).style.display).toBe("none");
    expect(m.errors.join("\n")).toBe("");
  });

  it("filters the project list as you type, and says so when nothing matches", async () => {
    const m = mount();
    await waitUntil(() => !!$(m, "#slist .srow"));

    const filter = $(m, "#sfilter") as HTMLInputElement;
    filter.value = "weave";
    filter.dispatchEvent(new m.window.Event("input", { bubbles: true }));
    await waitUntil(() => !!$(m, "#slist .srow"));
    expect(text(m, "#slist")).toContain("weave");

    filter.value = "definitely-not-a-project";
    filter.dispatchEvent(new m.window.Event("input", { bubbles: true }));
    await waitUntil(() => !$(m, "#slist .srow"));
    expect(text(m, "#slist")).toContain("no project called");
    expect(m.errors.join("\n")).toBe("");
  });

  /**
   * Split from the N-key test below rather than sharing a window. One test that
   * opened, closed and reopened a modal was flaky under a loaded parallel run,
   * and a flake in a three-step test tells you nothing about which step.
   */
  it("opens the agent task modal from the sidebar", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    // Wait for the PROJECT, not just the shell — the same race the N-key test
    // below documents, and it was latent here too. #newtask is renderShell's and
    // shows up early, but its handler calls openTaskModal(state.pid) and
    // state.pid is renderProject's. Clicking in the gap builds no modal, which
    // only ever bites under load.
    await waitUntil(() => !!$(m, "#box"));
    // wired, not merely present — clicking a button whose handler hasn't been
    // attached yet is a no-op that looks exactly like a broken feature.
    await ready(m, "#newtask");

    click($(m, "#newtask"));
    await waitUntil(() => !!$(m, "#mtask"));
    expect($(m, "#magsel")).toBeTruthy(); // which agents to hand it to
    expect(m.errors.join("\n")).toBe("");
  }, 20_000);

  it("opens it from the N key too", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    // Wait for the PROJECT, not the shell. The shortcut calls
    // openTaskModal(state.pid), and state.pid is set by renderProject while
    // #newtask belongs to renderShell — so a wait on the sidebar can fire the
    // key into a null project, which builds no modal. That was the flake.
    await waitUntil(() => !!$(m, "#box"));
    await ready(m, "#newtask");

    m.window.document.dispatchEvent(
      new m.window.KeyboardEvent("keydown", { key: "n", bubbles: true }),
    );
    await waitUntil(() => !!$(m, "#mtask"));
    expect(m.errors.join("\n")).toBe("");
  }, 20_000);

  it("doesn't fire the N shortcut while you're typing a message", async () => {
    const m = mount({ hash: `#p/${projectId}` });
    await waitUntil(() => !!$(m, "#box"));
    const box = $(m, "#box") as HTMLInputElement;
    box.focus();

    // "n" typed into the composer is a letter, not a command
    box.dispatchEvent(new m.window.KeyboardEvent("keydown", { key: "n", bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    expect($(m, "#mtask")).toBeNull();
    expect(m.errors.join("\n")).toBe("");
  });
});

describe("web app · an agent's structured question", () => {
  it("shows option descriptions, takes several picks for a pick-any question, and sends them with Submit", async () => {
    type Rt = { log: { append: (e: Record<string, unknown>) => unknown }; answerQuestion: unknown };
    const rt = await (daemon as unknown as { runtime(id: string): Promise<Rt> }).runtime(projectId);
    const calls: unknown[][] = [];
    const real = rt.answerQuestion;
    rt.answerQuestion = async (...a: unknown[]) => { calls.push(a); };
    try {
      // the main chat, whatever an earlier test left selected
      const m = mount({ hash: `#p/${projectId}/c/main` });
      await waitUntil(() => !!$(m, "#feed"));
      await new Promise((r) => setTimeout(r, 300)); // history in, socket up
      rt.log.append({ kind: "needs_input", agentId: "plannerbot", chat: "main", payload: {
        question: "Which extras?", requestId: "req-multi", responseMode: "tool",
        questions: [{ id: "x", header: "Extras", question: "Which extras?", multiSelect: true, allowCustomAnswer: false,
          options: [{ label: "Auth", description: "sign-in with GitHub" }, { label: "Billing", description: "Stripe" }, { label: "Docs", description: "" }] }] } });
      await waitUntil(() => !!$(m, '.nicard[data-nireq="req-multi"]'));
      const card = $(m, '.nicard[data-nireq="req-multi"]')!;
      expect(card.querySelector(".niqb.multi")).toBeTruthy();
      expect(card.textContent).toContain("sign-in with GitHub");
      expect(card.querySelector(".nitext")).toBeNull(); // the agent didn't allow free text
      const opt = (label: string) => card.querySelector(`[data-nipick="${label}"]`) as HTMLElement;
      opt("Auth").click(); opt("Docs").click(); opt("Docs").click(); opt("Billing").click();
      expect(calls).toHaveLength(0); // picks wait for Submit
      (card.querySelector(".nisend") as HTMLElement).click();
      await waitUntil(() => calls.length === 1);
      expect(calls[0]).toEqual(["plannerbot", "main", "req-multi", { x: ["Auth", "Billing"] }]);
      await waitUntil(() => card.classList.contains("done"));
      expect(text(m, '.nicard[data-nireq="req-multi"] .nidone')).toBe("↳ Auth, Billing");

      // answered somewhere else: the event folds the card by itself
      rt.log.append({ kind: "needs_input", agentId: "plannerbot", chat: "main", payload: { question: "DB?", requestId: "req-two", responseMode: "tool",
        questions: [{ id: "0", header: "DB", question: "DB?", options: [{ label: "Postgres", description: "" }] }] } });
      await waitUntil(() => !!$(m, '.nicard[data-nireq="req-two"]'));
      rt.log.append({ kind: "status", agentId: "plannerbot", chat: "main", payload: { state: "question_answered", requestId: "req-two", answers: { 0: "Postgres" } } });
      await waitUntil(() => !!$(m, '.nicard[data-nireq="req-two"].done'));
      expect(text(m, '.nicard[data-nireq="req-two"] .nidone')).toBe("↳ Postgres");
      expect(m.errors.join("\n")).toBe("");
    } finally {
      rt.answerQuestion = real;
    }
  });
});

describe("web app · what an agent's tools did", () => {
  it("opens a tool row to its output and exit code, shows its images, and keeps one checklist per turn", async () => {
    type Rt = { log: { append: (e: Record<string, unknown>) => unknown } };
    const rt = await (daemon as unknown as { runtime(id: string): Promise<Rt> }).runtime(projectId);
    const m = mount({ hash: `#p/${projectId}/c/main` });
    await waitUntil(() => !!$(m, "#feed"));
    await new Promise((r) => setTimeout(r, 300));
    rt.log.append({ kind: "tool_call", agentId: "plannerbot", chat: "main", payload: { tool: "shell", summary: "shell: npm test", command: "npm test",
      exitCode: 1, ok: false, preview: "FAIL tests/a.test.ts" } });
    rt.log.append({ kind: "tool_call", agentId: "plannerbot", chat: "main", payload: { tool: "screenshot", server: "playwright", kind: "mcp_tool_call",
      summary: "playwright · screenshot", ok: true, images: [{ path: ".loom/attachments/abc123abc123.png", mime: "image/png" }] } });
    rt.log.append({ kind: "status", agentId: "plannerbot", chat: "main", payload: { state: "plan_updated", plan: [{ step: "write tests", status: "inProgress" }, { step: "fix", status: "pending" }] } });
    rt.log.append({ kind: "status", agentId: "plannerbot", chat: "main", payload: { state: "plan_updated", plan: [{ step: "write tests", status: "completed" }, { step: "fix", status: "inProgress" }] } });
    await waitUntil(() => !!$(m, ".plancheck") && !!$(m, ".toolimgs"));
    const run = [...m.window.document.querySelectorAll(".tool.hasdet")].find((r) => /npm test/.test(r.textContent ?? ""))! as HTMLElement;
    expect(run.classList.contains("tfail")).toBe(true);
    expect(run.textContent).toContain("exit 1");
    run.click();
    expect(run.classList.contains("open")).toBe(true);
    expect(run.querySelector(".tooldet")!.textContent).toContain("FAIL tests/a.test.ts");
    expect($(m, ".toolimgs img")!.getAttribute("data-att")).toBe(".loom/attachments/abc123abc123.png");
    expect(m.window.document.querySelectorAll(".plancheck")).toHaveLength(1); // updated in place
    expect(text(m, ".plancheck .pcn")).toBe("1/2");
    expect(m.errors.join("\n")).toBe("");
  });
});
