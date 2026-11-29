import { api } from '../connection.js';
import { helpDialog, helpDemoProject, openDemoProject, waitForHelpProject } from './panel.js';
import { state } from '../state.js';
import { devMode, setDevMode } from '../mode.js';
import { openTriggers } from '../triggers-ui.js';
import { toast } from '../notifications.js';

var launch;
export function registerWalkthroughEngine(engine) { launch = engine; }
export function tourProgress(id) { try { return Number(localStorage.getItem('loomFeatureTour:' + id) || 0); } catch (e) { return 0; } }
export async function startFeatureTour(tour, replay) {
  if (!launch) return;
  if (!state.pid) {
    var dialog = helpDialog(tour.title + ' tour');
    dialog.body.innerHTML = '<p>Use the offline demo project to try this tour.</p><button class="btn primary" data-tour-demo>Open the demo project</button><p role="status"></p>';
    dialog.body.querySelector('[data-tour-demo]').onclick = async function() {
      this.disabled = true;
      try { dialog.close(false); await openDemoProject(); await startFeatureTour(tour, replay); }
      catch (e) { toast('The demo could not open. Try again from Home.'); }
    };
    return;
  }
  if (document.getElementById('tourcard')) return;
  var index = replay ? 0 : Math.min(tourProgress(tour.id), tour.steps.length - 1);
  var originalFocus = document.activeElement;
  var originalMode = devMode(), changedMode = false, rebuilding;
  function restoreMode() { if (typeof document === 'undefined' || !document) return; if (changedMode) { changedMode = false; setDevMode(originalMode); if (state.rerender) state.rerender(); } }
  var rail = document.querySelector('.dshell'), railWasOpen = rail && rail.classList.contains('railopen');
  function save() { try { localStorage.setItem('loomFeatureTour:' + tour.id, String(index)); } catch (e) {} }
  function goTarget(target) {
    if (target === 'triggers') { openTriggers(state.pid); }
    else if (target === 'review') {
      if (rail) rail.classList.add('railopen');
      if (state.showRail) state.showRail('scm');
    } else {
      if (target === 'orchestra' && !devMode()) {
        changedMode = true;
        var previousShowTab = state.showTab;
        setDevMode(true);
        if (state.rerender) { state.rerender(); rebuilding = waitForHelpProject(state.pid, previousShowTab); }
        toast('Developer mode on — Orchestra lives there');
      }
      if (state.showTab) state.showTab(target);
    }
  }
  function anchor(target) {
    var selector = { orchestra: '.tab[data-tab="orchestra"]', brain: '.tab[data-tab="brain"]', triggers: '.scrim .triggersmodal', review: '.rail' }[target];
    var el = selector && document.querySelector(selector);
    for (var n = el; n && n.nodeType === 1; n = n.parentNode) if (getComputedStyle(n).display === 'none') return '#statusbar';
    if (el && document.documentElement.getBoundingClientRect().width && !el.getBoundingClientRect().width) return '#statusbar';
    return el ? selector : '#statusbar';
  }
  save();
  goTarget(tour.steps[index].target);
  // Switching to Developer mode rebuilds the workspace asynchronously.
  if (rebuilding || !state.showTab) {
    try { await (rebuilding || waitForHelpProject(state.pid)); }
    catch (e) { restoreMode(); toast('The project could not open. Start the tour again from Help.'); return; }
  }
  goTarget(tour.steps[index].target);
  var steps = tour.steps.slice(index).map(function(s) { return { get sel() { return anchor(s.target); }, title: s.title, body: s.body }; });
  launch({ steps: steps, label: tour.title, offset: index });
  var card = document.getElementById('tourcard');
  if (!card) { restoreMode(); return; }
  card.addEventListener('click', function(e) {
    if (e.target.closest('#tournext')) {
      index++; save();
      if (tour.steps[index]) goTarget(tour.steps[index].target);
    }
  }, true);
  function enhance() {
    if (!card.isConnected) {
      observer.disconnect();
      restoreMode();
      if (rail && !railWasOpen) rail.classList.remove('railopen');
      if (originalFocus && originalFocus.isConnected) originalFocus.focus();
      return;
    }
    var action = card.querySelector('[data-tour-action]');
    var current = tour.steps[index];
    var next = card.querySelector('#tournext'), label = index === tour.steps.length - 1 ? 'Done' : 'Next';
    if (next && next.textContent !== label) next.textContent = label;
    if (action && (!current || !current.scenario)) action.remove();
    if (current && current.scenario && !action) {
      var run = document.createElement('button'); run.className = 'btn primary'; run.dataset.tourAction = current.scenario;
      run.textContent = current.title;
      run.onclick = async function() {
        run.disabled = true;
        try {
          var pid = await helpDemoProject();
          var route = current.scenario === 'triggers' ? '/examples/daily-review/install' : '/demo-scenarios/' + current.scenario;
          var result = await api('/api/projects/' + encodeURIComponent(pid) + route, { method: 'POST', body: '{}' });
          var triggerClose = document.querySelector('.triggersmodal #trx'); if (triggerClose) triggerClose.click();
          card.querySelector('#tourskip').click();
          index = tour.steps.length; save(); restoreMode();
          await openDemoProject(pid);
          if (current.scenario === 'triggers') openTriggers(pid);
          else { var chat = result.chat || (result.review && result.review.chat) || (result.run && result.run.chat); if (chat) location.hash = '#p/' + pid + '/c/' + chat; }
          toast(current.scenario === 'triggers' ? 'Disabled schedule installed. Review it in Triggers.' : 'Demo started. Inspect the result in the project.');
        } catch (e) { run.disabled = false; toast('The demo could not start. Wait for running demo work to finish, then try again.'); }
      };
      var row = document.createElement('div'); row.className = 'r4tour-action'; row.appendChild(run);
      card.querySelector('.toura').before(row);
    }
    if (!card.querySelector('[data-show-feature]')) {
      var b = document.createElement('button'); b.className = 'btn xs outline'; b.dataset.showFeature = '1'; b.textContent = 'Show me';
      b.onclick = function() { if (tour.steps[index]) goTarget(tour.steps[index].target); };
      card.querySelector('.toura').prepend(b);
    }
  }
  var observer = new MutationObserver(enhance); observer.observe(document.body, { childList: true, subtree: true }); enhance();
}
