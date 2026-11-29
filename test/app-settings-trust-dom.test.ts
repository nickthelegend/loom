import { afterEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { config, mount, response, type Mounted } from './web-trust-mount.js';
import { waitUntil } from './helpers.js';
const live: Mounted[] = [];
afterEach(() => live.splice(0).forEach(m => m.close()));
it('all five destructive Settings actions use in-app confirmation', () => {
  const source = readFileSync(new URL('../src/web/settings.js', import.meta.url), 'utf8');
  expect(source).not.toMatch(/window\.confirm|[^a-zA-Z.]confirm\(/);
  expect(source.match(/await askConfirm\(/g)).toHaveLength(5);
});
it('unused-device cleanup reports successful removals, not request count', async () => {
  const m = await mount((path, init) => init.method === 'DELETE' ? path.endsWith('/b') ? response({ error: 'Device unavailable' }, 500) : {} : { clients: ['a', 'b'].map(id => ({ id, name: id, createdAt: 1 })) }); live.push(m);
  m.app.openSettingsModal('devices'); await waitUntil(() => !!m.$('#devstale')); m.click('#devstale'); m.click('[data-cf="1"]');
  await waitUntil(() => m.$('#toast').textContent === 'Removed 1 of 2 unused devices');
});
it('model rows save the existing payload and malformed stored JSON gets a plain explanation', async () => {
  const m = await mount(); live.push(m); const requests: any[] = [];
  const api = async (path: string, init?: RequestInit) => {
    if (init?.method === 'PUT') { requests.push(JSON.parse(String(init.body))); return {}; }
    if (path.endsWith('/config')) return config;
    if (path === '/api/model-routing') return { aliases: { fast: 'echo/model' }, caps: { fast: { usd: 5 } }, usage: [], health: [] };
    return {};
  };
  await m.app.renderModelRouting(m.$('#root'), 'p', api);
  expect(m.$('.setphead').textContent).toBe('Models'); expect(m.$('#root').textContent).not.toMatch(/JSON object|JSON array/);
  m.value('[data-rows="mraliases"] [data-value]', 'echo/other'); m.value('[data-rows="mrcaps"] [data-tokens]', '1000'); m.click('#mrsave');
  await waitUntil(() => requests.length === 1);
  expect(requests[0]).toMatchObject({ aliases: { fast: 'echo/other' }, caps: { fast: { usd: 5, tokens: 1000 } } });
  m.value('#mraliases', '{fast:'); m.click('#mrsave'); expect(m.$('#mrstatus').textContent).toContain('Check the entries'); expect(m.$('#mrstatus').textContent).not.toMatch(/Unexpected token|SyntaxError/);
});
it('Operations reports beside the clicked button and never falls back to raw JSON', async () => {
  const m = await mount(); live.push(m);
  const api = async (path: string, init?: RequestInit) => {
    if (path === '/api/projects') return { projects: [] };
    if (init?.method === 'PUT') return { unknownField: { secretDetail: 'not user facing' } };
    if (path.includes('/crashes/')) return { format: 'loom-crash', at: '2026-01-01T00:00:00Z', version: '2.2', platform: 'win32', error: 'Error: hidden stack\n at internal.js:42', logs: [] };
    return { backup: null, log: {}, crashes: ['crash-fixture.json'] };
  };
  m.app.renderOps(m.$('#root'), api); await waitUntil(() => !!m.$('#ops-save-backup')); m.click('#ops-save-backup');
  await waitUntil(() => m.$('#ops-save-backup')?.nextElementSibling?.textContent === 'Operation completed.');
  expect(m.$('#root').textContent).not.toContain('unknownField'); expect(m.$('#root').textContent).not.toContain('secretDetail');
  m.click('[data-crash]'); await waitUntil(() => m.$('[data-crash]').nextElementSibling?.textContent?.includes('Loom stopped unexpectedly') === true);
  expect(m.$('#root').textContent).not.toContain('hidden stack'); expect(m.$('#root').textContent).not.toContain('internal.js');
});

it.each(['light', 'dark'])('model fields wrap at narrow widths in %s theme', async theme => {
  const m = await mount(); live.push(m); m.styles();
  Object.defineProperty(m.w, 'innerWidth', { value: 360 });
  m.w.document.documentElement.classList.toggle('dark', theme === 'dark');
  const api = async (path: string) => path === '/api/model-routing' ? { aliases: { fast: 'echo/model' }, caps: {}, usage: [], health: [] } : {};
  await m.app.renderModelRouting(m.$('#root'), null, api);
  expect(m.w.getComputedStyle(m.$('.mrrow')).flexWrap).toBe('wrap');
  expect(m.w.getComputedStyle(m.$('.mrrow input')).minWidth).toBe('0px');
});

it.each(['accounts', 'agentskills'])('%s removal defaults to Cancel and Enter outside buttons never removes', async section => {
  const m = await mount(path => path === '/api/accounts' ? { accounts: [{ id: 'work', kind: 'codex', label: 'Work', configDir: '/tmp/work' }] } : { agents: [{ agent: 'codex', dir: '/tmp/skills', skills: [{ id: 'loom', installed: true, managed: true, current: true }] }] }, true); live.push(m);
  m.app.openSettingsModal(section);
  const selector = section === 'accounts' ? '[data-acctforget]' : '[data-skillsdo="uninstall"]';
  await waitUntil(() => !!m.$(selector)); m.click(selector);
  expect(m.w.document.activeElement).toBe(m.$('[data-cf="0"]')); expect(m.$('[data-cf="1"]').classList.contains('cfdanger')).toBe(true);
  m.$('.cfmodal').focus(); m.key(m.w.document, 'Enter'); await Promise.resolve();
  expect(m.$('.cfscrim')).toBeNull(); expect(m.calls.filter(c => c.init.method === 'POST' || c.init.method === 'DELETE')).toHaveLength(0);
});
