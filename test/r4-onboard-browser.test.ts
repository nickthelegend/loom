import fs from "node:fs";
import { JSDOM } from "jsdom";
import { afterEach, expect, it } from "vitest";
import { featureTours } from "../src/core/help/catalog.js";

// Run the actual browser modules with only their UI/API dependencies replaced.
// These checks need no HTTP listener and give the spotlight measurable targets.
const mounted: JSDOM[] = [];
afterEach(() => { for (const dom of mounted.splice(0)) dom.window.close(); });
function browser(saved: Record<string, string> = {}, search = "") {
  const dom = new JSDOM('<div class="dshell"><button class="tab" data-tab="orchestra"></button><button class="tab" data-tab="brain"></button><aside class="rail"></aside><div id="statusbar"></div><textarea id="box"></textarea><div id="pane-thread"></div><button class="tab" data-tab="fleet"></button><button id="setupbtn"></button></div>', { url: `http://loom.test/app${search}`, runScripts: "outside-only", pretendToBeVisual: true });
  mounted.push(dom); const w = dom.window;
  for (const [key, value] of Object.entries(saved)) w.localStorage.setItem(key, value);
  w.eval(`var state = { pid: 'project', showTab: function(target) { state.tab = target; }, showRail: function(target) { state.railView = target; }, rerender: function() { state.renders = (state.renders || 0) + 1; Promise.resolve().then(function() { state.showTab = function(target) { state.tab = target; }; document.body.appendChild(document.createElement('div')); }); } };
    var messages = [], esc = function(s) { return s; }, toast = function(s) { messages.push(s); };
    var api = function() { return Promise.resolve({ version: '2.2.0', highlights: [{ text: 'Update', topic: 'brain' }] }); };
    var openTriggers = function() { if (document.querySelector('.scrim')) return; var el = document.createElement('div'); el.className = 'scrim'; el.innerHTML = '<div class="modal triggersmodal"></div>'; document.body.appendChild(el); };
  `);
  for (const file of ['mode.js', 'startup-dialogs.js', 'help/tours.js', 'navigation.js', 'help/panel.js']) {
    const source = fs.readFileSync(new URL(`../src/web/${file}`, import.meta.url), 'utf8').replace(/^import .*;\n/gm, '').replace(/^export \{.*\};?$/gm, '').replace(/export (async )?function /g, '$1function ');
    w.eval(source);
  }
  const original = w.HTMLElement.prototype.getBoundingClientRect;
  w.HTMLElement.prototype.getBoundingClientRect = function() {
    const left = this.matches('.tab,.triggersmodal,.rail') ? 100 : this.id === 'statusbar' ? 500 : 0;
    return left ? { left, right: left + 100, top: 200, bottom: 240, x: left, y: 200, width: 100, height: 40, toJSON() {} } : original.call(this);
  };
  return w;
}
function click(w: JSDOM['window'], selector: string) { w.document.querySelector<HTMLElement>(selector)!.click(); }
it.each(featureTours)('opens and anchors $title without changing Simple mode except for Orchestra', async tour => {
  const w = browser({ loomDevMode: '0' });
  await w.startFeatureTour(tour, true);
  expect(w.document.querySelector('.tourstep')!.textContent).toBe(`${tour.title} · 1 of 3`);
  expect(w.document.querySelector<HTMLElement>('#tourshade')!.style.left).toBe('94px');
  expect(w.localStorage.getItem('loomDevMode')).toBe(tour.id === 'orchestra' ? '1' : '0');
  expect(w.state.renders ?? 0).toBe(tour.id === 'orchestra' ? 1 : 0);
  if (tour.id === 'orchestra') expect(w.messages).toEqual(['Developer mode on — Orchestra lives there']);
  if (['brain', 'orchestra'].includes(tour.id)) expect(w.state.tab).toBe(tour.id);
  if (tour.id === 'review') expect(w.state.railView).toBe('scm');
  if (tour.id === 'triggers') expect(w.document.querySelector('.triggersmodal')).not.toBeNull();
  click(w, '#tournext'); expect(w.localStorage.getItem('loomFeatureTour:' + tour.id)).toBe('1');
  click(w, '#tourskip'); await Promise.resolve();
  await w.startFeatureTour(tour, false);
  expect(w.document.querySelector('.tourstep')!.textContent).toBe(`${tour.title} · 2 of 3`);
  click(w, '#tournext'); await Promise.resolve();
  expect(w.document.querySelector('.tourstep')!.textContent).toBe(`${tour.title} · 3 of 3`);
  expect(w.document.querySelector('#tournext')!.textContent).toBe('Done');
  click(w, '#tournext'); expect(w.localStorage.getItem('loomFeatureTour:' + tour.id)).toBe('3');
});
it('uses each step target, including its Show me action and the hidden-target fallback', async () => {
  const w = browser();
  await w.startFeatureTour({ id: 'mixed', title: 'Mixed', steps: [{ title: 'Memory', target: 'brain', body: 'one' }, { title: 'Changes', target: 'review', body: 'two' }] }, true);
  expect(w.state.tab).toBe('brain');
  click(w, '#tournext'); expect(w.state.railView).toBe('scm');
  await Promise.resolve(); w.state.railView = 'other'; click(w, '[data-show-feature]'); expect(w.state.railView).toBe('scm');
  click(w, '#tourskip'); await Promise.resolve();
  w.document.querySelector<HTMLElement>('[data-tab="brain"]')!.style.display = 'none';
  await w.startFeatureTour(featureTours.find(t => t.id === 'brain'), true);
  expect(w.document.querySelector<HTMLElement>('#tourshade')!.style.left).toBe('494px');
});
it('records a fresh install silently even if this startup has written a tour marker', async () => {
  const w = browser({ loomClientToken: 'token' });
  w.localStorage.setItem('loomTourDone', '1');
  await w.checkWhatsNew();
  expect(w.localStorage.getItem('loomReleaseSeen')).toBe('2.2.0');
  expect(w.document.querySelector('.r4help')).toBeNull();
});
it('recognizes prior use without a release marker', async () => {
  const w = browser({ loomDevMode: '0' }); await w.checkWhatsNew();
  expect(w.document.querySelector('[data-highlight]')).not.toBeNull();
});
it('defers an upgrade until the requested demo starts and its card closes', async () => {
  const w = browser({ loomDevMode: '0' }, '?tour=1');
  // Capture the retry without sleeping; exercise it before and after the tour.
  let retry: (() => void) | undefined;
  w.setTimeout = ((fn: () => void) => { retry = fn; return 1; }) as typeof w.setTimeout;
  await w.checkWhatsNew(); expect(w.document.querySelector('.r4help')).toBeNull();
  expect(w.location.search).toBe('?tour=1');
  w.state.startDemoTour(); expect(w.document.querySelector('.tourstep')!.textContent).toBe('Try Loom · 1 of 5');
  retry!(); expect(w.document.querySelector('.r4help')).toBeNull();
  click(w, '#tourskip'); retry!(); await Promise.resolve();
  expect(w.document.querySelector('[data-highlight]')).not.toBeNull();
  expect(w.localStorage.getItem('loomReleaseSeen')).toBe('2.2.0');
});
it('keeps the navigation export bytes unchanged and registers beside startTour', () => {
  const source = fs.readFileSync(new URL('../src/web/navigation.js', import.meta.url), 'utf8');
  expect(source.endsWith('export { bootstrapAdmin,openShortcuts,route,setFocusMode,takePermalink,typingInField };')).toBe(true);
  expect(source).toContain('state.startTour = startTour;\n  registerWalkthroughEngine(');
});

// Isolated mount of the actual Help modules, with deterministic API data.
function mountHelp(responses: Record<string, unknown> = {}, saved: Record<string, string> = {}) {
  const w = browser({ loomReleaseSeen: '2.1.0', ...saved });
  w.responses = responses; w.calls = []; w.COMMANDS = []; w.ICONS = { info: '<svg aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg>' };
  w.isGuest = () => false; w.copyText = (text: string) => { w.copied = text; };
  w.openSettingsModal = (section: string) => {
    const scrim = w.document.createElement('div'); scrim.className = 'scrim'; scrim.innerHTML = '<div class="settings"><button id="sclose"></button><nav id="setnav"><button data-sec="' + section + '" class="on"></button></nav><div id="setpane"><h3 class="sgrouph">Agents that can take a turn</h3><button data-settings-help>Help</button></div></div>';
    scrim.querySelector<HTMLButtonElement>('#sclose')!.onclick = () => scrim.remove(); w.document.body.append(scrim);
  };
  w.openProjectModal = () => { w.openedNew = true; };
  w.api = (route: string, options?: { body?: string }) => {
    w.calls.push({ route, body: options?.body && JSON.parse(options.body) });
    return Promise.resolve(responses[route] ?? (route === '/api/help?format=web' ? { guides: [], tours: featureTours } : route.startsWith('/api/help/examples') ? { examples: [] } : { version: '2.1.0', highlights: [] }));
  };
  for (const file of ['format.js', 'help/settings.js', 'help/index.js']) {
    w.eval(fs.readFileSync(new URL(`../src/web/${file}`, import.meta.url), 'utf8').replace(/^import .*;\n/gm, '').replace(/^export \{.*\};?$/gm, '').replace(/export (async )?function /g, '$1function '));
  }
  return w;
}
async function settled() { for (let i = 0; i < 10; i++) await Promise.resolve(); }

it('polish: opens Getting started once, renders summaries and action buttons, and copies commands', async () => {
  const { helpGuides } = await import('../src/core/help/catalog.js');
  const w = mountHelp({ '/api/help?format=web': { guides: helpGuides("", "web"), tours: featureTours } });
  w.openHelp(); await settled();
  const open = w.document.querySelector('[data-help-results] details[open]')!;
  expect(open.querySelectorAll('summary span')).toHaveLength(1);
  expect(Array.from(open.querySelectorAll('*')).filter(el => el.textContent === 'Getting started')).toHaveLength(1);
  expect(open.querySelector('summary small')!.textContent).toContain('Try a demo');
  click(w, '.r4copy'); expect(w.copied).toBe('loom try --no-open');
  const search = w.document.querySelector<HTMLInputElement>('[data-help-search]')!;
  for (const word of ['phone','budget','approve']) { search.value = word; search.dispatchEvent(new w.Event('input')); expect(w.document.querySelector('[data-help-results] details')).not.toBeNull(); }
  w.openHelp('automation'); await settled();
  const button = w.document.querySelector<HTMLButtonElement>('[data-help-surface="triggers"]')!;
  expect(button.tagName).toBe('BUTTON'); expect(button.textContent).toBe('Open Triggers'); button.click(); await settled();
  expect(w.document.querySelector('.r4help')).toBeNull(); expect(w.document.querySelector('.triggersmodal')).not.toBeNull();
});

it('polish: replaces Settings for status Help and returns to Settings for an inside entry', async () => {
  const w = mountHelp(); w.installHelp();
  w.openSettingsModal('setup'); click(w, '[data-open-help]'); await settled();
  expect(w.document.querySelectorAll('.scrim')).toHaveLength(1); expect(w.document.querySelector('.settings')).toBeNull();
  click(w, '.r4help .iconbtn'); expect(w.document.querySelector('.scrim')).toBeNull();
  w.openSettingsModal('preferences');
  const inside = w.document.querySelector<HTMLElement>('[data-settings-help]')!; inside.focus(); w.openHelp(undefined, inside); await settled();
  expect(w.document.querySelectorAll('.scrim')).toHaveLength(1);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(w.document.querySelectorAll('.scrim')).toHaveLength(1); expect(w.document.querySelector('[data-sec="preferences"]')).not.toBeNull();
});

it('polish: keeps one icon entry and handles ? only outside text fields', async () => {
  const w = mountHelp(); w.installHelp(); w.installHelp();
  expect(w.document.querySelectorAll('[data-open-help]')).toHaveLength(1);
  expect(w.document.querySelector('[data-open-help] svg')).not.toBeNull();
  expect(w.document.querySelector('[data-open-help]')!.getAttribute('title')).toContain('Help and guides');
  expect(w.COMMANDS.find((c: { id: string }) => c.id === 'help').keys).toBe('?');
  const box = w.document.querySelector<HTMLTextAreaElement>('#box')!; box.focus();
  const typing = new w.KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true }); box.dispatchEvent(typing);
  expect(typing.defaultPrevented).toBe(false); expect(w.document.querySelector('.r4help')).toBeNull();
  box.blur(); w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true })); await settled();
  expect(w.document.querySelector('.r4help')).not.toBeNull();
});

it.each([false, true])('polish: restores the previous mode (%s) after ending or closing Orchestra', async (dev) => {
  const w = mountHelp({}, { loomDevMode: dev ? '1' : '0' });
  w.openHelp(); await settled();
  expect(w.document.querySelectorAll('[data-tours] button')).toHaveLength(4);
  expect(w.document.querySelector('[data-replay]')).toBeNull();
  click(w, '[data-tour="orchestra"]'); await settled();
  expect(w.document.querySelector('.tourstep')!.textContent).toBe('Orchestra · 1 of 3');
  click(w, '#tournext'); await settled(); click(w, '#tournext'); await settled();
  expect(w.document.querySelector('[data-tour-action="fleet"]')).not.toBeNull();
  click(w, '#tournext'); await settled();
  expect(w.devMode()).toBe(dev); expect(w.tourProgress('orchestra')).toBe(3);
  await w.startFeatureTour(featureTours[0], true); click(w, '#tourskip'); await settled(); expect(w.devMode()).toBe(dev);
});

it('polish: offers a demo before a tour without a project', async () => {
  const w = mountHelp(); w.state.pid = null;
  await w.startFeatureTour(featureTours[0], true);
  expect(w.document.querySelector('[data-tour-demo]')!.textContent).toBe('Open the demo project');
  expect(w.messages).toEqual([]);
});

it('polish: displays installed examples and opens the installed library', async () => {
  const w = mountHelp({ '/api/help/examples': { examples: [{ name: 'small-change', title: 'Small change', kind: 'recipe', installed: true, description: 'Plan and verify.' }] }, '/api/recipes': { recipes: [{ name: 'small-change', steps: [{ text: 'Plan the change' }] }] } });
  w.state.pid = null; w.openHelp('examples'); await settled();
  expect(w.document.querySelector('[data-help-examples]')!.hasAttribute('open')).toBe(true);
  expect(w.document.querySelector('[data-examples]')!.textContent).toContain('Installed');
  expect(w.document.querySelector('[data-example]')).toBeNull();
  click(w, '[data-example-open="recipe"]'); await settled();
  expect(w.document.querySelector('.r4help')!.textContent).toContain('Plan the change');
});

it('polish: lists providers, filters a large model list, and handles no project', async () => {
  const ids = Array.from({ length: 300 }, (_, i) => 'model-' + i);
  const w = mountHelp({ '/api/providers': { providers: [{ id: 'openrouter', label: 'OpenRouter' }, { id: 'openai', label: 'OpenAI' }] }, '/api/help/provider/key': { step: 'test' }, '/api/help/provider/test': { models: ids, suggestedModel: 'model-42', modelDetails: [{ id: 'model-42', free: true, context: 32768 }] }, '/api/help/provider/default': { model: 'openrouter/model-42' } });
  w.state.projects = []; w.openProviderGuide(); await settled();
  const select = w.document.querySelector<HTMLSelectElement>('#r4provider')!;
  expect(select.tagName).toBe('SELECT'); expect(select.textContent).toContain('OpenAI'); expect(select.textContent).toContain('Custom (OpenAI-compatible)');
  expect(w.document.querySelector('input#r4provider')).toBeNull(); expect(w.document.querySelector('[data-custom-provider]')!.hasAttribute('hidden')).toBe(true);
  select.value = 'custom'; select.dispatchEvent(new w.Event('change')); expect(w.document.querySelector('[data-custom-provider]')!.hasAttribute('hidden')).toBe(false);
  select.value = 'openrouter'; select.dispatchEvent(new w.Event('change'));
  w.document.querySelector<HTMLInputElement>('#r4key')!.value = 'test-key'; click(w, '[data-provider-next]'); await settled(); click(w, '[data-provider-next]'); await settled();
  expect(w.document.querySelector<HTMLSelectElement>('#r4model')!.value).toBe('model-42');
  expect(w.document.querySelector('option[value="model-42"]')!.textContent).toContain('Free · 32,768 tokens');
  const search = w.document.querySelector<HTMLInputElement>('#r4model-search')!; search.value = 'model-42'; search.dispatchEvent(new w.Event('input'));
  expect(w.document.querySelectorAll('#r4model option')).toHaveLength(1);
  click(w, '[data-provider-next]'); await settled();
  expect(w.document.querySelector('.r4help')!.textContent).toContain('Saved. Add it to a project later with loom agents:add model.');
  expect(w.document.querySelector('#r4project')).toBeNull();
});

it('polish: labels readiness checks with a count and tolerates older responses', async () => {
  const w = mountHelp({ '/api/projects/project/ready': { score: 50, checks: [{ id: 'tests', label: 'Test command', ok: true, detail: 'npm test' }, { id: 'git', ok: false, detail: 'Review the changes.' }], applied: [] } });
  w.mountReadiness(w.document.body, 'project'); await settled();
  const card = w.document.querySelector('.r4readiness')!;
  expect(card.textContent).toContain('1 of 2 ready'); expect(card.textContent).toContain('Test command — Ready. npm test'); expect(card.textContent).toContain('Git working tree — Needs attention.');
});

it('polish: release actions open their surfaces and keep a secondary guide link', async () => {
  const { whatsNew } = await import('../src/core/help/catalog.js');
  const w = mountHelp();
  await w.openWhatsNew(whatsNew('2.2.0'));
  expect(w.document.querySelectorAll('[data-highlight]')).toHaveLength(6); expect(w.document.querySelectorAll('[data-highlight-guide]')).toHaveLength(6);
  click(w, '[data-highlight="2"]'); await settled(); expect(w.document.querySelector('.triggersmodal')).not.toBeNull();
  w.document.querySelector('.scrim')!.remove();
  await w.openWhatsNew(whatsNew('99.99.99'));
  expect(w.document.querySelector('[data-highlight]')).toBeNull(); expect(w.document.querySelector('.r4help a')!.getAttribute('href')).toContain('/releases/tag/v99.99.99');
});

it('polish: waits for the rebuilt workspace before opening Orchestra', async () => {
  const w = mountHelp({}, { loomDevMode: '0' });
  w.state.rerender = () => {
    // Keep the old callback until the asynchronous rebuild, just like the app.
    Promise.resolve().then(() => {
      w.state.showTab = (target: string) => { w.state.tab = target; };
      w.document.body.append(w.document.createElement('div'));
    });
  };
  await w.openHelpSurface('orchestra'); expect(w.state.tab).toBe('orchestra');
  expect(w.messages).toContain('Developer mode on — switch back in Settings → Preferences');
});

it('polish: hides the compact Home link when its checklist is dismissed or finished', async () => {
  const w = mountHelp();
  const home = w.document.createElement('div'); home.className = 'home'; home.innerHTML = '<div id="hstart"></div><div class="homegrid"></div>'; w.document.body.append(home);
  w.mountExamples(home.querySelector('.homegrid'), undefined, true);
  const link = home.querySelector<HTMLButtonElement>('.r4examples-link')!;
  expect(link.textContent).toBe('Examples and demo scenarios →'); expect(home.querySelector('.r4examples')).toBeNull();
  home.querySelector('#hstart')!.innerHTML = '<button id="hrestore">Show</button>'; await settled(); expect(link.hidden).toBe(true);
  home.querySelector('#hstart')!.innerHTML = '<ol class="hsteps"><li class="hstep"><button data-home="create">Create</button></li></ol>'; await settled(); expect(link.hidden).toBe(false);
  home.querySelector('#hstart')!.innerHTML = '<ol class="hsteps"><li class="hstep done">Done</li><li class="hstep"><span class="hopt">optional</span><button data-home="share">Share</button></li></ol>'; await settled(); expect(link.hidden).toBe(true);
});

it.each(featureTours)('polish: the third $title step performs its action in the demo project', async tour => {
  const scenario = tour.steps[2]!.scenario!;
  const route = '/api/projects/demo' + (scenario === 'triggers' ? '/examples/daily-review/install' : '/demo-scenarios/' + scenario);
  const w = mountHelp({ '/api/try': { project: { id: 'demo' } }, [route]: { chat: 'result', installed: true } });
  w.openDemoProject = async () => { w.state.pid = 'demo'; return 'demo'; };
  await w.startFeatureTour(tour, true); click(w, '#tournext'); await settled(); click(w, '#tournext'); await settled();
  click(w, '[data-tour-action]'); await settled();
  expect(w.calls.some((call: { route: string }) => call.route === route)).toBe(true);
  expect(w.tourProgress(tour.id)).toBe(3); expect(w.devMode()).toBe(false);
  expect(w.document.querySelector('#tourcard')).toBeNull();
});

it('preserves another dialog and its input, ignores ? in dialogs and tours, and restores entry focus', async () => {
  const w = mountHelp(); w.installHelp();
  const scrim = w.document.createElement('div'); scrim.className = 'scrim';
  scrim.innerHTML = '<input value="Unfinished project"><button>Close</button>';
  scrim.onclick = () => scrim.remove(); w.document.body.append(scrim);
  scrim.querySelector('button')!.focus();
  const question = () => w.document.activeElement!.dispatchEvent(new w.KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true }));
  question(); expect(w.document.querySelector('.r4help')).toBeNull(); expect(scrim.isConnected).toBe(true);
  click(w, '[data-open-help]'); await settled(); expect(w.document.querySelectorAll('.scrim')).toHaveLength(2);
  const search = w.document.querySelector<HTMLInputElement>('[data-help-search]')!; search.value = 'kept search';
  w.document.querySelector<HTMLElement>('.r4help .iconbtn')!.focus(); question();
  expect(w.document.querySelector('[data-help-search]')).toBe(search); expect(search.value).toBe('kept search');
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(scrim.isConnected).toBe(true); expect(scrim.querySelector('input')!.value).toBe('Unfinished project');
  expect(w.document.activeElement).toBe(w.document.querySelector('[data-open-help]'));
  scrim.remove(); await w.startFeatureTour(featureTours[1], true); question(); expect(w.document.querySelector('.r4help')).toBeNull();
  click(w, '#tourskip'); await settled();
  w.openSettingsModal('setup'); click(w, '[data-open-help]'); await settled();
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(w.document.activeElement).toBe(w.document.querySelector('[data-open-help]'));
});

it('records an uncurated upgrade silently and renders one release-notes link on explicit open', async () => {
  const { whatsNew } = await import('../src/core/help/catalog.js');
  const release = whatsNew('99.99.99');
  const w = mountHelp({ '/api/help/whatsnew': release }, { loomReleaseSeen: '2.1.0' });
  await w.checkWhatsNew(); expect(w.document.querySelector('.r4help')).toBeNull();
  expect(w.localStorage.getItem('loomReleaseSeen')).toBe('99.99.99');
  await w.openWhatsNew(release);
  const body = w.document.querySelector('.r4body')!;
  expect(body.textContent).toBe('Loom 99.99.99 — read the release notes');
  expect(body.querySelectorAll('a')).toHaveLength(1); expect(body.querySelector('button,h3')).toBeNull();
});

it('copies runnable commands only and keeps inline guide buttons compact', async () => {
  const { helpGuides } = await import('../src/core/help/catalog.js');
  const w = mountHelp({ '/api/help?format=web': { guides: helpGuides('', 'web'), tours: [] } });
  w.openHelp('costs-and-budgets'); await settled();
  const guide = w.document.querySelector('details[open] .r4guide')!;
  for (const code of guide.querySelectorAll('code')) {
    if (code.textContent!.includes('<')) expect(code.nextElementSibling?.classList.contains('r4copy')).not.toBe(true);
  }
  expect(guide.querySelectorAll('.r4copy').length).toBeGreaterThan(0);
  const css = fs.readFileSync(new URL('../src/web/styles/r4-onboard.css', import.meta.url), 'utf8');
  expect(css).toContain('.r4body button:not(.r4guide button)');
  expect(css).toContain('.r4guide button{padding:4px 8px}');
});

it('allows a custom server without a key and a typed model when its list is empty', async () => {
  const w = mountHelp({ '/api/providers': { providers: [{ id: 'openai', label: 'OpenAI' }] }, '/api/help/provider/key': { step: 'test' }, '/api/help/provider/test': { models: [], allowCustomModel: true }, '/api/help/provider/default': { model: 'local/typed-model' } });
  w.state.projects = []; w.openProviderGuide(); await settled();
  const select = w.document.querySelector<HTMLSelectElement>('#r4provider')!; select.value = 'custom'; select.dispatchEvent(new w.Event('change'));
  w.document.querySelector<HTMLInputElement>('#r4custom')!.value = 'local';
  w.document.querySelector<HTMLInputElement>('#r4url')!.value = 'http://localhost:1234';
  click(w, '[data-provider-next]'); await settled(); click(w, '[data-provider-next]'); await settled();
  expect(w.calls.find((c: { route: string }) => c.route.endsWith('/key')).body).toEqual({ provider: 'local', baseUrl: 'http://localhost:1234', key: '' });
  expect(w.document.querySelector<HTMLButtonElement>('[data-provider-next]')!.disabled).toBe(true);
  click(w, '[data-manual-model]'); click(w, '[data-provider-next]');
  expect(w.document.querySelector('[role=status]')!.textContent).toBe('Enter a model id.');
  w.document.querySelector<HTMLInputElement>('#r4model-id')!.value = 'typed-model'; click(w, '[data-provider-next]'); await settled();
  expect(w.calls.find((c: { route: string }) => c.route.endsWith('/default')).body.model).toBe('typed-model');
  expect(w.document.querySelector('.r4help')!.textContent).toContain('Saved. Add it to a project later');
});

it('reuses the current custom-directory demo and suppresses introductory tours for feature actions', async () => {
  const w = mountHelp(); w.state.pid = 'custom-demo'; w.state.project = { id: 'custom-demo', agents: [{ kind: 'demo' }, { kind: 'demo' }, { kind: 'demo' }] };
  w.sessionStorage.setItem('loomDemoTour', '1'); w.history.replaceState(null, '', '/app?tour=1#p/custom-demo');
  expect(await w.openDemoProject()).toBe('custom-demo');
  expect(w.calls.some((c: { route: string }) => c.route === '/api/try')).toBe(false);
  expect(w.localStorage.getItem('loomTourDone')).toBe('1'); expect(w.state.demoTourWanted()).toBe(false);
});
