import { afterEach, expect, it } from 'vitest';
import { composerView, config, mount, type Mounted } from './web-trust-mount.js';
import { waitUntil } from './helpers.js';
const live: Mounted[] = [];
afterEach(() => live.splice(0).forEach(m => m.close()));
async function setup(dev = false) { const m = await mount(path => path === '/api/projects/p' ? { project: { id: 'p', name: 'Project', agents: [] } } : path.endsWith('/config') ? config : { projects: [], agents: [], guides: [], tours: [] }, dev); live.push(m); return m; }
it('filters Settings navigation and project tools in Simple mode; changing mode updates the nav', async () => {
  const m = await setup(); m.app.openSettingsModal('preferences');
  expect(m.$('#setnav').textContent).not.toMatch(/Diagnostics|Operations|CLI aliases|Models/);
  expect(m.$('#setpane').textContent).toContain('This device');
  expect(m.$('#setpane').textContent).not.toMatch(/loom_scoreboard|Project hooks|Manage skills/);
  expect(m.$('[data-project-preferences]')).toBeTruthy();
  m.click('[data-seg="devmode"] [data-val="dev"]'); expect(m.$('#setnav').textContent).toContain('Diagnostics');
  m.click('[data-seg="devmode"] [data-val="simple"]'); expect(m.$('#setnav').textContent).not.toContain('Diagnostics');
});
it('filters slash actions and palette extras; composing Enter does not run a command', async () => {
  const m = await setup(); const { composer } = composerView(m); composer.bindComposer(); m.value('#box', '/');
  const menu = m.$('#cmenu'); expect(menu).toBeTruthy(); expect(menu.textContent).not.toMatch(/Pick a model|Browse skills|MCP servers|Saved prompts/);
  composer.closeMenu(); m.app.openPalette();
  expect(m.$('#pbody').textContent).not.toMatch(/Model scoreboard|Diagnostics|Split right|layout/i);
  m.key(m.$('#pq'), 'Enter', { isComposing: true }); expect(m.$('#pq')).toBeTruthy();
  m.key(m.w.document, 'Escape');
});
it('shows the same shortcut surface for ? and menu commands and omits Developer rows', async () => {
  const m = await setup(); m.app.openShortcuts(); const first = m.$('#setpane').textContent;
  expect(first).not.toMatch(/Go to Orchestra|Go to Crew|Go to Insights|Toggle terminal/);
  m.key(m.w.document, 'Escape'); m.app.runCommand('shortcuts'); expect(m.$('#setpane').textContent).toBe(first);
  expect(m.$('[data-shortcut="palette"]')).toBeTruthy();
  m.key(m.w.document, 'Escape'); const pane = m.$('#root'); m.app.renderShortcuts(pane);
  expect(pane.textContent).not.toMatch(/Go to Orchestra|Go to Crew|Go to Insights/);
});
it('omits empty memory injections and marks populated explanations Developer-only', async () => {
  const m = await setup();
  const event = { id: 1, kind: 'status', agentId: 'echo', ts: Date.now(), payload: { state: 'memory_injection', turn: 14, memories: [] as any[] } };
  m.$('#feed').innerHTML = m.app.lineFor(event); expect(m.$('#feed details.memory-injection')).toBeNull();
  event.payload.memories = [{ text: 'Use the existing API', score: 1, reason: 'Relevant' }];
  m.$('#feed').innerHTML = m.app.lineFor(event); expect(m.$('details.memory-injection').classList.contains('devonly')).toBe(true);
});
it('the fleet checklist asks before switching modes and Cancel leaves Simple mode intact', async () => {
  const m = await mount(path => path === '/api/onboarding' ? { steps: [{ id: 'fleet', title: 'Run a fleet', action: 'run-fleet' }] } : { agents: [], guides: [], examples: [], byKindModel: [] }); live.push(m);
  m.app.state.projects = [{ id: 'p', name: 'Project', agents: [] }]; let opened = 0;
  m.app.renderHome(m.$('#root'), { openProject: () => opened++ }); await waitUntil(() => !!m.$('[data-home="run-fleet"]'));
  m.click('[data-home="run-fleet"]'); expect(m.$('.cfscrim')).toBeTruthy(); expect(m.app.devMode()).toBe(false);
  m.click('[data-cf="0"]'); await Promise.resolve(); expect(opened).toBe(0); expect(m.app.devMode()).toBe(false);
  m.click('[data-home="run-fleet"]'); m.click('[data-cf="1"]'); await waitUntil(() => opened === 1); expect(m.app.devMode()).toBe(true);
});
it('Skills Manage has one home in Project settings', async () => {
  const m = await setup(true); m.app.openSettingsModal('preferences');
  expect(m.w.document.querySelectorAll('[data-tools="skills"]')).toHaveLength(0);
  m.click('[data-project-preferences]'); await waitUntil(() => !!m.$('[data-pstools="skills"]'));
  expect(m.w.document.querySelectorAll('[data-pstools="skills"]')).toHaveLength(1);
});

it('Simple mode exposes memory and default-agent controls in Preferences and Project settings', async () => {
  const m = await setup(); m.app.openSettingsModal('preferences');
  await waitUntil(() => !!m.$('#defagent'));
  expect(m.$('#setpane').textContent).toContain('Memory extractor');
  expect(m.$('#setpane').textContent).toContain('Default agent');
  expect(m.$('#setpane').textContent).not.toMatch(/Native context continuity|Semantic retrieval|Brief style|Loom tools for agents/);
  m.click('[data-project-preferences]'); await waitUntil(() => !!m.$('.project-preferences #defagent'));
  expect(m.$('.project-preferences').textContent).toContain('Memory extractor');
  expect(m.$('.project-preferences').textContent).toContain('Default agent');
  m.click('[data-seg="extractor"] [data-val="auto"]');
  await waitUntil(() => m.calls.some(c => c.init.method === 'PATCH'));
  expect(JSON.parse(String(m.calls.find(c => c.init.method === 'PATCH')!.init.body))).toEqual({ brain: { extractor: 'auto' } });
});
it('Developer mode keeps project preferences only in Project settings with unique field IDs', async () => {
  const m = await mount(path => path.endsWith('/config') ? { ...config, brain: { extractor: 'auto' } } : path === '/api/projects/p' ? { project: { agents: [] } } : {}, true); live.push(m);
  m.app.openSettingsModal('preferences');
  expect(m.$('#setpane').textContent).not.toContain('Project memory and tools');
  expect(m.$('#defagent')).toBeNull(); expect(m.$('#extmodel')).toBeNull();
  m.click('[data-project-preferences]'); await waitUntil(() => !!m.$('#defagent'));
  expect(m.w.document.querySelectorAll('#defagent')).toHaveLength(1);
  expect(m.w.document.querySelectorAll('#extmodel')).toHaveLength(1);
  expect(m.$('.project-preferences').textContent).toContain('Native context continuity');
});
it('Triggers remains a Simple-mode palette command and opens from runCommand', async () => {
  const m = await setup(); m.app.state.showTab = () => {};
  expect(m.app.COMMANDS.find((c: any) => c.id === 'triggers').dev).toBe(false);
  m.app.openPalette(); expect(m.$('#pbody').textContent).toContain('Triggers');
  m.key(m.w.document, 'Escape'); m.app.runCommand('triggers');
  expect(m.$('.scrim').textContent).toContain('Triggers'); expect(m.app.devMode()).toBe(false);
});
it('tour keys ignore both IME signals and still respond after composition', async () => {
  const m = await setup(); m.$('#box').getBoundingClientRect = () => ({ width: 200, height: 50, top: 100, left: 100, bottom: 150, right: 300, x: 100, y: 100, toJSON() {} });
  m.app.state.startTour(true); const card = m.$('#tourcard'); expect(card).toBeTruthy();
  for (const options of [{ isComposing: true }, { keyCode: 229 }]) {
    for (const key of ['Enter', 'ArrowRight', 'Escape']) m.key(m.w.document, key, options);
    expect(card.isConnected).toBe(true);
  }
  m.key(m.w.document, 'Escape'); expect(card.isConnected).toBe(false);
});
