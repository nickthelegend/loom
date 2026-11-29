import fs from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { mount, flush, run, orchestraView } from './web-views-harness.js';
const mounted: ReturnType<typeof mount>[] = [];
afterEach(() => mounted.splice(0).forEach(m => m.close()));
const setup = (handler?: Parameters<typeof mount>[0]) => { const m = mount(handler); mounted.push(m); return m; };
it('shows one Run again with options and keyboard-operable run rows', async () => {
  const runs = [run('a'), run('b')], m = setup(() => ({ runs }));
  m.app.state.tab = 'orchestra'; m.$('#root').innerHTML = '<div id="pane-orchestra"></div>';
  const view = orchestraView(runs), orch = m.app.createOrchestra(view); orch.drawOrch(); await flush();
  expect([...m.doc.querySelectorAll('button')].filter(b => b.textContent === 'Run again')).toHaveLength(1);
  expect(m.$('[data-r4fleet]')).toBeTruthy(); const row = m.$('.orun[data-run="b"]'); expect(row.tabIndex).toBe(0);
  row.dispatchEvent(new m.dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(view.orch.sel).toBe('b'); expect(m.errors).toEqual([]);
});
it('keeps the note node, focus and text across Orchestra events with the question first', async () => {
  const r = { ...run('r', 'waiting_human'), question: 'What next?' }, m = setup(() => ({ runs: [r] }));
  m.app.state.tab = 'orchestra'; m.$('#root').innerHTML = '<div id="pane-orchestra"></div>';
  const view = { ...orchestraView([r]), drawStatus() {} }, orch = m.app.createOrchestra(view); orch.drawOrch(); await flush();
  const note = m.$('[data-r4note]') as HTMLTextAreaElement; (note.closest('details') as HTMLDetailsElement).open = true;
  note.value = 'Keep this draft'; note.dispatchEvent(new m.dom.window.Event('input')); note.focus();
  const panel = m.$('[data-r4panel]'); orch.onOrchEvent({ kind: 'orchestra', payload: { phase: 'progress' } }); await m.tick(200);
  expect(m.$('[data-r4note]')).toBe(note); expect(m.$('[data-r4panel]')).toBe(panel); expect(note.value).toBe('Keep this draft'); expect(m.doc.activeElement).toBe(note);
  expect(m.$('.odetail').firstElementChild?.className).toBe('oask'); expect(m.errors).toEqual([]);
});
it('Replay advances through live redraws with exactly one playing interval and stops on leave', async () => {
  const snaps = Array.from({ length: 10 }, (_, i) => ({ timestampMs: i * 1000, agents: [], memorySnapshot: { keyFacts: [], decisionsCount: 0 }, triggerEvent: { type: 'message', description: 'Frame ' + i }, edges: [] }));
  const m = setup(url => url.endsWith('/snapshots') ? { snapshots: snaps } : url.endsWith('/decisions') ? { decisions: [] } : url.includes('/events?') ? { events: [] } : url.includes('/insights/spans') ? { spans: [] } : {});
  m.app.state.tab = 'observatory'; m.app.state.obView = 'travel'; m.$('#root').innerHTML = '<div id="pane-observatory"></div>';
  const ob = m.app.createObservatory({ pid: 'p', obNodePos: {}, obCollapsed: {} }); ob.drawObservatory(); await flush();
  m.$('#ttplay').click(); await m.tick(800); const first = m.app.state.obTravel.i;
  ob.drawObservatory(); await flush(); ob.drawObservatory(); await flush(); await m.tick(1600);
  expect(m.app.state.obTravel.i).toBeGreaterThan(first);
  expect([...m.timers.values()].filter(t => t.interval === 800)).toHaveLength(1);
  expect(m.$('#ttprev').getAttribute('aria-label')).toBe('Previous frame');
  m.app.state.tab = 'thread'; await m.tick(800); expect([...m.timers.values()].filter(t => t.interval === 800)).toHaveLength(0); expect(m.errors).toEqual([]);
});
it('ignores a late PR response after a different review modal opens', async () => {
  let resolveA!: (value: unknown) => void; const delayed = new Promise(resolve => { resolveA = resolve; });
  const pr = (title: string) => ({ available: true, pr: { title, url: 'https://example.com/pr', author: 'me', changedFiles: 1, additions: 1, deletions: 0 }, diff: '' });
  const m = setup(url => url.endsWith('/prs/1') ? delayed : pr('PR B'));
  m.$('#root').innerHTML = '<div id="pane-board"></div>';
  const board = m.app.createBoard({ pid: 'p', BCOLS: [['todo','To do','var(--primary)']], BSTATES: {}, board: { source: 'github', pins: {}, data: { available: true, cards: [1,2].map(number => ({ id: String(number), column: 'todo', title: 'PR ' + number, state: 'open', pr: { number, url: 'https://example.com/pr' } })) } } }); board.drawBoardPane(); m.$('[data-review="1"]').click(); m.$('#prx').click(); m.$('[data-review="2"]').click(); await flush();
  resolveA(pr('PR A')); await flush(); expect(m.$('#prbody').textContent).toContain('PR B'); expect(m.$('#prbody').textContent).not.toContain('PR A');
  expect(m.$('.prmodal').getAttribute('role')).toBe('dialog'); expect(m.doc.activeElement).toBe(m.$('#prx')); expect(m.errors).toEqual([]);
});
const memory = { id: 'm', kind: 'decision', text: 'Keep APIs compatible', tags: [], paths: [], scope: {}, provenance: { agentId: 'echo' } };
const brainReply = (url: string) => url.includes('/brain?') ? { memories: [memory], stats: { total: 1 } } : url.endsWith('/brain/inbox') ? { proposals: [] } : url.includes('/brain/changes') ? { changes: [] } : url.endsWith('/brain/packs') ? { packs: [] } : url.endsWith('/brain/sources') ? { sources: [] } : url.endsWith('/brain/duplicates') ? { duplicates: [] } : url.endsWith('/brain/ask') ? { answer: 'Keep the routes stable', citations: [] } : {};
it('puts memories ahead of tools and add form, with at most three visible row controls', async () => {
  const m = setup(brainReply); m.$('#root').innerHTML = '<div id="pane-brain"></div>';
  const brain = m.app.createBrain({ pid: 'p', chatId: 'main', brainView: 'mine', brainKind: '', BRAIN_KINDS: ['decision'] });
  brain.refreshBrain(); await flush(); const card = m.$('.bmem[data-mid]');
  for (const selector of ['#decform', '[data-brain-tools]']) expect(card.compareDocumentPosition(m.$(selector)) & m.dom.window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const visible = [...card.querySelectorAll('button,summary')].filter(n => !n.closest('details:not([open])') || n.tagName === 'SUMMARY'); expect(visible.length).toBeLessThanOrEqual(3);
  expect(m.doc.querySelectorAll('[data-memory-io]')).toHaveLength(1); expect(m.$('.memory-filters').tagName).toBe('DETAILS'); expect(m.errors).toEqual([]);
});
it('keeps the Memory tools, open sections and Ask answer without repeating its reads', async () => {
  const m = setup(brainReply); m.$('#root').innerHTML = '<div id="pane-brain"></div>';
  const brain = m.app.createBrain({ pid: 'p', chatId: 'main', brainView: 'mine', brainKind: '', BRAIN_KINDS: [] }); brain.refreshBrain(); await flush();
  const tools = m.$('[data-brain-tools]') as HTMLDetailsElement; tools.open = true;
  (m.$('[data-ask] input[name="question"]') as HTMLInputElement).value = 'What matters?'; m.$('[data-ask]').dispatchEvent(new m.dom.window.Event('submit', { cancelable: true })); await flush();
  brain.refreshBrain(); await flush(); expect(m.$('[data-brain-tools]')).toBe(tools); expect(tools.open).toBe(true); expect(m.$('[data-answer]').textContent).toContain('Keep the routes stable');
  expect(m.requests.filter(r => r.url.endsWith('/brain/packs'))).toHaveLength(1); expect(m.errors).toEqual([]);
});
const trigger = { id: 't', kind: 'schedule', name: 'Daily check', prompt: 'Run tests', everyMin: 60, enabled: true };
it('has one New trigger form and preserves its draft after Run now', async () => {
  const m = setup(url => url.endsWith('/automation') ? { owner: true, canEditTriggers: true, triggers: [trigger], webhooks: [], deliveries: [] } : url.endsWith('/templates') ? { templates: [] } : url.endsWith('/fire') ? { run: { ok: true } } : { triggers: [trigger], runs: [] });
  m.app.openTriggers('p', 'Project'); await flush();
  expect(m.doc.querySelectorAll('.triggersmodal form')).toHaveLength(1);
  const input = m.$('#a4-prompt') as HTMLTextAreaElement; input.value = 'Do not lose my draft';
  m.$('[data-fire]').click(); await flush(); expect(m.$('#a4-prompt')).toBe(input); expect(input.value).toBe('Do not lose my draft');
  m.$('[data-edit-trigger]').click(); expect((m.$('#a4-name') as HTMLInputElement).value).toBe('Daily check'); expect(m.errors).toEqual([]);
});
it('offers Undo before deleting a trigger and can cancel the removal', async () => {
  const m = setup(url => url.endsWith('/automation') ? { owner: true, canEditTriggers: true, triggers: [trigger], webhooks: [], deliveries: [] } : url.endsWith('/templates') ? { templates: [] } : { triggers: [trigger], runs: [] });
  m.app.openTriggers('p'); await flush(); m.$('[data-rm]').click(); m.$('#toast button').click(); await m.tick(7000);
  expect(m.requests.filter(r => r.init.method === 'DELETE')).toHaveLength(0); expect(m.$('[data-t]').hidden).toBe(false);
});
it('copies a new webhook secret and refreshes the list without replacing the form', async () => {
  const m = setup((url, init) => url.endsWith('/automation') ? { owner: true, canEditTriggers: true, triggers: [], webhooks: [], deliveries: [] } : url.endsWith('/automation/triggers') && init.method === 'POST' ? { secret: 'secret', path: '/hook', trigger: { id: 't' } } : { triggers: [], templates: [], runs: [] });
  m.app.openTriggers('p'); await flush(); const kind = m.$('#a4-kind') as HTMLSelectElement; kind.value = 'webhook'; kind.dispatchEvent(new m.dom.window.Event('change'));
  (m.$('#a4-prompt') as HTMLTextAreaElement).value = 'Handle event'; m.$('#a4-save').click(); await flush();
  expect(m.$('#a4-result button').textContent).toBe('Copy secret'); m.$('#a4-result button').click(); await flush(); expect(m.$('#toast').textContent).toBe('copied');
  expect(m.requests.filter(r => r.url.endsWith('/triggers') && !r.init.method).length).toBeGreaterThan(1); expect(m.errors).toEqual([]);
});
const insights = { compare: { current: { finishRate: 90, totalUsd: 1, tokensIn: 12 }, previous: { finishRate: 80, totalUsd: 0, tokensIn: 10 }, changes: { finishRate: { direction: 'up', delta: 10 }, totalUsd: { direction: 'up', delta: 1 }, tokensIn: { direction: 'up', delta: 2 } } }, tools: { byTool: [], byAgent: [] }, latency: { byModel: [], byAgent: [] }, approvals: { waitMs: {}, commands: [], rows: [] }, errors: [], files: { rows: [] }, hours: { entries: [] } };
it('labels metrics in words and fetches reliability at most once across five live redraws', async () => {
  const m = setup(url => url.includes('/insights/r4') ? insights : url.includes('/events/query') ? { events: [] } : {});
  const host = m.$('#root'); m.app.mountR4Insights(host, { id: 'p' }); await flush();
  for (let i = 0; i < 5; i++) { m.app.mountR4Insights(host, { id: 'p' }, m.$('.r4insights')); await m.tick(700); }
  expect(m.requests.filter(r => r.url.includes('/insights/r4'))).toHaveLength(1);
  expect([...m.doc.querySelectorAll('.obcl')].map(n => n.textContent).join(' ')).not.toMatch(/[a-z]+[A-Z][a-z]+|_/);
  expect(m.$('.r4insights').textContent).toContain('12'); expect(m.doc.querySelector('[data-add-alert]')).toBeNull(); await m.tick(30000);
  expect(m.requests.filter(r => r.url.includes('/insights/r4'))).toHaveLength(2); expect(m.errors).toEqual([]);
});
it('shows Loom rules in Alerts and renders event fields with an optional Raw view', async () => {
  const m = setup(url => url.endsWith('/alerts') ? { rules: [{ id: 'a', expression: 'queue_depth > 5' }] } : url.includes('/insights/r4') ? insights : { events: [{ id: 1, ts: 1000, kind: 'turn_finished', payload: { agentId: 'echo' } }] });
  m.app.mountR4Insights(m.$('#root'), { id: 'p' }); m.app.mountR4Alerts(m.$('#root'), { id: 'p' }); await flush();
  expect(m.$('[data-loom-alerts]').textContent).toContain('queue_depth > 5'); expect(m.$('[data-events] dt').textContent).toBe('Agent Id'); expect(m.$('[data-events] details details summary').textContent).toBe('Raw');
});
it('declines with a specific toast, populates crew selects and removes the misleading delivery action', async () => {
  let requestState = 'pending';
  const crew = { id: 'c', name: 'Fixers', teammates: [{ id: 'tester', role: 'tester', agent: 'echo' }], state: {}, active: [], busy: false };
  const m = setup((url, init) => {
    if (url.endsWith('/crews')) return { crews: [crew], roster: [], templates: [] };
    if (url === '/api/team') return { signedIn: true, github: 'alice', teams: [{ members: [{ github: 'alice' }], presence: [], crewRequests: [{ id: 'req', from: 'bob', owner: 'alice', crew: 'c', teammate: 'tester', text: 'Check tests', state: requestState }] }] };
    if (url.endsWith('/team/runners')) return { jobs: [] };
    if (url.endsWith('/crew-requests/answer')) { requestState = JSON.parse(String(init.body)).accept ? 'accepted' : 'declined'; return { result: {} }; }
    return { events: [] };
  });
  m.app.state.tab = 'crew'; m.$('#root').innerHTML = '<div id="pane-crew"></div>';
  const view = m.app.createCrew({ pid: 'p', desktop: true, chatId: 'main' }); await view.loadCrews(); await flush();
  expect(m.$('#crew-request-owner').tagName).toBe('SELECT'); expect(m.$('#crew-request-crew').textContent).toContain('Fixers');
  m.$('[data-accept="false"]').click(); await flush(); expect(m.$('#toast').textContent).toBe('Declined');
  requestState = 'accepted'; await view.loadCrews(); await flush(); const before = m.requests.filter(r => r.init.method === 'POST').length;
  expect(m.$('[data-crew-team="delivery"]')).toBeNull(); expect(m.requests.filter(r => r.init.method === 'POST')).toHaveLength(before); expect(m.errors).toEqual([]);
});
it('cancelling destructive Orchestra actions leaves the run and worktrees untouched', async () => {
  const r = { ...run('r', 'running'), tasks: [{ id: 'one', title: 'Task one', agent: 'echo', status: 'pending', dependsOn: [] }] };
  const m = setup(() => ({ runs: [r] })); m.dom.window.confirm = () => false;
  m.app.state.tab = 'orchestra'; m.$('#root').innerHTML = '<div id="pane-orchestra"></div>';
  const view = orchestraView([r]), orch = m.app.createOrchestra(view); orch.drawOrch(); await flush(); m.$('[data-r4="skip:one"]').click(); await flush();
  r.status = 'completed'; orch.drawOrch(); m.$('#oclean').click(); await flush(); expect(m.requests.filter(r => r.init.method === 'POST')).toHaveLength(0);
});
it('keeps a note and its panel node when a task changes state', async () => {
  const r = { ...run('r', 'running'), tasks: [{ id: 'one', title: 'Task', agent: 'echo', status: 'pending', dependsOn: [] }] }, m = setup(() => ({ runs: [r] }));
  m.app.state.tab = 'orchestra'; m.$('#root').innerHTML = '<div id="pane-orchestra"></div>'; const orch = m.app.createOrchestra(orchestraView([r])); orch.drawOrch();
  const panel = m.$('[data-r4panel]'), note = m.$('[data-r4note]') as HTMLTextAreaElement; note.value = 'Work in progress'; note.dispatchEvent(new m.dom.window.Event('input'));
  r.tasks[0]!.status = 'running'; orch.drawOrch(); await flush(); expect(m.$('[data-r4panel]')).toBe(panel); expect(m.$('[data-r4note]')).toBe(note); expect(note.value).toBe('Work in progress');
});
it('annotation Undo survives a live refresh without sending a delete', async () => {
  const m = setup(() => ({ annotations: [{ id: 'a', shareId: 'share', name: 'Reviewer', text: 'Please check this' }] }));
  m.$('#root').innerHTML = '<div id="feed"></div>'; m.app.registerTeamsR4(); await flush(); m.$('[data-annotation] [data-remove]').click();
  await m.tick(5100); expect(m.$('[data-annotation]')).toBeNull(); m.$('#toast button').click(); await m.tick(1000);
  expect(m.$('[data-annotation]').hidden).toBe(false); expect(m.requests.filter(r => r.init.method === 'DELETE')).toHaveLength(0);
});
it('cancelled pack removal leaves its memories untouched', async () => {
  const m = setup(url => url.endsWith('/brain/packs') ? { packs: [{ name: 'Conventions', installed: 2 }] } : brainReply(url)); m.dom.window.confirm = () => false;
  m.$('#root').innerHTML = '<div id="pane-brain"></div>'; const brain = m.app.createBrain({ pid: 'p', brainView: 'mine', brainKind: '', BRAIN_KINDS: [] }); brain.refreshBrain(); await flush(); m.$('[data-pack-rm]').click(); await flush();
  expect(m.requests.filter(r => r.init.method === 'DELETE')).toHaveLength(0);
});
it('cancelling crew Stop or Apply does not mutate the goal', async () => {
  const crew = { id: 'c', name: 'Crew', teammates: [], state: { goal: { id: 'goal', text: 'Fix it', status: 'running', cards: [] } }, active: [] };
  const m = setup(url => url.endsWith('/crews') ? { crews: [crew], roster: [] } : { events: [] }); m.dom.window.confirm = () => false;
  m.app.state.tab = 'crew'; m.$('#root').innerHTML = '<div id="pane-crew"></div>'; const view = m.app.createCrew({ pid: 'p', desktop: true }); await view.loadCrews(); await flush();
  m.$('[data-crew-act="stop"]').click(); await flush(); crew.state.goal.status = 'completed'; await view.loadCrews(); await flush(); m.$('[data-crew-act="apply"]').click(); await flush();
  expect(m.requests.filter(r => r.init.method === 'POST')).toHaveLength(0); expect(m.errors).toEqual([]);
});
it('clears a sent note and leaves Send note available when the live panel is reused', async () => {
  const r = run('r', 'running'); const m = setup((url, init) => init.method === 'POST' ? { run: r } : { runs: [r] });
  m.app.state.tab = 'orchestra'; m.$('#root').innerHTML = '<div id="pane-orchestra"></div>';
  const orch = m.app.createOrchestra({ ...orchestraView([r]), drawStatus() {} }); orch.drawOrch(); await flush();
  const note = m.$('[data-r4note]') as HTMLTextAreaElement; note.value = 'A note'; note.dispatchEvent(new m.dom.window.Event('input')); m.$('[data-r4="say"]').click(); await flush();
  expect(note.value).toBe(''); expect((m.$('[data-r4="say"]') as HTMLButtonElement).disabled).toBe(false); expect(m.errors).toEqual([]);
});
it('keeps webhook templates, sample-field preview and the optional agent in the single form', async () => {
  let previewBody: any;
  const m = setup((url, init) => url.endsWith('/automation') ? { owner: true, canEditTriggers: true, triggers: [], webhooks: [], deliveries: [] } : url.endsWith('/templates') ? { templates: [{ id: 'issue', name: 'GitHub issue', prompt: 'Handle {{body.issue.title}}', event: 'issues', payload: { issue: { number: 42, title: 'Login' } } }] } : url.endsWith('/triggers/preview') ? (previewBody = JSON.parse(String(init.body)), { prompt: 'Handle Login' }) : { triggers: [], runs: [] });
  m.app.openTriggers('p'); await flush(); const kind = m.$('#a4-kind') as HTMLSelectElement; kind.value = 'webhook'; kind.dispatchEvent(new m.dom.window.Event('change'));
  const template = m.$('#a4-template') as HTMLSelectElement; template.value = 'issue'; template.dispatchEvent(new m.dom.window.Event('change')); m.$('#a4-webhook-preview').click(); await flush();
  expect(previewBody.payload).toEqual({ issue: { number: 42, title: 'Login' } }); expect(m.$('#a4-webhook-result').textContent).toBe('Handle Login'); expect(m.$('#a4-agent')).toBeTruthy(); expect(m.doc.querySelectorAll('form')).toHaveLength(1);
});

const gone = () => new Response(JSON.stringify({ error: 'no such item' }), { status: 404 });
const automationReply = (url: string, triggers = [trigger]) => url.endsWith('/automation') ? { owner: true, canEditTriggers: true, triggers, webhooks: [{ id: 'hook', url: 'https://example.com', events: [] }], deliveries: [] } : url.endsWith('/templates') ? { templates: [] } : url.endsWith('/fire') ? { run: { ok: true } } : { triggers, runs: [] };
for (const caller of ['trigger row', 'trigger form', 'outgoing webhook']) {
  it(`${caller} treats DELETE 404 as already gone and reloads`, async () => {
    let deleted = false;
    const m = setup((url, init) => {
      if (init.method === 'DELETE') { deleted = true; return gone(); }
      const data = automationReply(url, deleted ? [] : [trigger]); if (deleted && 'webhooks' in data) data.webhooks = []; return data;
    });
    m.app.openTriggers('p'); await flush();
    if (caller === 'trigger form') { m.$('[data-edit-trigger]').click(); m.$('#a4-delete').click(); }
    else m.$(caller === 'trigger row' ? '[data-rm]' : '[data-hook-remove]').click();
    await flush(); await m.tick(6000);
    expect(m.requests.filter(r => r.init.method === 'DELETE')).toHaveLength(1);
    expect(m.requests.filter(r => r.url.endsWith('/triggers') && !r.init.method).length).toBeGreaterThan(1);
    expect(m.$('#toast').textContent).not.toMatch(/no such|Couldn't/); expect(m.errors).toEqual([]);
    if (caller === 'outgoing webhook') expect(m.$('[data-hook-remove]')).toBeNull(); else expect(m.$('[data-t]')).toBeNull();
  });
}
it('pack DELETE 404 reloads packs and memories without an error', async () => {
  let deleted = false;
  const m = setup((url, init) => { if (init.method === 'DELETE') { deleted = true; return gone(); } return url.endsWith('/brain/packs') ? { packs: deleted ? [] : [{ name: 'Conventions', installed: 2 }] } : brainReply(url); });
  m.$('#root').innerHTML = '<div id="pane-brain"></div>'; m.app.createBrain({ pid: 'p', brainView: 'mine', brainKind: '', BRAIN_KINDS: [] }).refreshBrain(); await flush();
  m.$('[data-pack-rm]').click(); await flush();
  expect(m.$('[data-pack-rm]')).toBeNull(); expect(m.requests.filter(r => r.url.includes('/brain?'))).toHaveLength(2); expect(m.$('#toast').textContent).not.toContain('no such');
});
const boardCard = { id: 'task-one', column: 'todo', title: 'Local card', state: 'open', own: true };
function boardSetup(handler?: (url: string, init: RequestInit) => unknown) {
  const data = { available: true, cards: [boardCard] };
  const m = setup(handler || (() => data)); m.$('#root').innerHTML = '<div id="pane-board"></div>';
  const board = m.app.createBoard({ pid: 'p', BCOLS: [['todo', 'To do', 'blue']], BSTATES: {}, board: { source: 'github', pins: {}, data } }); board.drawBoardPane(); return { m, board };
}
it('board DELETE 404 reloads and pending cards stay absent across a live redraw', async () => {
  let deleted = false;
  const { m, board } = boardSetup((_url, init) => { if (init.method === 'DELETE') { deleted = true; return gone(); } return { available: true, cards: deleted ? [] : [boardCard] }; });
  m.$('[data-deltask]').click(); await flush(); board.loadBoard(); await flush(); expect(m.$('[data-deltask]')).toBeNull();
  m.app.toast('Another update'); expect(m.$('#toast button').textContent).toBe('Undo'); await m.tick(6000);
  expect(m.requests.filter(r => r.init.method === 'DELETE')).toHaveLength(1); expect(m.$('[data-deltask]')).toBeNull(); expect(m.$('#toast').textContent).not.toContain('no such');
});
it('annotation DELETE 404 reloads without restoring the stale row', async () => {
  let deleted = false;
  const m = setup((_url, init) => { if (init.method === 'DELETE') { deleted = true; return gone(); } return { annotations: deleted ? [] : [{ id: 'a', shareId: 'share', name: 'Reviewer', text: 'Check this' }] }; });
  m.$('#root').innerHTML = '<div id="feed"></div>'; m.app.registerTeamsR4(); await flush(); m.$('[data-remove]').click(); await m.tick(6000);
  expect(m.$('[data-annotation]')).toBeNull(); expect(m.requests.filter(r => r.init.method === 'DELETE')).toHaveLength(1); expect(m.requests.filter(r => !r.init.method).length).toBeGreaterThan(1); expect(m.$('#toast').textContent).not.toContain('no such');
});
it('trigger Undo survives Run now and its replacement toast', async () => {
  const m = setup(url => automationReply(url, [trigger, { ...trigger, id: 'two' }])); m.app.openTriggers('p'); await flush();
  m.$('[data-t="t"] [data-rm]').click(); await flush(); m.$('[data-t="two"] [data-fire]').click(); await flush();
  expect(m.$('[data-t="t"]')).toBeNull(); m.$('#toast button').click(); await m.tick(7000);
  expect(m.$('[data-t="t"]')).toBeTruthy(); expect(m.requests.filter(r => r.init.method === 'DELETE')).toHaveLength(0);
});
it('pagehide flushes a pending trigger once with keepalive; a failed commit restores it', async () => {
  const m = setup((url, init) => init.method === 'DELETE' ? new Response('{"error":"internal details"}', { status: 500 }) : automationReply(url));
  m.app.openTriggers('p'); await flush(); m.$('[data-rm]').click(); await flush();
  m.dom.window.dispatchEvent(new m.dom.window.Event('pagehide')); await flush(); await m.tick(7000);
  const requests = m.requests.filter(r => r.init.method === 'DELETE'); expect(requests).toHaveLength(1); expect(requests[0]!.init.keepalive).toBe(true);
  expect(m.$('[data-t]')).toBeTruthy(); expect(m.$('#toast').textContent).toBe("Couldn't remove the item. Try again.");
});
it('exposes the HTTP status on API errors', async () => {
  const m = setup(gone); await expect(m.app.api('/missing')).rejects.toMatchObject({ status: 404, message: 'no such item' });
});
it('puts Approve plan in the primary actions while Edit plan stays under More', async () => {
  const r = { ...run('r', 'waiting_human'), planOnly: true, question: 'Approve the plan' }, m = setup(() => ({ runs: [r] }));
  m.app.state.tab = 'orchestra'; m.$('#root').innerHTML = '<div id="pane-orchestra"></div>'; m.app.createOrchestra(orchestraView([r])).drawOrch(); await flush();
  const approve = m.$('[data-r4="approve"]'); expect(approve.closest('details')).toBeNull(); expect(approve.classList.contains('primary')).toBe(true); expect(approve.closest('.oacts')).toBeTruthy(); expect(m.$('[data-r4plan]').closest('[data-more]')).toBeTruthy();
});
it('migrates the old phone text scale once without overwriting Preferences', () => {
  for (const [saved, expected] of [[null, 'xl'], ['s', 's']]) {
    const m = setup(); m.dom.window.localStorage.setItem('loom.phone-r4', JSON.stringify({ textScale: 1.15, highContrast: true }));
    if (saved) m.dom.window.localStorage.setItem('loomPref:textsize', saved);
    m.app.registerPhoneWeb(); expect(m.dom.window.localStorage.getItem('loomPref:textsize')).toBe(expected);
    expect(JSON.parse(m.dom.window.localStorage.getItem('loom.phone-r4')!).textScale).toBeUndefined(); expect(m.doc.documentElement.style.getPropertyValue('--phone-text-scale')).toBe('');
    m.dom.window.localStorage.setItem('loomPref:textsize', 'm'); m.app.registerPhoneWeb(); expect(m.dom.window.localStorage.getItem('loomPref:textsize')).toBe('m');
  }
});
it('refreshes the inbox and duplicates while keeping Ask public and memory metadata visible', async () => {
  let round = 1;
  const m = setup(url => url.endsWith('/brain/inbox') ? { proposals: [{ id: 'in', input: { text: 'Proposal ' + round } }] } : url.endsWith('/brain/duplicates') ? { duplicates: [{ a: { text: 'Duplicate ' + round }, b: { text: 'Other' }, similarity: 0.9 }] } : url.includes('/brain?') ? { memories: [{ ...memory, tags: ['tag'], pack: 'Pack', paths: ['src/**'], stale: true }], stats: {} } : brainReply(url));
  m.$('#root').innerHTML = '<div id="pane-brain"></div>'; const brain = m.app.createBrain({ pid: 'p', brainView: 'mine', brainKind: '', BRAIN_KINDS: [] }); brain.refreshBrain(); await flush();
  expect(m.$('[data-ask]').closest('.devonly')).toBeNull(); expect(m.$('.memory-metadata').closest('details')).toBeNull(); expect(m.$('.memory-metadata').textContent).toContain('Unused for 30 days');
  expect(m.$('.bmrow .memory-actions summary').textContent).toBe('⋯'); expect(m.$('[data-memory-io-menu]').classList.contains('menupop')).toBe(true);
  expect(m.$('[data-brain-inbox]').compareDocumentPosition(m.$('.bmems')) & m.dom.window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  round = 2; brain.refreshBrain(); await flush(); expect(m.$('[data-inbox]').textContent).toContain('Proposal 2'); expect(m.$('[data-duplicates]').textContent).toContain('Duplicate 2');
});
it('keeps alert expression focus and selection through the async live refresh', async () => {
  const m = setup(url => url.endsWith('/alerts') ? { rules: [] } : url.includes('/events?') ? { events: [] } : {});
  m.app.state.obView = 'alerts'; m.$('#root').innerHTML = '<div id="pane-observatory"></div>';
  const ob = m.app.createObservatory({ pid: 'p', obNodePos: {}, obCollapsed: {} }); ob.drawObservatory(); await flush();
  const input = m.$('[data-add-alert] input') as HTMLInputElement; input.value = 'queue_depth > 5'; input.focus(); input.setSelectionRange(4, 9);
  ob.drawObservatory(); await flush(); expect(m.doc.activeElement).toBe(input); expect(input.selectionStart).toBe(4); expect(input.selectionEnd).toBe(9);
});
it('hides irrelevant trigger fields for every kind and validates an empty file condition', async () => {
  const m = setup(url => automationReply(url, []));
  const style = m.doc.createElement('style'); style.textContent = '.field{display:flex}' + fs.readFileSync('src/web/styles/tools.css', 'utf8'); m.doc.head.appendChild(style);
  m.app.openTriggers('p'); await flush(); expect((m.$('#a4-form') as HTMLDetailsElement).open).toBe(true); expect(m.$('.tradd').firstElementChild).toBe(m.$('#a4-form'));
  const kinds: Record<string, string[]> = { schedule: ['when'], file: ['when'], event: ['event'], branch: ['when'], url: ['when', 'every', 'select'], webhook: [] };
  const inputs = ['when', 'event', 'every', 'select', 'condition-value'];
  for (const [kind, expected] of Object.entries(kinds)) {
    (m.$('#a4-kind') as HTMLSelectElement).value = kind; m.$('#a4-kind').dispatchEvent(new m.dom.window.Event('change'));
    expect(inputs.filter(id => m.dom.window.getComputedStyle(m.$('#a4-' + id).parentElement!).display !== 'none')).toEqual(expected);
  }
  (m.$('#a4-condition') as HTMLSelectElement).value = 'file'; m.$('#a4-condition').dispatchEvent(new m.dom.window.Event('change')); m.$('#a4-save').click(); await flush();
  expect(m.$('#a4-result').textContent).toContain('Enter a file pattern'); expect(m.requests.filter(r => r.init.method === 'POST')).toHaveLength(0);
});
it('shows cron schedules with their next run instead of an empty custom label', async () => {
  const m = setup(url => automationReply(url, [{ ...trigger, cron: '0 9 * * 1-5', nextAt: Date.now() + 60000 } as any])); m.app.openTriggers('p'); await flush();
  expect(m.$('.trwhen').textContent).toContain('Scheduled for'); expect(m.$('.trwhen').textContent).not.toContain('Custom schedule');
});
it('uses row checkbox labels, styled popovers and no native memory marker', async () => {
  const m = setup(brainReply), style = m.doc.createElement('style'); style.textContent = fs.readFileSync('src/web/styles/tools.css', 'utf8') + fs.readFileSync('src/web/styles/orchestra.css', 'utf8'); m.doc.head.appendChild(style);
  m.$('#root').innerHTML = '<div id="pane-brain"></div><div class="r4-orch"><label><input type="checkbox">Only failed tasks</label></div>';
  m.app.createBrain({ pid: 'p', brainView: 'mine', brainKind: '', BRAIN_KINDS: [] }).refreshBrain(); await flush();
  const computed = (selector: string) => m.dom.window.getComputedStyle(m.$(selector));
  expect(computed('.memory-actions>summary').listStyleType).toBe('none'); expect(style.textContent).toContain('::-webkit-details-marker{display:none}');
  expect(computed('.r4-orch label').flexDirection).toBe('row'); expect(computed('[data-ask] label:has(input[type=checkbox])').flexDirection).toBe('row');
  (m.$('.memory-filters') as HTMLDetailsElement).open = true; (m.$('.bio') as HTMLDetailsElement).open = true;
  expect(computed('.memory-filters>div').position).toBe('absolute'); expect(computed('.bio>div').position).toBe('absolute');
});
it('formats Spend as money and tolerates a signed-in team response without teams', async () => {
  const m = setup(url => url.includes('/insights/r4') ? { ...insights, compare: { ...insights.compare, current: { ...insights.compare.current, spend: 0 }, previous: { ...insights.compare.previous, spend: 0 }, changes: { ...insights.compare.changes, spend: { direction: 'same', delta: 0 } } } } : url.endsWith('/crews') ? { crews: [{ id: 'c', name: 'Crew', teammates: [], state: {} }], roster: [], templates: [] } : url === '/api/team' ? { signedIn: true, github: 'alice' } : { events: [], jobs: [] });
  m.app.mountR4Insights(m.$('#root'), { id: 'p' }); await flush();
  const spend = [...m.doc.querySelectorAll('.obcl')].find(el => el.textContent === 'Spend')?.parentElement;
  expect(spend?.textContent).toContain('$0');
  m.$('#root').innerHTML = '<div id="pane-crew"></div>'; m.app.state.tab = 'crew'; await m.app.createCrew({ pid: 'p', desktop: true, chatId: 'main' }).loadCrews(); await flush(); expect(m.$('#crew-team-panel')).toBeTruthy(); expect(m.errors).toEqual([]);
});
it('keeps Undo visible after following a different toast action', async () => {
  const m = setup(url => automationReply(url)); m.app.openTriggers('p'); await flush(); m.$('[data-rm]').click(); await flush();
  let opened = false; m.app.toast('Another action', { label: 'Open', run() { opened = true; } });
  [...m.doc.querySelectorAll<HTMLButtonElement>('#toast button')].find(b => b.textContent === 'Open')!.click();
  expect(opened).toBe(true); expect(m.$('#toast').classList.contains('show')).toBe(true);
  [...m.doc.querySelectorAll<HTMLButtonElement>('#toast button')].find(b => b.textContent === 'Undo')!.click(); await m.tick(7000);
  expect(m.$('[data-t]')).toBeTruthy(); expect(m.requests.filter(r => r.init.method === 'DELETE')).toHaveLength(0);
});
