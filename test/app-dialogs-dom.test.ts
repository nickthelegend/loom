import { afterEach, describe, expect, it } from 'vitest';
import { config, mount, type Mounted } from './web-trust-mount.js';
import { waitUntil } from './helpers.js';
const live: Mounted[] = [];
afterEach(() => { live.splice(0).forEach(m => m.close()); });
async function setup() {
  const m = await mount(path => path.endsWith('/config') ? config : path.endsWith('/p') ? { project: { agents: [] } } : {});
  live.push(m); return m;
}
describe('dialog ownership', () => {
  it.each(['light', 'dark'])('puts toasts above Settings and confirm scrims in %s theme', async theme => {
    const m = await setup(); m.styles(); m.w.document.documentElement.classList.toggle('dark', theme === 'dark');
    m.app.openSettingsModal('preferences'); const pending = m.app.askConfirm('Confirm?'); m.app.toast('Saved');
    const z = Number(m.w.getComputedStyle(m.$('#toast')).zIndex);
    for (const scrim of m.w.document.querySelectorAll('.scrim')) expect(z).toBeGreaterThan(Number(m.w.getComputedStyle(scrim).zIndex));
    m.click('[data-cf="0"]'); expect(await pending).toBe(false);
  });
  it('Settings owns focus and interoperates with a separately owned child dialog', async () => {
    const m = await setup(); m.$('#opener').focus(); m.app.openSettingsModal('preferences');
    expect(m.$('.settings').getAttribute('role')).toBe('dialog');
    expect(m.$('.settings').getAttribute('aria-modal')).toBe('true');
    expect(m.$('.settings').contains(m.w.document.activeElement)).toBe(true);
    const configure = [...m.w.document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === 'Configure')!;
    configure.focus(); m.app.panelDialog('Agents and sessions');
    await waitUntil(() => m.w.document.querySelectorAll('.scrim').length === 2);
    m.key(m.w.document, 'Escape');
    expect(m.w.document.querySelectorAll('.scrim')).toHaveLength(1);
    expect(m.$('.settings')).toBeTruthy(); expect(m.w.document.activeElement).toBe(configure);
    m.app.panelDialog('Agents and sessions'); m.w.document.querySelectorAll<HTMLElement>('.scrim')[1]!.click();
    expect(m.w.document.querySelectorAll('.scrim')).toHaveLength(1);
    m.key(m.w.document, 'Escape'); expect(m.$('.scrim')).toBeNull(); expect(m.w.document.activeElement).toBe(m.$('#opener'));
  });
  it('traps Tab and respects Cancel on Enter, including destructive defaults', async () => {
    const m = await setup(); const promise = m.app.askConfirm('Remove?', { danger: true });
    const cancel = m.$('[data-cf="0"]'); expect(m.w.document.activeElement).toBe(cancel);
    m.key(cancel, 'Tab', { shiftKey: true }); expect(m.w.document.activeElement).toBe(m.$('[data-cf="1"]'));
    m.key(m.w.document, 'Tab'); expect(m.w.document.activeElement).toBe(cancel);
    m.key(cancel, 'Enter'); expect(await promise).toBe(false);
  });
  it('ignores IME Enter in confirms and text prompts', async () => {
    const m = await setup(); const promise = m.app.askConfirm('Continue?');
    m.key(m.w.document, 'Enter', { isComposing: true }); expect(m.$('.cfscrim')).toBeTruthy();
    m.key(m.w.document, 'Enter', { keyCode: 229 }); expect(m.$('.cfscrim')).toBeTruthy();
    m.key(m.w.document, 'Escape'); expect(await promise).toBe(false);
    const text = m.app.askText('Name'); m.key(m.$('.cfin'), 'Enter', { isComposing: true });
    expect(m.$('.cfscrim')).toBeTruthy(); m.key(m.w.document, 'Escape'); expect(await text).toBeNull();
  });
  it('blocks commands behind Settings and offers an actionable Developer mode toast', async () => {
    const m = await setup(); m.app.openSettingsModal('preferences'); const url = m.w.location.href;
    m.app.runCommand('split-right'); m.app.runCommand('home'); expect(m.w.location.href).toBe(url);
    m.key(m.w.document, 'Escape'); let toggled = 0; m.app.state.toggleTerm = () => toggled++;
    m.app.runCommand('toggle-terminal'); expect(toggled).toBe(0);
    expect(m.$('#toast button').textContent).toBe('Turn on Developer mode'); m.click('#toast button');
    expect(toggled).toBe(1); expect(m.app.devMode()).toBe(true);
  });
});

it('IME Enter does not create a project from the Settings project dialog', async () => {
  const m = await setup(); m.app.openProjectModal(); m.value('#npname', 'Draft project');
  m.key(m.$('#npname'), 'Enter', { isComposing: true }); m.key(m.$('#npname'), 'Enter', { keyCode: 229 });
  expect(m.calls.filter(c => c.init.method === 'POST')).toHaveLength(0); expect(m.$('#pcreate')).toBeTruthy();
});

// Use real pointer sequences: element.click() alone cannot reproduce a backdrop drag.
function down(m: Mounted, target: Element) { target.dispatchEvent(new m.w.MouseEvent('mousedown', { bubbles: true })); }
it.each(['confirm', 'text'])('a drag out of the %s dialog preserves it; a backdrop press closes it', async kind => {
  const m = await setup();
  const pending = kind === 'confirm' ? m.app.askConfirm('Continue?') : m.app.askText('Name');
  const scrim = m.$('.cfscrim');
  if (kind === 'text') m.value('.cfin', 'Keep my typing');
  down(m, m.$('.cfmodal')); scrim.click(); expect(scrim.isConnected).toBe(true);
  if (kind === 'text') expect(m.$<HTMLInputElement>('.cfin').value).toBe('Keep my typing');
  down(m, scrim); m.$('.cfmodal').click(); expect(scrim.isConnected).toBe(true);
  scrim.click(); expect(scrim.isConnected).toBe(true); // stale mousedown must not count
  down(m, scrim); scrim.click(); expect(await pending).toBe(kind === 'confirm' ? false : null);
});
it.each(['modal', 'ok'])('destructive Enter with focus on %s only accepts the explicit OK button', async focus => {
  const m = await setup(); const pending = m.app.askConfirm('Remove?', { danger: true });
  m.$(focus === 'ok' ? '[data-cf="1"]' : '.cfmodal').focus();
  m.key(m.w.document, 'Enter'); expect(await pending).toBe(focus === 'ok');
});
it('direct removal settles prompts and releases their key listeners on the next key', async () => {
  const m = await setup(); m.$('#opener').focus();
  const pending = m.app.askConfirm('Removed'); m.$('.cfscrim').remove();
  // Cleanup must run even when this key belongs to an IME composition.
  m.key(m.w.document, 'Enter', { isComposing: true }); expect(await pending).toBe(false);
  expect(m.w.document.activeElement).toBe(m.$('#opener'));
  const text = m.app.askText('Removed too'); m.$('.cfscrim').remove(); m.key(m.w.document, 'Enter'); expect(await text).toBeNull();
  const next = m.app.askText('Next'); m.value('.cfin', 'Still usable'); m.key(m.$('.cfin'), 'Enter'); expect(await next).toBe('Still usable');
});
it('Enter belongs only to the top dialog and multiline prompts require a modifier', async () => {
  const m = await setup(); const lower = m.app.askConfirm('Lower');
  let settled = false; lower.then(() => { settled = true; });
  const upper = m.app.askText('Upper', { multiline: true }); m.value('.cfin', 'Two lines');
  m.key(m.$('.cfin'), 'Enter'); expect(m.w.document.querySelectorAll('.cfscrim')).toHaveLength(2);
  m.key(m.$('.cfin'), 'Enter', { ctrlKey: true }); expect(await upper).toBe('Two lines'); expect(settled).toBe(false);
  m.key(m.w.document, 'Enter'); expect(await lower).toBe(true);
});
it('Notification history shares top-dialog Escape, drag protection and focus return', async () => {
  const m = await setup(); m.$('#opener').focus(); m.app.openNotificationHistory();
  const scrim = m.$('.scrim'), close = m.$('[data-close]');
  expect(m.w.document.activeElement).toBe(close);
  down(m, m.$('.modal')); scrim.click(); expect(scrim.isConnected).toBe(true);
  const pending = m.app.askConfirm('Child'); m.key(m.w.document, 'Escape'); expect(await pending).toBe(false);
  expect(scrim.isConnected).toBe(true); expect(m.w.document.activeElement).toBe(close);
  m.key(m.w.document, 'Escape', { isComposing: true }); expect(scrim.isConnected).toBe(true);
  m.key(m.w.document, 'Escape'); expect(scrim.isConnected).toBe(false); expect(m.w.document.activeElement).toBe(m.$('#opener'));
});
