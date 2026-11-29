import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const bundle = build({ stdin: { contents: `
export * from './src/web/notifications.js';
export { dialog as panelDialog } from './src/web/workspace-r4/panels.js';
export * from './src/web/settings.js';
export * from './src/web/safety.js';
export * from './src/web/state.js';
export * from './src/web/project/composer.js';
export * from './src/web/project/chat-composer.js';
export * from './src/web/project/thread.js';
export * from './src/web/project/queue.js';
export * from './src/web/project/side.js';
export * from './src/web/approvals.js';
export * from './src/web/palette.js';
export * from './src/web/commands.js';
export * from './src/web/shortcuts.js';
export * from './src/web/navigation.js';
export * from './src/web/mode.js';
export * from './src/web/transcript.js';
export * from './src/web/welcome.js';
export * from './src/web/model-routing.js';
export * from './src/web/ops.js';
`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'trust', target: 'es2022' });

export type Handler = (path: string, init: RequestInit) => unknown | Promise<unknown>;
export const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
export const config = { brain: { extractor: 'off', continuity: false }, projection: { mode: 'template' }, agents: [], defaultAgent: '' };
/** Mount real bundled web modules in a browser realm, with deterministic HTTP fixtures. */
export async function mount(handler: Handler = () => ({}), dev = false) {
  const errors: string[] = [], calls: Array<{ path: string; init: RequestInit }> = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM('<!doctype html><html><head></head><body><button id="opener">Settings</button><div id="root"></div><div id="toast"></div><div id="feed"></div><div id="cqueue"></div><form id="cform"><div id="cchips"></div><textarea id="box"></textarea><div id="cmenu"></div></form></body></html>', {
    url: 'http://localhost/app#p/p', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const w = dom.window;
  w.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as any;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLElement.prototype.scrollTo = () => {};
  w.ResizeObserver = class { observe() {} disconnect() {} } as any;
  w.fetch = (async (input: string, init: RequestInit = {}) => {
    const path = String(input); calls.push({ path, init });
    const result = await handler(path, init);
    return result instanceof Response ? result : response(result ?? {});
  }) as any;
  // Exercise in-app dialogs, not jsdom's unimplemented native stubs.
  w.confirm.toString = () => 'function confirm() { [native code] }';
  w.prompt.toString = () => 'function prompt() { [native code] }';
  w.localStorage.setItem('loomDevMode', dev ? '1' : '0');
  w.eval((await bundle).outputFiles[0]!.text);
  const app = (w as any).trust;
  Object.assign(app.state, { pid: 'p', chat: 'main', selected: 'echo', daemonUp: true, token: 'test', project: { id: 'p', name: 'Test project', agents: [{ id: 'echo', kind: 'echo' }], holder: 'echo' } });
  app.applyMode();
  const $ = <T extends Element = HTMLElement>(selector: string) => w.document.querySelector<T>(selector)!;
  const click = (selector: string) => $<HTMLElement>(selector).click();
  const key = (target: Element | Document, name: string, options: Record<string, unknown> = {}) => target.dispatchEvent(new w.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...options }));
  const value = (selector: string, text: string) => { const input = $<HTMLInputElement>(selector); input.value = text; input.dispatchEvent(new w.Event('input', { bubbles: true })); };
  return { w, app, $, click, key, value, errors, calls, close: () => w.close(), styles() {
    const style = w.document.createElement('style');
    style.textContent = ['base.css', 'dialogs.css'].map(f => readFileSync(new URL('../src/web/styles/' + f, import.meta.url), 'utf8')).join('\n');
    w.document.head.appendChild(style);
  } };
}
export type Mounted = Awaited<ReturnType<typeof mount>>;
export function composerView(m: Mounted, extra: Record<string, unknown> = {}) {
  const noop = () => {};
  const view: any = { pid: 'p', chatId: 'main', attach: [], recall: { i: -1 }, planState: false, historyLoaded: true,
    refresh: noop, wantScroll: noop, drawEmpty: noop, stickOrFlag: noop, liveFor: noop, replyLength: () => '',
    orchRunForChat: () => null, wouldQueue: () => false, drawLengthPill: noop, drawOrchControls: noop,
    drawStatus: noop, setComposerMode: noop, restoreDraft: noop, saveDraft: noop, clearDraft: noop, myPrompts: () => [],
    ...extra };
  const composer = m.app.createComposer(view);
  return { view, composer };
}
