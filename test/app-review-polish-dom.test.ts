import { afterEach, expect, it } from 'vitest';
import { mount, flush } from './web-views-harness.js';
const mounted: ReturnType<typeof mount>[] = [];
afterEach(() => mounted.splice(0).forEach(m => m.close()));
const setup = (handler?: Parameters<typeof mount>[0]) => { const m = mount(handler); mounted.push(m); return m; };
const response = (url: string) => url.includes('/git/verify') ? {} : url.includes('/git/conflicts') ? { files: [] } : url.includes('/orchestra') ? { runs: [] } : url.includes('/review/summary') ? { files: [] } : url.includes('/review/viewed') ? { viewed: 0, total: 2, files: [] } : {};
const diff = (m: ReturnType<typeof mount>) => {
  m.$('#root').innerHTML = ['one.txt', 'two.txt'].map(file => `<div class="dfile"><div class="dfh"><span class="p">${file}</span></div><div class="dcode">${m.app.diffBody(['@@ -1 +1 @@', '-old', '+new'], file)}</div></div>`).join('');
  return m.$('#root');
};
it('keeps both diff grids free of buttons and shows attribution in a separate popover', async () => {
  const m = setup(url => url.includes('/review/blame') ? { agent: 'echo', chat: 'main', turn: 1, prompt: 'Change the file' } : response(url));
  const host = diff(m); m.app.mountReviewDiff(host, 'p', 'main', {}); await flush();
  expect(host.querySelectorAll('.dl > button')).toHaveLength(0);
  expect(host.textContent).not.toContain('Who wrote this?');
  host.querySelector('[data-ask-file][data-ask-side="new"]')!.dispatchEvent(new m.dom.window.MouseEvent('contextmenu', { bubbles: true }));
  m.$('[data-author]').click(); await flush();
  expect(m.$('[data-attribution]').textContent).toContain('echo · chat main');
  expect(m.$('#toast').textContent).toBe(''); expect(m.errors).toEqual([]);
});
it('does not add a review bar or viewed checkboxes to a file preview', async () => {
  const m = setup(response); const host = diff(m); m.app.mountReviewDiff(host, 'p', 'main', { preview: true }); await flush();
  expect(host.querySelector('[data-r4-diff]')).toBeNull(); expect(m.requests).toHaveLength(0);
});
it('refreshes all three hunks after discarding one and stages the fresh hunk ID', async () => {
  let hunks = [1, 2, 3].map(id => ({ id: String(id), patch: '+' + id })), version = 'v1'; const writes: any[] = [];
  const m = setup((url, init) => {
    if (!url.includes('/git/hunks')) return response(url);
    if (init.method === 'POST') { const body = JSON.parse(String(init.body)); writes.push(body); hunks = hunks.filter(h => h.id !== body.id); version = 'v2'; return {}; }
    return { hunks, version };
  });
  const host = diff(m); host.querySelectorAll('.dfile')[1]!.remove(); m.app.mountReviewDiff(host, 'p', 'main', { working: true }); await flush();
  expect(host.querySelector('[data-r4="undo"]')).toBeNull(); m.$('[data-discard="0"]').click(); await flush();
  expect(host.querySelectorAll('[data-stage]')).toHaveLength(2);
  expect([...host.querySelectorAll('button[data-stage],button[data-discard]')].every(b => !(b as HTMLButtonElement).disabled)).toBe(true);
  m.$('[data-stage="0"]').click(); await flush(); expect(writes[1]).toMatchObject({ id: '2', version: 'v2', action: 'stage' }); expect(m.errors).toEqual([]);
});
it('keeps polling long reviews at the backoff cap, shows elapsed time and stops on done', async () => {
  let done = false;
  const m = setup((url, init) => url.endsWith('/review/pr') && init.method === 'POST' ? { review: { reviewId: 'rev' } } : url.endsWith('/review/pr/rev') ? { review: { status: done ? 'done' : 'running' }, draft: 'Ready' } : response(url));
  m.$('#root').innerHTML = m.app.r4Html('p', 'main'); m.app.bindR4Panel(m.$('#root'), 'p', 'main'); await flush();
  m.$('[data-r4="pr"]').click(); await flush(); await m.tick(15 * 60000);
  expect(m.$('[data-r4-draft]').textContent).toContain('Review running…');
  expect(m.$('[data-r4-draft]').textContent).toContain('14m elapsed');
  expect(m.$('[data-r4="check-pr"]')).toBeNull();
  const count = m.requests.filter(r => r.url.endsWith('/review/pr/rev')).length;
  expect(count).toBeGreaterThan(30); expect(count).toBeLessThan(40);
  done = true; await m.tick(30000); expect(m.$('[data-r4-comment]').textContent).toBe('Ready');
  await m.tick(120000); expect(m.requests.filter(r => r.url.endsWith('/review/pr/rev'))).toHaveLength(count + 1);
});
it('has one Review disclosure, one agent picker, human checklist labels and row editors', async () => {
  const m = setup(url => url.includes('/git/split?') ? { version: 'v1', groups: [{ subject: 'Fix navigation', files: ['one.txt'] }] } : response(url));
  m.$('#root').innerHTML = m.app.gitReviewHtml('p', 'main'); m.app.bindGitReview('p', 'main'); await flush();
  expect([...m.doc.querySelectorAll('summary')].map(n => n.textContent)).toEqual(['Review']);
  expect(m.doc.querySelectorAll('[data-r4-agent]')).toHaveLength(1);
  expect([...m.doc.querySelectorAll('#gittemplate option')].map(n => n.textContent)).toEqual(['Standard', 'Security', 'Release']);
  m.$('[data-r4="split"]').click(); await flush();
  expect((m.$('[data-split-subject]') as HTMLInputElement).value).toBe('Fix navigation');
  expect((m.$('[data-r4-split]') as HTMLTextAreaElement).value).toBe('one.txt'); expect(m.errors).toEqual([]);
});
it('opens the attribution menu without also staging a line question', async () => {
  const m = setup(response), host = diff(m); const composer = m.doc.createElement('textarea'); composer.id = 'box'; m.doc.body.appendChild(composer);
  m.app.bindDiffQuestions(host, () => {}); m.app.mountReviewDiff(host, 'p', 'main', {}); await flush();
  host.querySelector('[data-ask-side="new"]')!.dispatchEvent(new m.dom.window.MouseEvent('contextmenu', { bubbles: true }));
  expect(composer.value).toBe(''); m.$('[data-line-question]').click(); expect(composer.value).toContain('Explain this diff line');
});
it('edits and saves price overrides as rows, preserving the HTTP payload shape', async () => {
  const m = setup(); let saved: any;
  await m.app.renderCostSettings(m.$('#root'), null, async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') { saved = JSON.parse(String(init.body)); return {}; }
    return { overrides: { 'echo-model': { in: 1, out: 3, cacheRead: 0.1 } } };
  });
  expect(m.doc.querySelector('textarea')).toBeNull(); (m.$('[data-price="out"]') as HTMLInputElement).value = '4';
  m.$('[data-r4="prices-save"]').click(); await flush(); expect(saved).toEqual({ overrides: { 'echo-model': { in: 1, out: 4, cacheRead: 0.1 } } });
  m.$('[data-price-remove]').click(); m.$('[data-r4="prices-save"]').click(); await flush(); expect(saved).toEqual({ overrides: {} });
});
it('shows errors beside their review subsection instead of verification output', async () => {
  const m = setup(url => { if (url.includes('/git/split?')) throw new Error('Choose a split model'); return response(url); });
  m.$('#root').innerHTML = m.app.r4Html('p', 'main'); m.app.bindR4Panel(m.$('#root'), 'p', 'main'); await flush(); m.$('[data-r4="split"]').click(); await flush();
  expect(m.$('[data-r4="split"]').closest('section')?.textContent).toContain('Can’t reach Loom'); expect(m.$('[data-r4-output]').textContent).toBe('');
});
it('hints at attribution, closes on outside clicks, and leaves selected text to the native menu', async () => {
  const m = setup(response), host = diff(m); m.app.bindDiffQuestions(host, () => {}); m.app.mountReviewDiff(host, 'p', 'main', {}); await flush();
  expect(m.$('.dfh [data-attribution-hint]').textContent).toContain('Right-click');
  const line = host.querySelector('[data-ask-side="new"]')!;
  line.dispatchEvent(new m.dom.window.MouseEvent('contextmenu', { bubbles: true })); expect(m.$('[data-attribution]')).toBeTruthy(); m.doc.body.click(); expect(m.$('[data-attribution]')).toBeNull();
  line.textContent = 'Selected code'; const range = m.doc.createRange(); range.selectNodeContents(line); m.dom.window.getSelection()!.removeAllRanges(); m.dom.window.getSelection()!.addRange(range); expect(m.dom.window.getSelection()!.toString()).toBe('Selected code');
  const event = new m.dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }); line.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false); expect(m.$('[data-attribution]')).toBeNull();
});
it('distinguishes working files from chat review progress and labels each checkbox Viewed', async () => {
  const m = setup(url => url.includes('/review/summary') ? { files: ['one', 'two', 'three'].map(path => ({ path, summary: path, flags: [] })) } : url.includes('/review/viewed') ? { viewed: 0, total: 1, files: [{ path: 'one', version: 'v', viewed: false }] } : url.includes('/git/hunks') ? { hunks: [] } : response(url));
  m.app.mountReviewDiff(diff(m), 'p', 'main', { working: true }); await flush();
  expect(m.$('[data-r4-progress]').textContent).toBe('3 working files · This chat: 0 of 1 viewed'); expect(m.$('[data-r4-viewed]').parentElement?.textContent).toContain('Viewed · one');
});
