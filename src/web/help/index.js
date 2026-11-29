import { COMMANDS } from '../commands.js';
import { state } from '../state.js';
import { api } from '../connection.js';
import { ICONS } from '../icons.js';
import { esc } from '../format.js';
import { isGuest } from '../share-live.js';
import { openHelp, checkWhatsNew } from './panel.js';
import { openProviderGuide } from './settings.js';

export function installHelp() {
  if (document.documentElement.dataset.helpInstalled) return;
  document.documentElement.dataset.helpInstalled = '1';
  if (!COMMANDS.some(function(c) { return c.id === 'help'; })) COMMANDS.push({ id: 'help', label: 'Help', keys: '?', icon: ICONS.info, needsProject: false });
  document.addEventListener('keydown', function(e) {
    var target = e.target && e.target.closest ? e.target : document.activeElement;
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || isGuest()) return;
    if (target && target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]')) return;
    if (document.querySelector('.scrim,#tourcard')) return;
    e.preventDefault(); openHelp();
  });
  var checked = false, pending = false;
  function enhance() {
    pending = false;
    if (typeof document === "undefined" || !document || !document.body) return;
    if (isGuest()) return;
    var bar = document.getElementById('statusbar') || document.querySelector('.appbar,.panel > header');
    if (bar && !bar.querySelector('[data-open-help]')) {
      var b = document.createElement('button'); b.className = 'btn xs ghost'; b.dataset.openHelp = '1'; b.setAttribute('aria-label','Help'); b.title = 'Help and guides (?)'; b.innerHTML = ICONS.info; b.onclick = function() { openHelp(undefined, b); }; bar.appendChild(b);
    }
    if (!checked && state.token && (bar || document.querySelector('.home'))) { checked = true; checkWhatsNew(); }
    var setup = document.querySelector('#setnav [data-sec="setup"].on'), pane = document.getElementById('setpane');
    if (setup && pane && !pane.querySelector('[data-provider-guide]')) {
      var heading = Array.from(pane.querySelectorAll('.sgrouph')).find(function(h) { return h.textContent === 'Agents that can take a turn'; });
      if (heading) {
        var row = document.createElement('div'); row.className = 'r4provider-entry';
        var key = document.createElement('button'); key.className = 'btn sm ghost'; key.dataset.providerGuide = '1'; key.textContent = 'Add a model with an API key →'; key.onclick = function() { openProviderGuide(key); };
        row.appendChild(key); heading.after(row);
      }
    }
    var hero = document.querySelector('#threadempty .tesug');
    if (hero && state.pid && hero.dataset.r4project !== state.pid) {
      var pid = state.pid; hero.dataset.r4project = pid;
      api('/api/projects/' + encodeURIComponent(pid) + '/starter-prompts').then(function(r) {
        if (!hero.isConnected || state.pid !== pid) return;
        hero.innerHTML = r.prompts.map(function(p, i) { return '<button class="tesb" data-starter="' + i + '">' + esc(p.text) + '</button>'; }).join('');
        hero.querySelectorAll('[data-starter]').forEach(function(b) { b.onclick = function() { var box = document.getElementById('box'); if (box) { box.value = r.prompts[Number(b.dataset.starter)].text; box.dispatchEvent(new Event('input', { bubbles: true })); box.focus(); } }; });
      }).catch(function() { /* Older daemons keep their existing generic suggestions. */ });
    }
  }
  new MutationObserver(function() { if (!pending) { pending = true; setTimeout(enhance, 0); } }).observe(document.body, { childList: true, subtree: true });
  enhance();
}
