import { afterEach, expect, it, vi } from 'vitest';
import { mount, flush, project } from './workspace-fit-harness.js';
const mounted: ReturnType<typeof mount>[] = [];
afterEach(() => { mounted.splice(0).forEach(m => m.close()); vi.useRealTimers(); });
it('going Home disposes the project, closes its rail and makes at most eight requests in 30 idle seconds', async () => {
  vi.useFakeTimers();
  const m = mount({ fakeTimers: true }); mounted.push(m); m.w.localStorage.setItem('loomRail', '1');
  m.api.installWorkspaceR4(); m.api.renderShell(); await flush(); expect(m.$('#box')).not.toBeNull();
  const dispose = vi.fn(); const old = m.api.state.disposeView; m.api.state.disposeView = () => { dispose(); old?.(); };
  m.click('#navhome'); await flush(); expect(dispose).toHaveBeenCalledOnce(); expect(m.api.state.timers).toHaveLength(0); expect(m.api.state.pid).toBeNull();
  expect(m.w.getComputedStyle(m.$('.rail')).display).toBe('none'); expect(m.w.document.title).not.toContain('Test project');
  expect(m.$('#hprojects').compareDocumentPosition(m.$('.r4-home-onboarding')) & m.w.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect((m.$('.r4-home-onboarding') as HTMLDetailsElement).open).toBe(false);
  m.requests.length = 0; await vi.advanceTimersByTimeAsync(30000); await flush();
  expect(m.requests.filter(r => r.url.includes('/tree'))).toHaveLength(0); expect(m.requests.length, JSON.stringify(m.requests)).toBeLessThanOrEqual(8);
});
it('waiting projects show needs you and do not count as working', async () => {
  const waiting = { ...project, status: 'working', needsInput: true, agents: [{ id: 'echo', kind: 'echo', busy: true }] };
  const m = mount({ simple: true, respond(url){ if (url === '/api/projects') return { projects: [waiting] }; if (url === '/api/projects/p') return { project: waiting }; } }); mounted.push(m);
  m.api.renderShell(); await flush(); m.api.state.projects = [waiting]; m.api.drawStatusbar();
  expect(m.$('#statusbar').textContent).not.toMatch(/\d+ working/); expect(m.$('.srow').textContent).toContain('needs you'); expect(m.w.document.title.startsWith('⏸')).toBe(true);
});

it('skips workspace and inbox polling while the document is hidden', async () => {
  vi.useFakeTimers(); const m = mount({ fakeTimers: true }); mounted.push(m); m.api.installWorkspaceR4(); m.api.renderShell(); await flush(); m.click('#navhome'); await flush();
  Object.defineProperty(m.w.document, 'hidden', { configurable: true, value: true }); m.requests.length = 0;
  await vi.advanceTimersByTimeAsync(30000); await flush(); expect(m.requests).toHaveLength(0);
});
it('project refreshes do not re-fetch pins and presentation', async () => {
  vi.useFakeTimers(); const m = mount({ fakeTimers: true }); mounted.push(m); m.api.renderShell(); await flush();
  m.api.state.ws.onmessage({ data: JSON.stringify({ type: 'hello' }) }); await flush();
  const count = () => m.requests.filter(r => /\/(pins|presentation)$/.test(r.url)).length;
  const initial = count(); expect(initial).toBeGreaterThanOrEqual(2); await vi.advanceTimersByTimeAsync(8000); await flush(); expect(count()).toBe(initial);
});

it('checks LoomPad once for existing users, then polls only when enabled', async () => {
  const m = mount({ respond(url){ if (url === '/api/loompad/health') return { up: false }; } }); mounted.push(m);
  m.api.loadLoomPad(); await flush(); expect(m.requests.filter(r => r.url === '/api/loompad/health')).toHaveLength(1);
  m.api.loadLoomPad(); await flush(); expect(m.requests.filter(r => r.url === '/api/loompad/health')).toHaveLength(1);
  m.w.localStorage.setItem('loomPadEnabled', '1'); m.api.loadLoomPad(); await flush(); expect(m.requests.filter(r => r.url === '/api/loompad/health')).toHaveLength(2);
  expect(m.api.workspaceCommands().some((c: {label: string}) => c.label === 'Connect LoomPad')).toBe(true);
});

it('discovers an existing LoomPad and remembers it when it goes offline', async () => {
  let up = true; const m = mount({ respond(url){ if (url === '/api/loompad/health') return { up }; } }); mounted.push(m);
  m.api.renderShell(); await flush();
  expect(m.w.localStorage.getItem('loomPadEnabled')).toBe('1'); expect(m.$('#statusbar').textContent).toContain('LoomPad');
  up = false; m.api.loadLoomPad(); await flush(); expect(m.$('#statusbar').textContent).toContain('LoomPad');
});
it('refreshes pins on completion and focus, without publishing surface events for streamed tokens', async () => {
  const m = mount(); mounted.push(m); m.api.renderShell(); await flush();
  const surfaces = vi.fn(); m.w.document.addEventListener('loom:surface', surfaces);
  const count = () => m.requests.filter(r => /\/(pins|presentation)$/.test(r.url)).length;
  const initial = count(); const socket = m.api.state.ws;
  for (let i = 0; i < 3; i++) socket.dispatchEvent(new m.w.MessageEvent('message', { data: JSON.stringify({ type: 'token', text: 'hello' }) }));
  await flush(); expect(count()).toBe(initial); expect(surfaces).not.toHaveBeenCalled();
  socket.dispatchEvent(new m.w.MessageEvent('message', { data: JSON.stringify({ type: 'event', event: { kind: 'run_complete' } }) })); await flush(); expect(count()).toBe(initial + 2);
  m.w.dispatchEvent(new m.w.Event('focus')); await flush(); expect(count()).toBe(initial + 4);
  Object.defineProperty(m.w.document, 'hidden', { configurable: true, value: true });
  m.w.document.dispatchEvent(new m.w.Event('visibilitychange')); await flush(); expect(count()).toBe(initial + 4);
  Object.defineProperty(m.w.document, 'hidden', { configurable: true, value: false });
  m.w.document.dispatchEvent(new m.w.Event('visibilitychange')); await flush(); expect(count()).toBe(initial + 6);
  m.click('#navhome'); await flush(); m.w.dispatchEvent(new m.w.Event('focus')); await flush(); expect(count()).toBe(initial + 6);
});
it('keeps the Developer baton and cost alongside needs you and refreshes visible projects every five seconds', async () => {
  vi.useFakeTimers(); const waiting = { ...project, status: 'working', needsInput: true, holder: 'echo', costUsd: 1.25 };
  const m = mount({ fakeTimers: true, respond(url){ if (url === '/api/projects') return { projects: [waiting] }; if (url === '/api/projects/p') return { project: waiting }; } }); mounted.push(m);
  m.api.renderShell(); await flush(); expect(m.$('.srow .m').textContent).toBe('baton echo · $1.25 · needs you');
  m.requests.length = 0; await vi.advanceTimersByTimeAsync(5000); expect(m.requests.filter(r => r.url === '/api/projects')).toHaveLength(1);
  Object.defineProperty(m.w.document, 'hidden', { configurable: true, value: true }); m.requests.length = 0;
  await vi.advanceTimersByTimeAsync(5000); expect(m.requests.filter(r => r.url === '/api/projects')).toHaveLength(0);
});
