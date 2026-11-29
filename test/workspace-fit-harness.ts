import fs from 'node:fs';
import path from 'node:path';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { vi } from 'vitest';

const code = buildSync({ stdin: { contents: `
export { state } from './state.js';
export { renderShell } from './shell.js';
export { renderProject } from './project.js';
export { drawStatusbar,loadLoomPad } from './statusbar.js';
export * from './workspace-r4/panels.js';
export * from './workspace-r4/index.js';
export * from './workspace-r4/workspace.js';
export * from './workspace-r4/appearance.js';
export { openSessions } from './agents-r4.js';
export { registerPhoneWeb,renderPhonePanel,mountPhoneComposer } from './r4-phone.js';
export { registerTeamsR4,mountStandup } from './teams-r4.js';
export { createFleet } from './project/fleet.js';
export { installCostUI,monthHtml } from './cost-r4.js';
`, resolveDir: path.resolve('src/web') }, bundle: true, write: false, format: 'iife', globalName: 'fit', target: 'es2022' }).outputFiles[0].text;
const css = fs.readdirSync('src/web/styles').filter(f => f.endsWith('.css')).map(f => fs.readFileSync(path.join('src/web/styles', f), 'utf8')).join('\n');
export const project = { id: 'p', name: 'Test project', agents: [], chats: [{ id: 'main', title: 'Main', lastReplyId: 2 }], costUsd: 0, status: 'idle', activity: [] };
export async function flush(){ for (let n = 0; n < 20; n++) await Promise.resolve(); }
export function mount(options: { search?: string; hash?: string; simple?: boolean; fakeTimers?: boolean; respond?: (url: string, init: RequestInit) => unknown } = {}) {
  const requests: Array<{ url: string; method: string; body?: string }> = [], errors: string[] = [];
  const virtualConsole = new VirtualConsole(); virtualConsole.on('jsdomError', e => { if (!e.message.includes('CSS stylesheet') && !e.message.includes('HTMLCanvasElement')) errors.push(e.message); });
  const dom = new JSDOM('<html><head><meta name="theme-color"><style>' + css + '</style></head><body><div id="root"></div><div id="toast"></div></body></html>', {
    url: 'http://localhost/app' + (options.search || '') + (options.hash || '#p/p'), runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
    beforeParse(w){
      w.localStorage.setItem('loomClientToken', 'test'); w.localStorage.setItem('loomSetupSeen', '1'); w.localStorage.setItem('loomDevMode', options.simple ? '0' : '1');
      w.scrollTo = () => {}; w.HTMLElement.prototype.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {};
      w.matchMedia = ((q: string) => ({ matches: /min-width/.test(q), addEventListener(){}, removeEventListener(){}, addListener(){}, removeListener(){} })) as typeof w.matchMedia;
      w.ResizeObserver = class { observe(){} unobserve(){} disconnect(){} } as unknown as typeof w.ResizeObserver;
      w.WebSocket = class extends w.EventTarget { readyState = 1; send(){} close(){} } as unknown as typeof w.WebSocket;
      w.confirm = vi.fn(() => true);
      if (options.fakeTimers) {
        w.setInterval = ((fn: TimerHandler, ms?: number) => setInterval(fn as () => void, ms)) as unknown as typeof w.setInterval;
        w.clearInterval = (id => clearInterval(id as unknown as ReturnType<typeof setInterval>)) as typeof w.clearInterval;
        w.setTimeout = ((fn: TimerHandler, ms?: number) => setTimeout(fn as () => void, ms)) as unknown as typeof w.setTimeout;
        w.clearTimeout = (id => clearTimeout(id as unknown as ReturnType<typeof setTimeout>)) as typeof w.clearTimeout;
        w.Date = Date;
      }
      w.fetch = (async (url: string, init: RequestInit = {}) => {
        requests.push({ url: String(url), method: init.method || 'GET', body: init.body as string });
        let data = options.respond?.(String(url), init);
        if (data instanceof Error) return new Response(JSON.stringify({ error: data.message }), { status: 500 });
        if (data === undefined) {
          if (url === '/api/projects') data = { projects: [project] };
          else if (url === '/api/projects/p') data = { project };
          else if (url === '/api/workspace') data = { revision: '1', layouts: [], sidebar: { sections: [], projects: [] } };
          else if (url === '/api/inbox') data = { count: 0, items: [] };
          else if (url.endsWith('/chats')) data = { chats: project.chats };
          else if (url.endsWith('/pins')) data = { pins: [] };
          else if (url.endsWith('/presentation')) data = { expanded: {}, totals: { costUsd: 0, tokens: 0, turns: 0 } };
          else if (url.endsWith('/draft')) data = { revision: '1', text: '', draft: '' };
          else if (url.startsWith('/api/projects/p/events')) data = { events: [], live: [] };
          else if (url === '/api/onboarding') data = { steps: [] };
          else if (url === '/api/scoreboard') data = { byKindModel: [] };
          else return new Response(JSON.stringify({ error: 'Unavailable in test' }), { status: 503 });
        }
        return { ok: true, status: 200, json: async () => data };
      }) as typeof w.fetch;
    },
  });
  dom.window.document.documentElement.classList.toggle('simple', !!options.simple);
  dom.window.eval(code);
  const w = dom.window, api = (w as unknown as { fit: any }).fit;
  api.state.projects = [project]; api.state.pid = 'p'; api.state.chat = 'main'; api.state.project = project;
  const $ = (selector: string) => w.document.querySelector(selector) as HTMLElement;
  const click = (selector: string) => { const el = $(selector); if (!el) throw new Error('Missing ' + selector); el.click(); };
  const input = (selector: string, text: string) => { const el = $(selector) as HTMLInputElement; el.value = text; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
  return { w, api, $, click, input, requests, errors, close(){ w.close(); } };
}
