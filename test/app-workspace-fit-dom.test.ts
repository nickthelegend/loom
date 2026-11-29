import { afterEach, expect, it, vi } from 'vitest';
import { mount, flush, project } from './workspace-fit-harness.js';
const mounted: ReturnType<typeof mount>[] = [];
function setup(options: Parameters<typeof mount>[0] = {}){ const m = mount(options); mounted.push(m); return m; }
afterEach(() => { mounted.splice(0).forEach(m => m.close()); vi.useRealTimers(); });
it('renders one Share menu, icon navigation and no redundant Projects section', async () => {
  const m = setup(); m.api.renderShell(); m.api.registerTeamsR4(); m.api.registerPhoneWeb(); await flush();
  expect(m.w.document.querySelectorAll('#sharemenu')).toHaveLength(1);
  expect(m.$('.r4-chat-actions')).toBeNull();
  expect([...m.w.document.querySelectorAll('.topnav .navitem')].every(row => row.querySelector('svg'))).toBe(true);
  expect(m.$('.stitle.r4-section')).toBeNull();
  expect(m.$('#r4-popout').textContent).toBe('');
  m.click('#sharemenu'); expect(m.$('#loommenu').textContent).toContain('Share changes');
});
it('saves Notes on Escape and retains failed writes locally', async () => {
  let text = '', revision = 1, fail = false;
  const m = setup({ respond(url, init){ if (!url.endsWith('/notes')) return; if (init.method === 'PUT') { if (fail) return new Error('Could not save'); text = JSON.parse(String(init.body)).text; revision++; } return { text, revision }; } });
  m.api.openNotes(); await flush(); m.input('textarea[aria-label="Project notes"]', 'Saved on close');
  m.w.document.dispatchEvent(new m.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await flush();
  m.api.openNotes(); await flush(); expect((m.$('textarea') as HTMLTextAreaElement).value).toBe('Saved on close');
  fail = true; m.input('textarea', 'Keep my local draft'); m.click('[data-close]'); await flush(); m.api.openNotes(); await flush();
  expect((m.$('textarea') as HTMLTextAreaElement).value).toBe('Keep my local draft'); expect(m.$('[data-notes-status]').textContent).toBe('Unsaved');
});
it('does not act on a different inbox item after a poll removes the selection', async () => {
  vi.useFakeTimers();
  let items = [{ id: 'one', kind: 'paused', action: 'approve', runId: 'one', project: 'p', projectName: 'P', chat: 'main', title: 'One' }, { id: 'two', kind: 'paused', action: 'approve', runId: 'two', project: 'p', projectName: 'P', chat: 'main', title: 'Two' }];
  const m = setup({ fakeTimers: true, respond(url){ if (url === '/api/inbox') return { items, count: items.length }; } });
  m.api.openInbox(); await flush(); expect(m.$('[data-item="0"]').classList.contains('selected')).toBe(true);
  items = [items[1]]; await vi.advanceTimersByTimeAsync(10000); await flush();
  m.w.document.dispatchEvent(new m.w.KeyboardEvent('keydown', { key: 'a', bubbles: true })); await flush();
  expect(m.requests.filter(r => r.method === 'POST')).toHaveLength(0);
});
it('confirms a run stop and offers Undo after layout deletion', async () => {
  let layouts = [{ name: 'Daily', workspace: { layout: { id: 'one' }, panes: { one: { hash: '#p/p' } }, focus: 'one' } }];
  const m = setup({ respond(url, init){
    if (url === '/api/workspace') { if (init.method === 'PUT') { const body = JSON.parse(String(init.body)); layouts = body.remove ? [] : [body.save]; } return { revision: '1', layouts }; }
    if (url === '/api/mission') return { chats: [{ project: 'p', chat: 'main', projectName: 'P', title: 'Main', stopScope: 'run', since: Date.now() }] };
  } });
  m.api.openMission(); await flush(); (m.w.confirm as ReturnType<typeof vi.fn>).mockReturnValue(false); m.click('[data-stop]'); await flush();
  expect(m.w.confirm).toHaveBeenCalled(); expect(m.requests.filter(r => r.method === 'POST')).toHaveLength(0);
  m.api.openLayouts(); await flush(); m.click('[data-remove]'); await flush(); expect(layouts).toHaveLength(0);
  expect(m.$('#toast button').textContent).toBe('Undo'); m.click('#toast button'); await flush(); expect(layouts[0].name).toBe('Daily');
});
it('Agents and sessions closes on Escape and shows an active tab and fetch errors', async () => {
  const m = setup(); await m.api.openSessions('p'); expect(m.$('[data-tab="chats"]').getAttribute('aria-selected')).toBe('true');
  expect(m.$('[data-error]').textContent).toContain('Could not load');
  m.w.document.dispatchEvent(new m.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); expect(m.$('[aria-label="Agents and sessions"]')).toBeNull();
});
it('preserves one standup across three Team frames, loads on open and renders Markdown', async () => {
  const m = setup({ respond(url){ if (url.endsWith('/standup')) return { markdown: '### You\nFinished a task' }; if (url === '/api/bridges') return { slack: null, discord: null }; } });
  m.$('#root').innerHTML = '<div id="fteam"></div>';
  m.api.state.team = { configured: false, signedIn: false };
  const fleet = m.api.createFleet({ pid: 'p' }); fleet.drawTeamBlock(true);
  const first = m.$('[data-standup]') as HTMLDetailsElement; expect(first.open).toBe(false);
  expect(m.requests.filter(r => r.url.endsWith('/standup'))).toHaveLength(0);
  first.open = true; first.dispatchEvent(new m.w.Event('toggle')); await flush();
  for (let i = 0; i < 3; i++) { m.api.state.team = { configured: false, signedIn: false }; fleet.drawTeamBlock(true); }
  expect(m.$('[data-standup]')).toBe(first); expect(m.requests.filter(r => r.url.endsWith('/standup'))).toHaveLength(1);
  expect(m.$('[data-report]').textContent).not.toContain('###'); expect(m.$('[data-post]').hidden).toBe(true);
});
it('quick replies append and hide while text or a question is present', async () => {
  const m = setup(); m.$('#root').innerHTML = '<div id="feed"></div><div class="composer"><form id="cform"><textarea id="box"></textarea></form></div>';
  const submit = vi.fn((e: Event) => e.preventDefault()); m.$('#cform').addEventListener('submit', submit);
  m.api.registerPhoneWeb(); await flush(); const chip = m.$('[data-quick-replies] button');
  m.input('#box', 'abc'); expect(m.$('[data-quick-replies]').hidden).toBe(true); chip.click();
  expect((m.$('#box') as HTMLTextAreaElement).value).toBe('abc Continue'); expect(submit).not.toHaveBeenCalled(); expect(m.$('#cform').contains(m.$('[data-quick-replies]'))).toBe(true);
  m.input('#box', ''); const question = m.w.document.createElement('div'); question.className = 'nicard'; m.$('#feed').appendChild(question); await flush(); expect(m.$('[data-quick-replies]').hidden).toBe(true);
  question.classList.add('done'); await flush(); expect(m.$('[data-quick-replies]').hidden).toBe(false);
});
it('keeps cost tools out of Simple mode and uses normal currency precision', async () => {
  const m = setup({ simple: true }); m.api.renderShell(); await flush();
  expect(m.$('#chat-totals').classList.contains('devonly')).toBe(true);
  expect(m.w.getComputedStyle(m.$('.chat-cost-menu')).display).toBe('none');
  expect(m.api.monthHtml({ spentUsd: 12.34, capUsd: 50, projectedUsd: null })).toContain('$12.34 / $50.00');
  expect(m.api.monthHtml({ spentUsd: 12.34, capUsd: 50 })).not.toMatch(/\$\d+\.\d{4}\b/);
});
it('phone panel omits Now and duplicate text size, and explains missing GitHub CLI', async () => {
  const m = setup({ respond(url){ if (url.includes('/phone/brief')) return { finishedTurns: 0, spend: 0, prs: [], prError: 'spawn gh ENOENT' }; if (url === '/api/push/quiet') return { quiet: { enabled: false, timeZone: 'UTC', snoozeUntil: 0, start: '22:00', end: '07:00' } }; } });
  await m.api.renderPhonePanel(m.$('#root')); expect(m.$('[data-now]')).toBeNull(); expect(m.$('[data-scale]')).toBeNull();
  expect(m.$('[data-brief]').textContent).toContain('GitHub CLI not installed'); expect(m.$('[data-brief]').textContent).not.toContain('ENOENT');
});
it('Paper uses a light base and disables Theme and Accent until reset', () => {
  const m = setup(); m.$('#root').innerHTML = '<div class="prow"><div data-seg="theme"><button>Dark</button></div></div><div class="prow"><button data-accent="rose">Rose</button></div>';
  m.api.mountAppearance(m.$('#root')); const paper = [...m.w.document.querySelectorAll<HTMLButtonElement>('.r4-theme-swatch')].find(b => b.textContent === 'Paper')!; paper.click(); m.click('[data-apply]');
  expect(m.w.document.documentElement.classList.contains('dark')).toBe(false); expect((m.$('[data-seg=theme] button') as HTMLButtonElement).disabled).toBe(true);
  expect(m.$('[aria-label="Theme JSON"]').closest('details')!.open).toBe(false); m.click('[data-reset]'); expect((m.$('[data-accent]') as HTMLButtonElement).disabled).toBe(false);
});
it('Quick send opens immediately, focuses the message, validates, and supports Ctrl+Enter', async () => {
  const m = setup({ search: '?quick=1', respond(url, init){ if (url.endsWith('/messages') && init.method === 'POST') return { ok: true }; } });
  m.api.installWorkspaceR4(); expect(m.$('[aria-label="Quick send"]')).not.toBeNull(); expect(m.w.document.activeElement).toBe(m.$('textarea')); await flush();
  m.click('[data-send]'); expect(m.$('[role=status]').textContent).toBe('Type a message'); m.input('textarea', 'Hello');
  m.$('textarea').dispatchEvent(new m.w.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })); await flush(); expect(m.requests.some(r => r.method === 'POST' && JSON.parse(r.body!).text === 'Hello')).toBe(true);
});
it('Ctrl+Tab does not navigate underneath an open dialog', () => {
  const m = setup(); m.api.installRecentSwitcher(); m.api.dialog('Existing dialog');
  m.w.document.dispatchEvent(new m.w.KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true })); expect(m.$('.r4-switcher')).toBeNull();
});

it('debounces Notes writes and loads the latest revision when reopened during a save', async () => {
  vi.useFakeTimers(); let text = '', revision = 1;
  const m = setup({ fakeTimers: true, respond(url, init){ if (!url.endsWith('/notes')) return; if (init.method === 'PUT') { text = JSON.parse(String(init.body)).text; revision++; } return { text, revision }; } });
  m.api.openNotes(); await flush(); m.input('textarea', 'First'); m.input('textarea', 'Second');
  expect(m.requests.filter(r => r.method === 'PUT')).toHaveLength(0); await vi.advanceTimersByTimeAsync(600); await flush();
  expect(m.requests.filter(r => r.method === 'PUT')).toHaveLength(1); expect(m.$('[data-notes-status]').textContent).toBe('Saved');
  m.input('textarea', 'Third'); m.click('[data-close]'); m.api.openNotes(); await flush();
  expect((m.$('textarea') as HTMLTextAreaElement).value).toBe('Third');
});
it('asks before replacing a multi-pane layout and keeps it when cancelled', async () => {
  const m = setup({ search: '?pane=left' });
  const current = { layout: { direction: 'row', children: [{ id: 'left' }, { id: 'right' }] }, panes: { left: { hash: '#p/p' }, right: { hash: '#p/p/c/other' } }, focus: 'left' };
  m.w.sessionStorage.setItem('loomSplit:v1', JSON.stringify(current)); m.w.localStorage.setItem('loomSplit:v1', JSON.stringify(current));
  (m.w.confirm as ReturnType<typeof vi.fn>).mockReturnValue(false);
  await m.api.reopenLayout({ name: 'Other', workspace: { layout: { id: 'one' }, panes: { one: { hash: '#home' } }, focus: 'one' } });
  expect(m.w.confirm).toHaveBeenCalledOnce(); expect(JSON.parse(m.w.sessionStorage.getItem('loomSplit:v1')!)).toEqual(current);
});
it('Mission control in the sidebar opens its Home tab', async () => {
  const m = setup(); m.api.renderShell(); await flush(); m.click('#r4-mission'); await flush();
  expect(m.w.location.hash).toBe('#home'); expect(m.$('[data-mission]').getAttribute('aria-selected')).toBe('true'); expect(m.$('#r4-panel')).toBeNull();
});
it('Standup shows only configured destinations and disables posting while a request is pending', async () => {
  let finish!: (value: unknown) => void;
  const pending = new Promise(resolve => { finish = resolve; });
  const m = setup({ respond(url){
    if (url === '/api/bridges') return { slack: { enabled: true, botToken: 'masked', channels: ['channel'], project: 'p' }, discord: null };
    if (url.endsWith('/standup')) return pending;
  } });
  m.api.mountStandup(m.$('#root'), 'p'); const card = m.$('[data-standup]') as HTMLDetailsElement; card.open = true; card.dispatchEvent(new m.w.Event('toggle')); await flush();
  expect(m.$('[data-post=slack]').hidden).toBe(false); expect(m.$('[data-post=discord]').hidden).toBe(true);
  expect((m.$('[data-post=slack]') as HTMLButtonElement).disabled).toBe(true); m.click('[data-refresh]');
  expect(m.requests.filter(r => r.url.endsWith('/standup'))).toHaveLength(1);
  finish({ markdown: 'Ready' }); await flush(); expect((m.$('[data-post=slack]') as HTMLButtonElement).disabled).toBe(false);
});

it.each([1280, 1100])('fits only the necessary tab labels at %i px in both modes and themes', async viewport => {
  for (const simple of [false, true]) for (const dark of [false, true]) {
    const m = setup({ simple }); m.api.renderShell(); await flush();
    m.w.document.documentElement.classList.toggle('dark', dark);
    Object.defineProperty(m.w, 'innerWidth', { configurable: true, value: viewport });
    const box = m.$('#tabsbox'); let available = viewport - 620;
    const widths: Record<string, number> = { thread: 77, team: 79, orchestra: 113, crew: 76, fleet: 84, board: 80, brain: 99, observatory: 107 };
    Object.defineProperty(box, 'clientWidth', { get: () => available });
    Object.defineProperty(box, 'scrollWidth', { get: () => Math.max(available, [...box.querySelectorAll<HTMLElement>('.tab')].reduce((sum, tab) => sum + (tab.hidden ? 0 : tab.classList.contains('icon-only') || tab.hasAttribute('data-more-tabs') ? 42 : widths[tab.dataset.tab!]), 0)) });
    const fit = () => m.w.dispatchEvent(new m.w.Event('resize'));
    fit(); expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
    expect(box.querySelectorAll('.tab[hidden]')).toHaveLength(0);
    const collapsed = [...box.querySelectorAll<HTMLElement>('.icon-only')];
    expect(collapsed.length).toBe(simple ? 0 : viewport === 1280 ? 1 : 5);
    for (const tab of collapsed) {
      tab.classList.remove('icon-only'); expect(box.scrollWidth).toBeGreaterThan(box.clientWidth); tab.classList.add('icon-only');
    }
    m.api.state.showTab(simple ? 'brain' : 'observatory');
    expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth); expect(box.querySelector('.active')!.classList.contains('icon-only')).toBe(false);
    available = 1000; fit(); expect(box.querySelectorAll('.icon-only')).toHaveLength(0);
    available = 200; fit(); fit(); expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
    expect(box.querySelector('[data-more-tabs]')).not.toBeNull();
    const hidden = box.querySelector<HTMLElement>('.tab[hidden]')!;
    m.click('[data-more-tabs]'); expect(m.$('#loommenu').textContent).toContain(hidden.querySelector('.tl')!.textContent);
  }
});

it.each(['keep', 'saved'])('offers a choice for a stale local notes draft: %s', async choice => {
  vi.useFakeTimers(); let text = 'Newer saved notes', revision = 3;
  const m = setup({ fakeTimers: true, respond(url, init){
    if (!url.endsWith('/notes')) return;
    if (init.method === 'PUT') { const body = JSON.parse(String(init.body)); expect(body.revision).toBe(revision); text = body.text; revision++; }
    return { text, revision };
  } });
  m.w.localStorage.setItem('loomNotesDraft:p', JSON.stringify({ text: 'My old draft', revision: 1 }));
  m.api.openNotes(); await flush();
  expect(m.$('[role=status]').textContent).toContain('changed elsewhere');
  expect((m.$('textarea') as HTMLTextAreaElement).value).toBe('My old draft');
  expect(m.$('.modalhead').lastElementChild).toBe(m.$('[data-close]'));
  m.input('textarea', 'My edited draft'); await vi.advanceTimersByTimeAsync(600);
  expect(m.requests.filter(r => r.method === 'PUT')).toHaveLength(0);
  m.click(choice === 'keep' ? '[data-keep-mine]' : '[data-use-saved]'); await flush();
  expect((m.$('textarea') as HTMLTextAreaElement).value).toBe(choice === 'keep' ? 'My edited draft' : 'Newer saved notes');
  expect(text).toBe(choice === 'keep' ? 'My edited draft' : 'Newer saved notes');
  expect(m.w.localStorage.getItem('loomNotesDraft:p')).toBeNull(); expect(m.$('[data-notes-status]').textContent).toBe('Saved');
});

it('keeps Save disabled until a notes write settles and exposes a live conflict', async () => {
  let finish!: (value: unknown) => void, revision = 1, text = 'Saved';
  const m = setup({ respond(url, init){
    if (!url.endsWith('/notes')) return;
    if (init.method === 'PUT') {
      const body = JSON.parse(String(init.body));
      if (body.revision !== revision) return new Error('Notes changed in another window. Reload before saving.');
      return new Promise(resolve => { finish = () => { text = body.text; resolve({ text, revision: ++revision }); }; });
    }
    return { text, revision };
  } });
  m.api.openNotes(); await flush(); m.input('textarea', 'First write'); m.click('[data-save]'); await flush();
  expect((m.$('[data-save]') as HTMLButtonElement).disabled).toBe(true);
  finish(null); await flush(); expect((m.$('[data-save]') as HTMLButtonElement).disabled).toBe(false);
  revision++; text = 'Elsewhere'; m.input('textarea', 'My unsaved edit'); m.click('[data-save]'); await flush();
  expect(m.$('[role=status]').textContent).toContain('changed elsewhere'); expect(m.$('[data-notes-conflict]').hidden).toBe(false);
  expect((m.$('textarea') as HTMLTextAreaElement).value).toBe('My unsaved edit');
});

it('mounts the cost menu beside the composer and matches Share to Invite', async () => {
  const m = setup(); m.api.renderShell(); await flush();
  expect(m.$('#composerwrap').contains(m.$('.chat-cost-menu'))).toBe(true);
  expect(m.$('#pane-thread').contains(m.$('.chat-cost-menu'))).toBe(false);
  expect(m.$('#sharemenu').className).toBe(m.$('#invitebtn').className);
  expect(m.$('#r4-inbox svg').outerHTML).not.toBe(m.$('#r4-notes svg').outerHTML);
});

it.each(['no git remotes found', 'none of the git remotes configured for this repository point to a known GitHub host'])('omits a non-GitHub brief error: %s', async prError => {
  const m = setup({ respond(url){ if (url.includes('/phone/brief')) return { finishedTurns: 0, spend: 0, prs: [], prError }; } });
  await m.api.renderPhonePanel(m.$('#root'));
  expect(m.$('.phone-tools h2')).toBeNull(); expect(m.$('[data-brief]').textContent).not.toContain('Could not check');
});

it('limits shared field styling to workspace surfaces and uses transparent light trophy art', () => {
  const m = setup();
  m.$('#root').innerHTML = '<input id="plain"><div class="r4-panel"><select id="workspace-field"><option>Test</option></select></div><span class="lart lart-trophy"></span>';
  expect(m.w.getComputedStyle(m.$('#plain')).padding).not.toBe('8px');
  expect(m.w.getComputedStyle(m.$('#workspace-field')).padding).toBe('8px');
  expect(m.w.getComputedStyle(m.$('.lart-trophy')).filter).not.toContain('invert');
  expect(m.w.getComputedStyle(m.$('.lart-trophy')).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(m.w.getComputedStyle(m.$('.lart-trophy')).backgroundImage).toContain('data:image/svg+xml');
  m.w.document.documentElement.classList.add('dark');
  expect(m.w.getComputedStyle(m.$('.lart-trophy')).backgroundImage).not.toContain('data:image/svg+xml');
});
it('opens Organise from the plus menu even while the initial settings request is pending', async () => {
  let finish!: (value: unknown) => void;
  const pending = new Promise(resolve => { finish = resolve; });
  const m = setup({ respond(url){ if (url === '/api/workspace') return pending; } });
  m.api.renderShell(); m.click('#addproj');
  const organise = Array.from(m.w.document.querySelectorAll<HTMLElement>('#loommenu button')).find(b => b.textContent?.includes('Organise projects'))!;
  organise.click();
  finish({ revision: '1', layouts: [], sidebar: { sections: [], projects: [] } }); await flush();
  expect(m.$('[aria-label="Organise projects"] [data-add]')).not.toBeNull(); expect(m.errors).toEqual([]);
});
it('still reports pull-request failures when GitHub authentication is missing', async () => {
  const m = setup({ respond(url){ if (url.includes('/phone/brief')) return { finishedTurns: 0, spend: 0, prs: [], prError: 'not logged into any GitHub hosts' }; } });
  await m.api.renderPhonePanel(m.$('#root'));
  expect(m.$('[data-brief]').textContent).toContain('Could not check pull requests');
});
it('tears down the current reply observer even when preferences rebuilt the chips', () => {
  const m = setup(); m.$('#root').innerHTML = '<div id="feed"></div><form id="cform"><textarea id="box"></textarea></form>';
  const dispose = m.api.mountPhoneComposer();
  m.$('[data-quick-replies]').remove(); m.api.mountPhoneComposer(); dispose();
  m.input('#box', 'After teardown'); expect(m.$('[data-quick-replies]').hidden).toBe(false);
});
