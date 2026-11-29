import { undoableDelete, deletionPending, deleteGone } from './delete.js';
import { dialog } from './workspace-r4/panels.js';
import { api } from './connection.js';
import { esc,mdToHtml } from './format.js';
import { state } from './state.js';
import { toast } from './notifications.js';
import { copyText } from './clipboard.js';

const base = pid => '/api/projects/' + encodeURIComponent(pid) + '/teams-r4';
function modal(title){ return dialog(title).body; }
export function openShareChanges(pid, chat){ return openR4Share(pid, chat, 'changes'); }
function error(host, e){ var el = host.querySelector('[data-error]'); if (el) el.textContent = e.message; else toast(e.message); }
export function openR4Share(pid, chat, mode){
  var body = modal(mode === 'pass' ? 'Pass to a teammate' : mode === 'review' ? 'Request review' : 'Share changes'); if (!body) return;
  body.innerHTML = (mode === 'pass' || mode === 'review' ? '<label class="slfield">Teammate<input data-login placeholder="@login" maxlength="40"></label><label class="slfield">Note<textarea data-note maxlength="4000"></textarea></label>' : '<p>Share a snapshot of the current working-tree changes.</p>') +
    '<label class="slfield">Expiry<select data-preset><option value="1h">1 hour</option><option value="1d" selected>1 day</option><option value="7d">7 days</option></select></label><label class="slfield">Passcode (optional)<input type="password" data-passcode maxlength="128"></label><label><input type="checkbox" data-notify> Notify me on first open</label><button class="btn" data-create>' + esc(mode === 'pass' ? 'Pass' : mode === 'review' ? 'Request review' : 'Share changes') + '</button><p role="alert" data-error></p><div data-result></div>';
  body.querySelector('[data-create]').onclick = async function(){
    this.disabled = true;
    try {
      var input = { chat: chat || 'main', preset: body.querySelector('[data-preset]').value, passcode: body.querySelector('[data-passcode]').value, notifyFirstOpen: body.querySelector('[data-notify]').checked };
      if (mode === 'pass' || mode === 'review') { input[mode] = body.querySelector('[data-login]').value; input.note = body.querySelector('[data-note]').value; } else input.changes = true;
      var r = await api(base(pid) + '/shares', { method: 'POST', body: JSON.stringify(input) });
      body.querySelector('[data-result]').innerHTML = '<input readonly aria-label="Share link" value="' + esc(r.url) + '"><button class="btn ghost" data-copy>Copy</button><p>Expires ' + esc(new Date(r.expiresAt).toLocaleString()) + '</p>' + (r.warning ? '<p role="status">' + esc(r.warning) + '</p>' : '');
      body.querySelector('[data-copy]').onclick = function(){ copyText(r.url); };
    } catch (e) { error(body, e); } finally { this.disabled = false; }
  };
}
export function openTeamLibrary(pid){
  var body = modal('Templates and Orchestra recipes'); if (!body) return;
  body.innerHTML = '<p>Team entries travel through .loom/shared in git. Commit and push published files; use git add -f if .loom is ignored.</p><div data-library></div><div data-fill></div><p data-error role="alert"></p>';
  async function load(){
    var results = await Promise.all(['templates', 'recipes'].map(k => api(base(pid) + '/library/' + k)));
    if (!body.isConnected) return;
    body.querySelector('[data-library]').innerHTML = results.map(function(r, i){
      var kind = i ? 'recipes' : 'templates';
      return '<h3>' + esc(i ? 'Orchestra recipes' : 'Prompt templates') + '</h3>' + r.entries.concat(r.personal || []).map(function(e){
        return '<div class="sharing-row"><span>' + esc(e.name) + (e.source === 'team' ? ' <span class="trole">Team</span>' : ' <small>Personal</small>') + '</span>' + (e.source === 'team' ? '<button class="btn ghost" data-use="' + esc(e.name) + '" data-kind="' + esc(kind) + '">' + (i ? 'Run' : 'Use') + '</button>' : '<button class="btn ghost" data-publish="' + esc(e.name) + '" data-kind="' + esc(kind) + '">Publish to repo</button>') + '</div>';
      }).join('') + (r.entries.length || r.personal.length ? '' : '<p>No entries yet.</p>') + r.errors.map(e => '<p role="alert">' + esc(e.name + ': ' + e.error) + '</p>').join('');
    }).join('');
    body.querySelectorAll('[data-publish]').forEach(function(b){ b.onclick = async function(){
      b.disabled = true;
      try { await api(base(pid) + '/library/' + b.dataset.kind + '/' + encodeURIComponent(b.dataset.publish) + '/publish', { method: 'POST', body: '{}' }); await load(); } catch (e) { error(body, e); b.disabled = false; }
    }; });
    body.querySelectorAll('[data-use]').forEach(function(b){ b.onclick = async function(){
      var name = b.dataset.use;
      if (b.dataset.kind === 'recipes') {
        b.disabled = true;
        try { var r = await api(base(pid) + '/library/recipes/' + encodeURIComponent(name) + '/run', { method: 'POST', body: '{}' }); toast('Started ' + name); body.closest('.scrim').querySelector('[data-close]').click(); location.hash = '#p/' + encodeURIComponent(pid) + '/c/' + encodeURIComponent(r.run.chat); } catch (e) { error(body, e); b.disabled = false; }
        return;
      }
      var entry = results[0].entries.find(e => e.name === name), fill = body.querySelector('[data-fill]');
      fill.innerHTML = '<h3>' + esc(name) + '</h3>' + entry.variables.map(v => '<label class="slfield">' + esc(v) + '<input data-variable="' + esc(v) + '"></label>').join('') + '<button class="btn" data-insert>Insert into composer</button>';
      fill.querySelector('[data-insert]').onclick = async function(){
        try {
          var values = Object.create(null); fill.querySelectorAll('[data-variable]').forEach(el => { values[el.dataset.variable] = el.value; });
          var rendered = await api(base(pid) + '/library/templates/' + encodeURIComponent(name) + '/render', { method: 'POST', body: JSON.stringify({ values }) });
          var box = document.getElementById('box');
          if (box && state.pid === pid) { box.value = rendered.text; box.dispatchEvent(new Event('input', { bubbles: true })); body.closest('.scrim').querySelector('[data-close]').click(); box.focus(); }
          else { await copyText(rendered.text); toast('Template copied'); }
        } catch (e) { error(body, e); }
      };
    }; });
  }
  load().catch(e => error(body, e));
}
function standup(host, pid){
  host.innerHTML = '<div class="tchd"><b>Standup</b></div><div class="r4-team-body"><label class="slfield">Project<select data-project>' + (state.projects || []).map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>').join('') + '</select></label><label class="slfield">Since<input data-since value="1d" aria-label="Standup since"></label><div><button class="btn ghost" data-refresh>Refresh</button><button class="btn ghost" data-post="slack" hidden>Post to Slack</button><button class="btn ghost" data-post="discord" hidden>Post to Discord</button><button class="btn ghost" data-library-open>Templates and recipes</button></div><div data-report class="r4-markdown"></div><p data-error role="alert"></p></div>';
  var select = host.querySelector('[data-project]'); if (pid) select.value = pid;
  var busy = false, bridges = {};
  function showBridges(){ host.querySelectorAll('[data-post]').forEach(function(b){ var c = bridges[b.dataset.post]; b.hidden = !(c?.enabled && c.botToken && (b.dataset.post === 'discord' ? c.orchestraChannel || c.channels?.[0] : c.channels?.[0]) && (!c.project || c.project === select.value)); }); }
  api('/api/bridges').then(function(r){ bridges = r; showBridges(); }).catch(function(){});
  async function refresh(post){
    if (busy) return;
    if (!select.value) { host.querySelector('[data-report]').textContent = 'Open a project to build a standup.'; return; }
    busy = true; select.disabled = true; host.querySelectorAll('button').forEach(b => b.disabled = true);
    try {
      host.querySelector('[data-error]').textContent = '';
      var r = await api(base(select.value) + '/standup', { method: 'POST', body: JSON.stringify({ since: host.querySelector('[data-since]').value, ...(post ? { post } : {}) }) });
      if (host.isConnected) host.querySelector('[data-report]').innerHTML = mdToHtml(r.markdown) + (r.posted ? '<p>Posted to ' + esc(r.posted) + '</p>' : '');
    } catch (e) { error(host, e); } finally { busy = false; select.disabled = false; host.querySelectorAll('button').forEach(b => b.disabled = false); }
  }
  host.querySelector('[data-refresh]').onclick = () => refresh(); select.onchange = () => { showBridges(); refresh(); };
  host.querySelectorAll('[data-post]').forEach(b => { b.onclick = () => refresh(b.dataset.post); });
  host.querySelector('[data-library-open]').onclick = () => { if (select.value) openTeamLibrary(select.value); };
  refresh();
}
export function annotationHtml(a){
  return '<aside class="r4-annotation" data-annotation="' + esc(a.id) + '"><b>' + esc(a.name) + '</b>' + (a.verdict ? ' · ' + esc(a.verdict === 'approve' ? 'Approved' : 'Changes requested') : '') + (a.messageId ? ' · message #' + esc(a.messageId) : '') + '<p>' + esc(a.text) + '</p>' + (a.reply ? '<p><b>Owner reply:</b> ' + esc(a.reply) + '</p>' : '') + '<button class="btn ghost" data-reply>Reply</button><button class="btn ghost" data-remove>Remove</button></aside>';
}
export function mountStandup(host, pid){
  if (host.querySelector('[data-standup]')) return;
  var card = document.createElement('details'); card.className = 'tcard'; card.dataset.standup = '';
  card.innerHTML = '<summary class="tchd">Standup</summary><div data-standup-body></div>';
  host.appendChild(card); var loaded = false;
  card.addEventListener('toggle', function(){ if (card.open && !loaded) { loaded = true; standup(card.querySelector('[data-standup-body]'), pid); } });
}
export function registerTeamsR4(){
  var key = '', annotations = [], loading = false, lastLoad = 0, socket = null;
  function inject(){
    if (!state.token || document.querySelector('.guest')) return;
    var pid = state.pid, chat = state.chat || 'main';
    if (state.ws && state.ws !== socket) { socket = state.ws; socket.addEventListener('message', function(e){ try { var f = JSON.parse(e.data); if (f.type === 'share-opened') toast('Share opened: ' + f.title); if (f.type === 'share-annotation') { lastLoad = 0; inject(); } } catch (e) {} }); }
    var feed = document.getElementById('feed');
    if (!pid || !feed || state.tab !== 'thread') return;
    var nextKey = pid + '/' + chat;
    if (key !== nextKey) { key = nextKey; annotations = []; lastLoad = 0; document.querySelectorAll('.r4-annotation').forEach(el => el.remove()); }
    if (!loading && Date.now() - lastLoad > 4000) {
      loading = true; lastLoad = Date.now();
      api(base(pid) + '/annotations/' + encodeURIComponent(chat)).then(r => { if (key !== nextKey) return; annotations = r.annotations; document.querySelectorAll('.r4-annotation').forEach(el => { if (!el.querySelector('textarea') && !el.dataset.pendingDelete) el.remove(); }); render(); }).catch(() => {}).finally(() => { loading = false; });
    }
    render();
    function render(){
      annotations.forEach(a => {
        if (deletionPending('annotation:' + pid + ':' + a.id)) return;
        if (document.querySelector('[data-annotation="' + a.id + '"]')) return;
        var target = a.messageId ? feed.querySelector('.msg[data-id="' + Number(a.messageId) + '"]') : feed;
        if (!target) target = feed;
        var wrap = document.createElement('div'); wrap.innerHTML = annotationHtml(a); var el = wrap.firstElementChild; target.appendChild(el);
        var route = base(pid) + '/annotations/' + encodeURIComponent(a.shareId) + '/' + encodeURIComponent(a.id);
        el.querySelector('[data-remove]').onclick = () => { el.dataset.pendingDelete = '1'; el.hidden = true; undoableDelete('annotation:' + pid + ':' + a.id, 'Annotation removed', async () => { await deleteGone(api(route, { method: 'DELETE', keepalive: true })); annotations = annotations.filter(x => x.id !== a.id); }, () => { el.remove(); render(); lastLoad = 0; inject(); }); };
        el.querySelector('[data-reply]').onclick = () => {
          if (el.querySelector('textarea')) return;
          var input = document.createElement('textarea'); input.maxLength = 4000; input.setAttribute('aria-label', 'Reply to comment'); el.appendChild(input);
          var save = document.createElement('button'); save.className = 'btn'; save.textContent = 'Save reply'; el.appendChild(save);
          save.onclick = async () => { try { await api(route, { method: 'PUT', body: JSON.stringify({ reply: input.value }) }); annotations = annotations.map(row => row.id === a.id ? { ...row, reply: input.value } : row); el.remove(); render(); } catch (e) { toast(e.message); } };
        };
      });
    }
  }
  document.addEventListener('loom:surface', inject);
  inject();
}
