import { api } from '../connection.js';
import { esc, mdToHtml, mdInline } from '../format.js';
import { state } from '../state.js';
import { toast } from '../notifications.js';
import { copyText } from '../clipboard.js';
import { openSettingsModal, openProjectModal } from '../settings.js';
import { openTriggers } from '../triggers-ui.js';
import { devMode, setDevMode } from '../mode.js';
import { startFeatureTour, tourProgress } from './tours.js';
import { openStartupDialog } from '../startup-dialogs.js';

var usedBefore = false, activeHelp;
try { usedBefore = Object.keys(localStorage).some(function(key) { return key.startsWith('loom') && !/token/i.test(key) && key !== 'loomReleaseSeen'; }); } catch (e) {}

export function helpDialog(title, origin) {
  var previous = origin || document.activeElement;
  var settings = document.querySelector('.settings');
  var returnSection = settings && previous && settings.contains(previous) ? (settings.querySelector('[data-sec].on') ? settings.querySelector('[data-sec].on').dataset.sec : 'setup') : null;
  if (activeHelp) activeHelp(false);
  if (settings) settings.querySelector('#sclose').click();
  var scrim = document.createElement('div'); scrim.className = 'scrim r4help';
  scrim.innerHTML = '<section class="modal" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="modalhead">' + esc(title) + '<button class="iconbtn" aria-label="Close help">×</button></div><div class="modalbody r4body"></div></section>';
  function close(restore) {
    var connected = scrim.isConnected; scrim.remove(); document.removeEventListener('keydown', key, true);
    if (activeHelp === close) activeHelp = null;
    if (connected && restore !== false && returnSection) openSettingsModal(returnSection);
    else if (connected && previous && previous.isConnected && previous !== document.body) previous.focus();
    else if (connected) { var entry = document.querySelector("[data-open-help]"); if (entry) entry.focus(); }
  }
  function key(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
    if (e.key === 'Tab') {
      var fields = Array.from(scrim.querySelectorAll('button:not(:disabled),input,select,a[href],summary')).filter(function(el) { return !el.closest('[hidden]') && (!el.closest('details:not([open])') || el.tagName === 'SUMMARY'); });
      if (!fields.length) return;
      if (e.shiftKey && document.activeElement === fields[0]) { e.preventDefault(); fields[fields.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === fields[fields.length - 1]) { e.preventDefault(); fields[0].focus(); }
    }
  }
  function mount() { document.body.appendChild(scrim); document.addEventListener('keydown', key, true); activeHelp = close; scrim.querySelector('button').focus(); return close; }
  // Startup suggestions use the shared manager; an explicit Help request still
  // works after startup suggestions have been dismissed.
  openStartupDialog(mount);
  if (!scrim.isConnected) {
    mount();
  }
  scrim.querySelector('.iconbtn').onclick = function() { close(); };
  scrim.onclick = function(e) { if (e.target === scrim) close(); };
  return { body: scrim.querySelector('.r4body'), close: close, scrim: scrim };
}

export async function helpDemoProject() {
  // A feature action replaces the introductory walkthrough, including its delayed startup.
  try { localStorage.setItem('loomTourDone', '1'); sessionStorage.removeItem('loomDemoTour'); } catch (e) {}
  if (/[?&]tour=1/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash);
  var project = state.project;
  if (state.pid && project && project.id === state.pid && project.agents && project.agents.length >= 3 && project.agents.every(function(a) { return a.kind === 'demo'; })) return state.pid;
  var r = await api('/api/try', { method: 'POST', body: '{}' });
  return r.project.id;
}
export async function openDemoProject(pid) {
  pid = pid || await helpDemoProject();
  if (state.pid === pid && state.showTab) return pid;
  location.hash = '#p/' + encodeURIComponent(pid);
  await waitForHelpProject(pid);
  return pid;
}
export function waitForHelpProject(pid, previousShowTab) {
  return new Promise(function(resolve, reject) {
    var timer, observer = new MutationObserver(check);
    function check() { if (state.pid === pid && state.showTab && state.showTab !== previousShowTab) { observer.disconnect(); clearTimeout(timer); resolve(); } }
    observer.observe(document.body, { childList: true, subtree: true });
    timer = setTimeout(function() { observer.disconnect(); reject(new Error('The project could not open. Return Home and try again.')); }, 10000); check();
  });
}
export async function openHelpSurface(target) {
  if (target === 'help') return openHelp();
  if (target.startsWith('settings:')) return openSettingsModal(target.slice(9));
  if (target === 'new-project') return openProjectModal();
  if (target === 'demo') return openDemoProject();
  if (target === 'recipes' || target === 'fleets') return openInstalledLibrary(target);
  if (!state.pid) await openDemoProject();
  if (target === 'triggers') return openTriggers(state.pid);
  if (target === 'review') { var rail = document.querySelector('.dshell'); if (rail) rail.classList.add('railopen'); if (state.showRail) state.showRail('scm'); return; }
  if (target === 'prompts') { if (state.showTab) state.showTab('thread'); if (state.openPrompts) state.openPrompts(); return; }
  if (target === 'orchestra' && !devMode()) {
    var pid = state.pid, previousShowTab = state.showTab; setDevMode(true);
    if (state.rerender) { state.rerender(); await waitForHelpProject(pid, previousShowTab); }
    toast('Developer mode on — switch back in Settings → Preferences');
  }
  if (['orchestra','brain','fleet','team','thread','insights'].includes(target) && state.showTab) state.showTab(target);
}
function openSurface(target) { return Promise.resolve().then(function() { return openHelpSurface(target); }).catch(function() { toast('Could not open that feature. Try again from the project.'); }); }
function guideHtml(body) {
  // A placeholder HTTPS link lets the common Markdown renderer handle escaping.
  return mdToHtml(body.replace(/^# [^\n]+\n*/, '').replace(/\[([^\]]+)\]\(loom:([a-z0-9:-]+)\)/g, '[$1](https://loom.invalid/help-action/$2)'));
}
function wireGuide(host, close) {
  host.querySelectorAll('a[href^="https://loom.invalid/help-action/"]').forEach(function(a) {
    var target = a.getAttribute('href').split('/help-action/')[1], b = document.createElement('button');
    b.className = 'btn xs outline'; b.textContent = a.textContent; b.dataset.helpSurface = target;
    b.onclick = function() { close(false); openSurface(target); }; a.replaceWith(b);
  });
  host.querySelectorAll('code.mdi').forEach(function(code) {
    if (!/^(loom |npm |python )/.test(code.textContent) || code.textContent.includes('<')) return;
    var b = document.createElement('button'); b.className = 'btn xs ghost r4copy'; b.textContent = 'Copy'; b.setAttribute('aria-label', 'Copy ' + code.textContent);
    b.onclick = function() { copyText(code.textContent); }; code.after(b);
  });
}
export function runHelpCommand(id) { if (id !== 'help') return false; openHelp(); return true; }
export function openHelp(topic, origin) {
  topic = ({ templates: 'starters', triggers: 'automation', review: 'review-and-git' })[topic] || topic || 'getting-started';
  var dlg = helpDialog('Help', origin);
  dlg.body.innerHTML = '<label>Search guides<input type="search" data-help-search placeholder="Search help" /></label><div class="r4actions"><button class="btn sm" data-whatsnew>What’s new</button></div><div data-help-results>Loading guides…</div><h3>Feature tours</h3><div data-tours></div><details data-help-examples><summary>Examples</summary><div data-examples-host></div></details>';
  dlg.body.querySelector('[data-whatsnew]').onclick = function() { dlg.close(false); openWhatsNew(); };
  mountExamples(dlg.body.querySelector('[data-examples-host]'));
  if (topic === 'examples') dlg.body.querySelector('[data-help-examples]').open = true;
  var all = [], tours = [];
  function draw(q) {
    var words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    function rank(g) { return words.filter(function(w) { return (g.title + ' ' + (g.keywords || []).join(' ')).toLowerCase().includes(w); }).length; }
    var filtered = all.filter(function(g) { return words.every(function(w) { return (g.title + ' ' + (g.keywords || []).join(' ') + ' ' + g.summary + ' ' + g.body).toLowerCase().includes(w); }); }).sort(function(a,b) { return rank(b) - rank(a) || (a.order || 999) - (b.order || 999); });
    var results = dlg.body.querySelector('[data-help-results]');
    results.innerHTML = filtered.length ? filtered.map(function(g) {
      return '<details' + (topic === g.id ? ' open' : '') + '><summary><span>' + esc(g.title) + '</span><small>' + esc(g.summary || '') + '</small></summary><div class="r4guide">' + guideHtml(g.body) + '</div></details>';
    }).join('') : '<p>No guides match. Try “phone”, “budget” or “approve”.</p>';
    wireGuide(results, dlg.close);
  }
  api('/api/help?format=web').then(function(r) {
    if (!dlg.scrim.isConnected) return;
    all = r.guides; tours = r.tours; draw('');
    dlg.body.querySelector('[data-tours]').innerHTML = tours.map(function(t) {
      var progress = tourProgress(t.id), done = progress >= t.steps.length;
      return '<article class="r4tour"><div><b>' + esc(t.title) + '</b><p>' + esc(t.description || '') + '</p></div><button class="btn sm" data-tour="' + esc(t.id) + '">' + (done ? 'Replay' : progress ? 'Resume' : 'Start') + '</button>' + (progress && !done ? '<button class="btn xs ghost" data-replay="' + esc(t.id) + '">Start over</button>' : '') + '</article>';
    }).join('');
    dlg.body.querySelectorAll('[data-tour],[data-replay]').forEach(function(b) { b.onclick = function() { var id = b.dataset.tour || b.dataset.replay; var t = tours.find(function(t) { return t.id === id; }); dlg.close(false); startFeatureTour(t, Boolean(b.dataset.replay) || tourProgress(id) >= t.steps.length); }; });
  }).catch(function() { if (dlg.scrim.isConnected) dlg.body.querySelector('[data-help-results]').textContent = 'Guides could not load. Close Help and try again.'; });
  var search = dlg.body.querySelector('[data-help-search]'); search.oninput = function() { draw(search.value); }; search.focus();
}
export function openWhatsNew(release) {
  return (release ? Promise.resolve(release) : api('/api/help/whatsnew')).then(showWhatsNew).catch(function() { toast('Release highlights could not load. Try Help again.'); });
}
function showWhatsNew(r) {
  var dlg = helpDialog('What’s new · Loom ' + r.version);
  dlg.body.innerHTML = r.highlights.map(function(h, i) {
    var fallback = h.show && h.show.web === 'release-notes';
    if (fallback) return '<p><a href="' + esc(r.releaseNotes) + '" target="_blank" rel="noopener noreferrer">Loom ' + esc(r.version) + ' — read the release notes</a></p>';
    return '<article><h3>' + esc(h.title || '') + '</h3><p>' + (h.body ? mdInline(esc(h.body)) : esc(h.text)) + '</p>' + ('<button class="btn sm" data-highlight="' + i + '">Show me</button>') + ' <button class="btn xs ghost" data-highlight-guide="' + i + '">Read guide</button></article>';
  }).join('');
  dlg.body.querySelectorAll('[data-highlight]').forEach(function(b) { b.onclick = function() { var h = r.highlights[Number(b.dataset.highlight)]; dlg.close(false); if (h.show) openSurface(h.show.web); else openHelp(h.topic); }; });
  dlg.body.querySelectorAll('[data-highlight-guide]').forEach(function(b) { b.onclick = function() { var h = r.highlights[Number(b.dataset.highlightGuide)]; dlg.close(false); openHelp(h.guide || h.topic); }; });
  try { localStorage.setItem('loomReleaseSeen', r.version); } catch (e) {}
  return dlg.close;
}
export function checkWhatsNew() {
  return api('/api/help/whatsnew').then(function(r) {
    var previous; try { previous = localStorage.getItem('loomReleaseSeen'); } catch (e) { return; }
    // Existing devices predate release tracking in 2.2; their baseline is 2.1,
    // so running that same version is not an update.
    if (!previous && usedBefore) previous = '2.1.0';
    if (r.highlights.some(function(h) { return h.show && h.show.web === 'release-notes'; }) || (!previous && !usedBefore) || previous === r.version) { localStorage.setItem('loomReleaseSeen', r.version); return; }
    function show() {
      if ((state.demoTourWanted && state.demoTourWanted()) || !openStartupDialog(function(){ return showWhatsNew(r); })) setTimeout(show, 1000);
    }
    show();
  }).catch(function() {});
}

function openInstalledLibrary(kind) {
  var dlg = helpDialog(kind === 'recipes' ? 'Recipes' : 'Fleets');
  dlg.body.textContent = 'Loading…';
  api('/api/' + kind).then(function(r) {
    if (!dlg.scrim.isConnected) return;
    dlg.body.innerHTML = (r[kind] || []).map(function(item) { return '<article><h3>' + esc(item.name) + '</h3>' + (kind === 'recipes' ? '<ol>' + item.steps.map(function(step) { return '<li>' + esc(step.text) + '</li>'; }).join('') + '</ol>' : '<p>Workers: ' + esc(item.spec) + '</p>') + '</article>'; }).join('') || '<p>Nothing installed yet. Open Help → Examples to install one.</p>';
  }).catch(function() { dlg.body.textContent = 'The library could not load. Close it and try again.'; });
}
export function mountExamples(el, openProject, compact) {
  if (compact) {
    var link = document.createElement('button'); link.className = 'btn ghost r4examples-link'; link.textContent = 'Examples and demo scenarios →'; link.onclick = function() { openHelp('examples'); }; el.appendChild(link);
    var home = el.closest('.home') || el, observer = new MutationObserver(function() {
      if (!el.isConnected) { observer.disconnect(); return; }
      var checklist = home.querySelector('#hstart');
      var remaining = checklist && Array.from(checklist.querySelectorAll('.hstep:not(.done)')).some(function(row) { return !row.querySelector('.hopt') && row.querySelector('[data-home]'); });
      if (checklist && (checklist.querySelector('#hrestore') || (checklist.querySelector('.hsteps') && !remaining))) link.hidden = true;
      else link.hidden = false;
    }); observer.observe(home, { childList: true, subtree: true });
    return;
  }
  var box = document.createElement('section'); box.className = 'r4examples'; box.innerHTML = '<p>Install an example, then inspect it before running it.</p><div data-examples>Loading…</div><h3>Offline demo scenarios</h3>' + [
    ['fleet','Run a fleet','Give an orchestrator and two Demo workers a small goal.'], ['review','Run a review','Compare two reviewers on an unsafe empty-list example.'], ['memory','Teach and reuse a memory','Save a release codename and ask another agent to recall it.']
  ].map(function(s) { return '<article><button class="btn sm" data-scenario="' + s[0] + '">' + s[1] + '</button><p>' + s[2] + '</p></article>'; }).join('');
  el.appendChild(box);
  var selected = state.pid || ((state.projects || [])[0] || {}).id || '';
  function load() {
    return api('/api/help/examples' + (selected ? '?project=' + encodeURIComponent(selected) : '')).then(function(r) {
      if (!box.isConnected) return;
      box.querySelector('[data-examples]').innerHTML = r.examples.map(function(e) {
        var label = { recipe: 'recipes', fleet: 'fleets', trigger: 'triggers', prompt: 'saved prompts' }[e.kind];
        return '<article><b>' + esc(e.title) + '</b><p>' + esc(e.description) + '</p>' + (e.kind === 'trigger' ? '<label>Project<select data-example-project>' + (state.projects || []).map(function(p) { return '<option value="' + esc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></label>' : '') + (e.installed ? '<span role="status">Installed — </span><a href="#" data-example-open="' + e.kind + '">Open ' + label + '</a>' : '<button class="btn sm" data-example="' + esc(e.name) + '" data-kind="' + e.kind + '">Install example</button><span role="status"></span>') + '</article>';
      }).join('');
      var project = box.querySelector('[data-example-project]'); if (project) project.onchange = function() { selected = project.value; load(); };
      box.querySelectorAll('[data-example-open]').forEach(function(a) { a.onclick = function(e) { e.preventDefault(); if (activeHelp) activeHelp(false); var target = { recipe: 'recipes', fleet: 'fleets', trigger: 'triggers', prompt: 'prompts' }[a.dataset.exampleOpen]; if (target === 'triggers' && selected) openTriggers(selected); else openSurface(target); }; });
      box.querySelectorAll('[data-example]').forEach(function(b) { b.onclick = function() {
        if (b.dataset.kind === 'trigger' && !selected) { toast('Create or open a project first.'); return; }
        var route = b.dataset.kind === 'trigger' ? '/api/projects/' + encodeURIComponent(selected) + '/examples/' : '/api/help/examples/';
        b.disabled = true;
        api(route + encodeURIComponent(b.dataset.example) + '/install', { method: 'POST', body: '{}' }).then(load).catch(function() { b.nextElementSibling.textContent = 'Could not install. Check your connection and try again.'; b.disabled = false; });
      }; });
    }).catch(function() { box.querySelector('[data-examples]').textContent = 'Examples could not load. Reopen Help to try again.'; });
  }
  load();
  box.querySelectorAll('[data-scenario]').forEach(function(b) { b.onclick = async function() {
    b.disabled = true;
    try {
      var pid = await helpDemoProject();
      var result = await api('/api/projects/' + encodeURIComponent(pid) + '/demo-scenarios/' + b.dataset.scenario, { method: 'POST', body: '{}' });
      var chat = result.chat || (result.review && result.review.chat) || (result.run && result.run.chat);
      if (activeHelp) activeHelp(false);
      if (openProject) openProject(pid); else location.hash = '#p/' + pid + (chat ? '/c/' + chat : '');
      toast('Demo started. Watch its progress in the project.');
    } catch (e) { toast('The demo could not start. Wait for any running demo to finish, then try again.'); }
    finally { b.disabled = false; }
  }; });
}
