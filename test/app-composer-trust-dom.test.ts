import { afterEach, expect, it, vi } from 'vitest';
import { composerView, mount, response, type Mounted } from './web-trust-mount.js';
import { waitUntil } from './helpers.js';
const live: Mounted[] = [];
afterEach(() => live.splice(0).forEach(m => m.close()));
async function setup(handler: Parameters<typeof mount>[0] = () => ({})) { const m = await mount(handler); live.push(m); return m; }
it('IME Enter leaves the composer and slash selection alone', async () => {
  const m = await setup(); const { composer, view } = composerView(m); composer.bindComposer();
  m.value('#box', '你好');
  m.key(m.$('#box'), 'Enter', { isComposing: true }); m.key(m.$('#box'), 'Enter', { keyCode: 229 });
  expect(m.$<HTMLTextAreaElement>('#box').value).toBe('你好');
  expect(m.calls.filter(c => c.path.endsWith('/messages'))).toHaveLength(0);
  const run = vi.fn(); view.menuState = { kind: 'cmd', items: [{ run }], sel: 0 };
  m.key(m.$('#box'), 'Enter', { isComposing: true }); expect(run).not.toHaveBeenCalled();
});
it.each(['auto', 'orchestra', 'bridge', 'plain'])('restores a failed %s send', async mode => {
  const m = await setup(() => response({ error: 'Send failed. Try again.' }, 500));
  const saveDraft = vi.fn(); const { composer } = composerView(m, { chatComposer: { saveDraft }, orchRunForChat: () => mode === 'orchestra' ? { id: 'run', status: 'running' } : null });
  m.app.state.auto = mode === 'auto';
  if (mode === 'bridge') m.app.state.project.agents[0].tier = 'bridge';
  m.value('#box', 'Keep these words'); expect(await composer.send()).toBe(false);
  expect(m.$<HTMLTextAreaElement>('#box').value).toBe('Keep these words'); expect(saveDraft).toHaveBeenCalledWith('Keep these words');
});
it('a failed send after a chat switch writes only the originating draft', async () => {
  let fail!: (r: Response) => void;
  const m = await setup(() => new Promise<Response>(resolve => { fail = resolve; }));
  const saveDraft = vi.fn(); const { composer } = composerView(m, { chatComposer: { saveDraft } });
  m.value('#box', 'Old chat text'); const sending = composer.send();
  await waitUntil(() => !!fail);
  m.$('#box').remove(); const newBox = m.w.document.createElement('textarea'); newBox.id = 'box'; newBox.value = 'New chat text'; m.$('#cform').appendChild(newBox);
  m.app.state.chat = 'other'; fail(response({ error: 'Try again' }, 500)); await sending;
  expect(newBox.value).toBe('New chat text'); expect(saveDraft).toHaveBeenCalledWith('Old chat text');
});
it.each(['overflow', 'outcome_unknown'])('%s does not show a working row; dismissed overflow restores the prompt', async status => {
  const m = await setup(path => path.endsWith('/messages') ? { continuityStatus: status, requestId: 'saved' } : { receipts: [] });
  m.app.state.project.continuity = true;
  const liveFor = vi.fn(), saveDraft = vi.fn(); const { composer } = composerView(m, { liveFor, chatComposer: { saveDraft } });
  m.value('#box', 'Protected instructions'); await composer.send(); expect(liveFor).not.toHaveBeenCalled();
  if (status === 'overflow') { m.key(m.w.document, 'Escape'); expect(m.$<HTMLTextAreaElement>('#box').value).toBe('Protected instructions'); }
});
it('history-load failure replaces the spinner with a working Retry action', async () => {
  const m = await setup(() => response({ error: 'History unavailable' }, 500));
  const thread = m.app.createThread({ pid: 'p', chatId: 'main', syncStars() {} });
  await thread.loadHistory(); expect(m.$('#feed .loader')).toBeNull(); expect(m.$('#feed').textContent).toContain('Couldn’t load this chat');
  const count = m.calls.length; m.click('[data-retry-history]'); await waitUntil(() => m.calls.length > count);
});
it('queue frames preserve the edit value, focus and selection', async () => {
  const m = await setup();
  const view = { pid: 'p', chatId: 'main', queue: { items: [], editing: null } };
  const queue = m.app.createQueue(view); const item = { id: 'q', text: 'Original', target: { kind: 'agent', agentId: 'echo' } };
  queue.onQueueFrame({ projectId: 'p', queue: [item] }); m.click('[data-q="edit"]');
  const box = m.$<HTMLTextAreaElement>('[data-qedit]'); box.value = 'Still typing'; box.focus(); box.setSelectionRange(2, 5);
  queue.onQueueFrame({ projectId: 'p', queue: [item], paused: true });
  const next = m.$<HTMLTextAreaElement>('[data-qedit]'); expect(next.value).toBe('Still typing'); expect(next.selectionStart).toBe(2); expect(next.selectionEnd).toBe(5); expect(m.w.document.activeElement).toBe(next);
});
it('approval events keep deny reasons by approval id and IME Enter does not deny', async () => {
  const m = await setup();
  m.app.state.approvals = { pid: 'p', list: [{ id: 'a', agent: 'echo', tool: 'shell' }] };
  m.app.openApprovalsPop(m.$('#opener'));
  const input = m.$<HTMLInputElement>('.apwhy'); input.value = 'Please explain'; input.focus(); input.setSelectionRange(2, 4);
  m.app.state.approvals.list.unshift({ id: 'b', agent: 'echo', tool: 'read' }); m.app.drawApBadge();
  const next = m.$<HTMLInputElement>('[data-approval="a"] .apwhy'); expect(next.value).toBe('Please explain'); expect(next.selectionStart).toBe(2);
  expect(m.$<HTMLInputElement>('[data-approval="b"] .apwhy').value).toBe('');
  m.key(next, 'Enter', { isComposing: true }); expect(m.calls).toHaveLength(0);
});
it('a sent-message tombstone survives failed draft sync and remount; later edits retry', async () => {
  let failed = true, revision = 2, remote = 'Already sent';
  const m = await setup((_path, init) => {
    if (init.method === 'PUT') {
      if (failed) return response({ error: 'Unavailable' }, 500);
      remote = JSON.parse(String(init.body)).draft; return { draft: remote, revision: ++revision };
    }
    return { draft: remote, revision };
  });
  const create = () => m.app.createChatComposer({ pid: 'p', chat: 'main', resize() {} });
  const first = create(); await first.loadDraft(); await first.saveDraft('');
  const second = create(); await second.loadDraft(); expect(m.$<HTMLTextAreaElement>('#box').value).toBe('');
  failed = false; await second.saveDraft('New draft'); expect(remote).toBe('New draft');
});
it.each([
  { local: 'Legacy copy', remote: 'Newer server copy', revision: 4, expected: 'Newer server copy', puts: false },
  { local: 'Legacy copy', remote: '', revision: 0, expected: 'Legacy copy', puts: true },
  { local: 'Same text', remote: 'Same text', revision: 4, expected: 'Same text', puts: true },
])('legacy draft migration: $local / server revision $revision', async ({ local, remote, revision, expected, puts }) => {
  const m = await setup((_path, init) => init.method === 'PUT' ? { revision: revision + 1 } : { draft: remote, revision });
  m.w.localStorage.setItem('loomDraft:p:main', local);
  const draft = m.app.createChatComposer({ pid: 'p', chat: 'main', resize() {} }); await draft.loadDraft();
  expect(m.$<HTMLTextAreaElement>('#box').value).toBe(expected);
  if (puts) await waitUntil(() => m.calls.some(c => c.init.method === 'PUT'));
  else expect(m.calls.some(c => c.init.method === 'PUT')).toBe(false);
  expect(m.w.localStorage.getItem('loomDraft:p:main')).toBe(expected);
});
it('timestamped pending local drafts still beat the last synced server copy', async () => {
  const m = await setup(() => ({ draft: 'Older server draft', revision: 1 }));
  m.w.localStorage.setItem('loomDraft:p:main', 'New local draft');
  m.w.localStorage.setItem('loomDraft:p:main:state', JSON.stringify({ text: 'New local draft', at: Date.now(), revision: 1, pending: true }));
  const draft = m.app.createChatComposer({ pid: 'p', chat: 'main', resize() {} }); await draft.loadDraft();
  expect(m.$<HTMLTextAreaElement>('#box').value).toBe('New local draft');
});
it.each([{ isComposing: true }, { keyCode: 229 }])('queue editor ignores composing Escape and modifier-Enter: %j', async options => {
  const m = await setup(); const view = { pid: 'p', chatId: 'main', queue: { items: [], editing: null } };
  const queue = m.app.createQueue(view); queue.onQueueFrame({ projectId: 'p', queue: [{ id: 'q', text: 'Original', target: { kind: 'agent', agentId: 'echo' } }] });
  m.click('[data-q="edit"]'); const box = m.$<HTMLTextAreaElement>('[data-qedit]'); box.value = 'Keep editing';
  m.key(box, 'Escape', options); m.key(box, 'Enter', { ...options, ctrlKey: true }); m.key(box, 'Enter', { ...options, metaKey: true });
  expect(m.$('[data-qedit]')).toBe(box); expect(box.value).toBe('Keep editing'); expect(m.calls).toHaveLength(0);
  m.key(box, 'Enter', { ctrlKey: true }); await waitUntil(() => m.calls.some(c => c.init.method === 'PATCH'));
});

it.each(['Ask on the side (/btw)', 'Record a decision'])('%s clears the persisted draft', async label => {
  const m = await setup(); const clearDraft = vi.fn(); const { composer, view } = composerView(m, { clearDraft });
  composer.bindComposer(); m.value('#box', '/'); const action = view.menuState.items.find((item: any) => item.label === label);
  expect(action).toBeTruthy(); m.value('#box', 'Remember this'); action.run();
  expect(clearDraft).toHaveBeenCalled(); expect(m.$<HTMLTextAreaElement>('#box').value).toBe('');
});
it('IME Enter in the side drawer does not ask a question', async () => {
  const m = await setup(); m.app.openSide('p', 'main', '', 'Echo'); m.value('#sdbox', '你好');
  m.key(m.$('#sdbox'), 'Enter', { isComposing: true }); m.key(m.$('#sdbox'), 'Enter', { keyCode: 229 });
  expect(m.calls).toHaveLength(0); expect(m.$<HTMLTextAreaElement>('#sdbox').value).toBe('你好');
});

it('uses the mounted draft store after a chat switch without changing the project view contract', async () => {
  let fail!: (r: Response) => void;
  const m = await setup((path, init) => path.endsWith('/messages') ? new Promise<Response>(resolve => { fail = resolve; }) : init.method === 'PUT' ? { revision: 1 } : { draft: '', revision: 0 });
  const store = m.app.createChatComposer({ pid: 'p', chat: 'main', resize() {} }); await store.loadDraft();
  const { composer } = composerView(m); m.value('#box', 'Keep the old chat draft'); const sending = composer.send();
  await waitUntil(() => !!fail); store.rememberDraft('Unsent addition'); m.$('#box').remove(); const box = m.w.document.createElement('textarea'); box.id = 'box'; box.value = 'Other chat'; m.$('#cform').appendChild(box);
  m.app.state.chat = 'other'; fail(response({ error: 'Not sent' }, 500)); await sending;
  await waitUntil(() => m.calls.some(c => c.init.method === 'PUT'));
  expect(box.value).toBe('Other chat'); expect(m.w.localStorage.getItem('loomDraft:p:main')).toBe('Keep the old chat draft\n\nUnsent addition');
  expect(m.calls.filter(c => c.init.method === 'PUT').every(c => c.path.includes('/chats/main/draft'))).toBe(true);
});

it('send resolves true only after the message request succeeds', async () => {
  let accept!: (r: Response) => void;
  const m = await setup(() => new Promise<Response>(resolve => { accept = resolve; }));
  const { composer } = composerView(m); m.value('#box', 'Send this'); let finished = false;
  const sending = composer.send().then((sent: boolean) => { finished = true; return sent; });
  await waitUntil(() => !!accept); expect(finished).toBe(false); accept(response({ ok: true })); expect(await sending).toBe(true);
});

it.each([200, 500])('history response %s after closing the page settles without accessing its discarded DOM', async status => {
  let finish!: (value: Response) => void;
  const m = await setup(() => new Promise<Response>(resolve => { finish = resolve; }));
  const thread = m.app.createThread({ pid: 'p', chatId: 'main', syncStars() {} });
  const loading = thread.loadHistory(); await waitUntil(() => !!finish); m.close();
  finish(response(status === 200 ? { events: [] } : { error: 'History unavailable' }, status));
  await expect(loading).resolves.toBeUndefined();
});
