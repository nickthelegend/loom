import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import path from 'node:path';

const code = buildSync({ stdin: { contents: `
import { registerPhoneWeb } from './src/web/r4-phone.js';
import { api } from './src/web/connection.js';
import { toast } from './src/web/notifications.js';
import { undoableDelete, deletionPending } from './src/web/delete.js';
import { renderCostSettings } from './src/web/cost-r4.js';
import { registerTeamsR4 } from './src/web/teams-r4.js';
import { bindDiffQuestions } from './src/web/diff-question.js';
import { state } from './src/web/state.js';
import { diffBody } from './src/web/diff.js';
import { mountReviewDiff, r4Html, bindR4Panel } from './src/web/project/review-r4.js';
import { gitReviewHtml, bindGitReview } from './src/web/project/git-review.js';
import { createOrchestra } from './src/web/project/orchestra.js';
import { createObservatory } from './src/web/project/observatory.js';
import { mountR4Insights, mountR4Alerts } from './src/web/project/insights-r4.js';
import { createBoard } from './src/web/project/board.js';
import { createBrain } from './src/web/project/brain.js';
import { createCrew } from './src/web/project/crew.js';
import { openTriggers } from './src/web/triggers-ui.js';
window.polish = { registerPhoneWeb, api, toast, undoableDelete, deletionPending, renderCostSettings, registerTeamsR4, bindDiffQuestions, state, diffBody, mountReviewDiff, r4Html, bindR4Panel, gitReviewHtml, bindGitReview, createOrchestra, createObservatory, mountR4Insights, mountR4Alerts, createBoard, createBrain, createCrew, openTriggers };
`, resolveDir: path.resolve('.') }, bundle: true, write: false, format: 'iife', target: 'es2022' }).outputFiles[0]!.text;
export async function flush() { for (let i = 0; i < 30; i++) await Promise.resolve(); }
export function mount(handler: (url: string, init: RequestInit) => unknown = () => ({})) {
  const errors: string[] = [], requests: Array<{url: string; init: RequestInit}> = [];
  const timers = new Map<number, { at: number; callback: () => void; interval: number }>();
  let now = 100000, next = 1;
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM('<!doctype html><div id="root"></div><div id="toast"></div>', { url: 'http://localhost/app', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {};
    w.matchMedia = (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as any;
    w.ResizeObserver = class { observe() {} disconnect() {} } as any;
    w.confirm = () => true;
    Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async () => {} } });
    w.CSS ??= {} as any; w.CSS.escape = value => String(value).replace(/[^\w-]/g, c => '\\' + c);
    w.Date.now = () => now;
    w.setTimeout = ((callback: () => void, delay = 0) => { const id = next++; timers.set(id, { callback, at: now + delay, interval: 0 }); return id; }) as any;
    w.setInterval = ((callback: () => void, delay = 0) => { const id = next++; timers.set(id, { callback, at: now + delay, interval: delay }); return id; }) as any;
    w.clearTimeout = w.clearInterval = (id: number) => { timers.delete(id); };
    w.fetch = (async (input: string, init: RequestInit = {}) => {
      const url = String(input); requests.push({ url, init }); const value = await handler(url, init);
      if (value instanceof Response) return value;
      return { ok: true, status: 200, json: async () => value ?? {}, text: async () => JSON.stringify(value ?? {}) };
    }) as any;
    w.localStorage.setItem('loomDevMode', '1');
  } });
  dom.window.eval(code);
  const app = (dom.window as any).polish;
  app.state.pid = 'p'; app.state.chat = 'main'; app.state.token = 'test';
  app.state.project = { id: 'p', name: 'Project', agents: [], chats: [] };
  const doc = dom.window.document;
  return { dom, doc, app, requests, errors, timers,
    $(selector: string) { return doc.querySelector(selector) as HTMLElement; },
    async tick(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        now = due[1].at;
        if (due[1].interval) due[1].at += due[1].interval; else timers.delete(due[0]);
        due[1].callback(); await flush();
      }
      now = end; await flush();
    },
    close() { dom.window.close(); timers.clear(); },
  };
}
export const run = (id = 'r', status = 'completed') => ({ id, status, goal: 'Polish the interface', createdAt: 1000, updatedAt: 2000, tasks: [], workers: [], orchestrator: { agent: 'echo', kind: 'echo' }, branch: 'loom/run', chat: 'main', notes: [] });
export const orchestraView = (runs: unknown[]) => ({ pid: 'p', desktop: true, orch: { runs, sel: (runs[0] as any)?.id, files: {}, pinned: true }, showTab() {}, chatId: 'main', events: [], view: {} });
