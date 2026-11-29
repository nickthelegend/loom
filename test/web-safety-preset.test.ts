import { expect, it } from 'vitest';
import { mount } from './web-trust-mount.js';
it('presets keep custom rules and timeouts while replacing prior defaults', async () => {
  const m = await mount(() => ({ policy: { preset: 'normal', allow: [], deny: [], protectedPaths: [], shellDeny: [], approvalTimeoutMin: 30 } }));
  try {
    await m.app.openSafety('p'); m.value('#safety-deny', 'shell:*'); m.value('#safety-timeout', '17');
    const preset = m.$<HTMLSelectElement>('#safety-preset'); preset.value = 'strict'; preset.dispatchEvent(new m.w.Event('change'));
    expect(m.$<HTMLTextAreaElement>('#safety-deny').value).toBe('shell:*');
    expect(m.$<HTMLInputElement>('#safety-timeout').value).toBe('17');
    expect(m.$<HTMLTextAreaElement>('#safety-protectedPaths').value).toContain('.env');
    expect(m.$('#safety-status').textContent).toBe('Preset changed; your rules were kept');
    expect(m.$('#safety-status').getAttribute('role')).toBe('status');
    expect(m.$('#safety-error').textContent).toBe('');
    preset.value = 'trusting'; preset.dispatchEvent(new m.w.Event('change'));
    expect(m.$<HTMLTextAreaElement>('#safety-protectedPaths').value).toBe('');
    expect(m.$<HTMLTextAreaElement>('#safety-deny').value).toBe('shell:*');
    m.key(m.w.document, 'Escape'); expect(m.$('.scrim')).toBeNull();
  } finally { m.close(); }
});
