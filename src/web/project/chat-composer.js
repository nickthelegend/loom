import { api } from '../connection.js';
import { copyText } from '../clipboard.js';
import { esc } from '../format.js';
import { toast } from '../notifications.js';
import { openMenu } from '../menus.js';
import { state } from '../state.js';

// The composer captures its own draft writer without reaching through a later chat's DOM.
var draftOwners = new WeakMap();
export function draftOwner(box){ return draftOwners.get(box); }

export function createChatComposer(view) {
  var base = '/api/projects/' + encodeURIComponent(view.pid) + '/chats/' + encodeURIComponent(view.chat);
  var pins = [], expanded = {}, revision = 0, draftLoad, writes = Promise.resolve();
  var initialBox, initialValue;
  var key = 'loomDraft:' + view.pid + ':' + view.chat, metaKey = key + ':state';
  function here(){ return typeof document !== 'undefined' && document && state.pid === view.pid && state.chat === view.chat && document.getElementById('box') === initialBox; }
  function localDraft(){
    try {
      var meta = JSON.parse(localStorage.getItem(metaKey) || 'null');
      var text = localStorage.getItem(key);
      // Older versions stored plain text only. Keep that format readable by them.
      if (text !== null && (!meta || meta.text !== text)) return { text: text, legacy: true };
      return meta;
    } catch (e) { return null; }
  }
  function storeDraft(draft){
    try { localStorage.setItem(key, draft.text); localStorage.setItem(metaKey, JSON.stringify(draft)); } catch (e) {}
  }
  function rememberDraft(text){
    var previous = localDraft();
    var draft = { text: text, at: Math.max(Date.now(), (previous && previous.at || 0) + 1), revision: revision, pending: true };
    storeDraft(draft);
    return draft;
  }
  function loadDraft(){
    if (draftLoad) return draftLoad;
    initialBox = document.getElementById('box'); initialValue = initialBox ? initialBox.value : '';
    if (initialBox) draftOwners.set(initialBox, { saveDraft: saveDraft, rememberDraft: rememberDraft, restoreDraft: restoreDraft });
    draftLoad = api(base + '/draft').then(function(j){
      revision = j.revision;
      var local = localDraft();
      // A pending local write (including an empty sent-message tombstone) is newer
      // than our last server copy. Synced copies use the server's revision clock.
      var keep = local && (local.legacy ? !j.revision || local.text === j.draft : local.pending || local.revision >= j.revision);
      var text = keep ? local.text : j.revision ? j.draft : initialValue;
      if (!keep) storeDraft({ text: text, at: Date.now(), revision: revision, pending: false });
      if (here() && initialBox.value === initialValue) {
        initialBox.value = text;
        view.resize();
        var form = document.getElementById('cform'); if (form) form.classList.toggle('hastext', !!text.trim());
      }
      if (keep && (local.pending || local.legacy) || !j.revision && text) saveDraft(text);
    }).catch(function(){ draftLoad = null; toast('Draft kept on this device. Loom will retry when you edit or reopen this chat.'); });
    return draftLoad;
  }
  function restoreDraft(text){
    var local = localDraft(), newer = local && local.text;
    return saveDraft(newer && newer !== text ? text + '\n\n' + newer : text);
  }
  function saveDraft(text){
    var saved = rememberDraft(text), ready = loadDraft();
    function put(){ return api(base + '/draft', { method: 'PUT', body: JSON.stringify({ draft: text, revision: revision }) }); }
    writes = writes.then(function(){ return ready; }).then(function(){
      return put().catch(function(){
        // Refresh the revision after a failed or uncertain write, then retry once.
        return api(base + '/draft').then(function(j){ revision = j.revision; return put(); });
      }).then(function(j){
        revision = j.revision;
        var latest = localDraft();
        if (latest && latest.at === saved.at) storeDraft({ text: text, at: saved.at, revision: revision, pending: false });
      });
    }).catch(function(){ toast('Draft kept on this device. Loom will retry when you edit or reopen this chat.'); });
    return writes;
  }
  function paintExpanded(){
    if (!here()) return;
    document.querySelectorAll('#feed .tool[data-event-id]').forEach(function(el){
      var id = el.getAttribute('data-event-id');
      if (Object.prototype.hasOwnProperty.call(expanded, id)) el.classList.toggle('open', expanded[id]);
      if (expanded[id]) { var group = el.closest('details.acts'); if (group) group.open = true; }
    });
  }
  function refresh(){
    return Promise.all([api(base + '/pins'), api(base + '/presentation')]).then(function(rows){
      if (!here()) return;
      pins = rows[0].pins || []; expanded = rows[1].expanded || {};
      var host = document.getElementById('chat-pins');
      if (host) {
        host.innerHTML = pins.map(function(e){ return '<button class="btn xs ghost" data-pin="' + Number(e.id) + '" title="Go to pinned message">Pinned · ' + esc(String(e.payload.text || '').slice(0, 100)) + '</button>'; }).join('');
        host.querySelectorAll('[data-pin]').forEach(function(b){ b.onclick = function(){ view.jump(Number(b.getAttribute('data-pin'))); }; });
      }
      var totals = document.getElementById('chat-totals'), t = rows[1];
      if (totals) totals.textContent = '$' + Number(t.costUsd).toFixed(4) + ' · ' + t.tokens + ' tokens · ' + t.turns + ' turns';
      paintExpanded();
    }).catch(function(err){ if (here()) toast(err.message); });
  }
  function toggleTool(id, open){
    expanded[id] = open;
    api(base + '/presentation', { method: 'PUT', body: JSON.stringify({ eventId: id, expanded: open }) }).catch(function(err){ toast(err.message); });
  }
  function messageItems(id){
    return [
      { label: pins.some(function(e){ return e.id === id; }) ? 'Unpin message' : 'Pin message', run: function(){
        api(base + '/pins', { method: pins.some(function(e){ return e.id === id; }) ? 'DELETE' : 'POST', body: JSON.stringify({ eventId: id }) }).then(refresh).catch(function(err){ toast(err.message); });
      } },
      { label: 'Copy as Markdown', run: function(){ api(base + '/markdown?eventId=' + id).then(function(j){ copyText(j.markdown); }).catch(function(err){ toast(err.message); }); } },
      { label: 'Quote reply', run: function(){ api(base + '/markdown?eventId=' + id).then(function(j){
        if (!here()) return;
        var box = document.getElementById('box'); box.value = j.quote + box.value; view.resize(); view.save(); box.focus();
      }).catch(function(err){ toast(err.message); }); } },
    ];
  }
  function bookmarks(){
    api('/api/projects/' + encodeURIComponent(view.pid) + '/bookmarks').then(function(j){
      openMenu(100, 90, [{ head: 'Bookmarks' }].concat(j.bookmarks.map(function(b){
        return { label: b.title + ' · ' + String(b.event.payload.text || '').slice(0, 100), run: function(){
          if (b.chat === view.chat) view.jump(b.event.id);
          else location.hash = '#p/' + encodeURIComponent(view.pid) + '/c/' + encodeURIComponent(b.chat) + '/m/' + b.event.id;
        } };
      }), j.bookmarks.length ? [] : [{ head: 'No bookmarks yet' }]));
    }).catch(function(err){ toast(err.message); });
  }
  function copyChat(){ api(base + '/markdown').then(function(j){ copyText(j.markdown); toast('Chat Markdown copied'); }).catch(function(err){ toast(err.message); }); }
  return { loadDraft, saveDraft, rememberDraft, restoreDraft, refresh, toggleTool, paintExpanded, messageItems, bookmarks, copyChat };
}

/** Named saved prompts use the same library as Prompts; every placeholder gets a field. */
export function useTemplate(name, insert){
  return api('/api/templates').then(function(j){
    var p = j.templates.find(function(t){ return t.title.toLowerCase() === name.toLowerCase() || t.id === name; });
    if (!p) throw new Error('No template named ' + name + '. Save one in Prompts.');
    var scrim = document.createElement('div'); scrim.className = 'scrim';
    scrim.innerHTML = '<form class="modal template-form" role="dialog" aria-label="Template variables"><h3>' + esc(p.title) + '</h3>' +
      p.variables.map(function(v, i){ return '<label class="field">' + esc(v) + '<input name="v' + i + '" required autocomplete="off"></label>'; }).join('') +
      '<button class="btn" type="submit">Use template</button> <button class="btn ghost" type="button" data-cancel>Cancel</button></form>';
    document.body.appendChild(scrim);
    scrim.querySelector('[data-cancel]').onclick = function(){ scrim.remove(); };
    scrim.onclick = function(e){ if (e.target === scrim) scrim.remove(); };
    scrim.onkeydown = function(e){ if (e.key === 'Escape') scrim.remove(); };
    scrim.querySelector('form').onsubmit = function(e){
      e.preventDefault(); var values = {};
      p.variables.forEach(function(v, i){ Object.defineProperty(values, v, { value: scrim.querySelector('[name="v' + i + '"]').value, enumerable: true }); });
      api('/api/templates/' + encodeURIComponent(p.id) + '/render', { method: 'POST', body: JSON.stringify({ values: values }) }).then(function(r){ scrim.remove(); insert(r.text); }).catch(function(err){ toast(err.message); });
    };
    var first = scrim.querySelector('input,button'); if (first) first.focus();
  }).catch(function(err){ toast(err.message); });
}
