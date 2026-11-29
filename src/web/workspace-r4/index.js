import { mountPhoneNav } from '../r4-phone.js';
import { openLoomPad } from '../statusbar.js';
import { workspaceRead,WORKSPACE_POLL_MS } from "./poll.js";
import { quickSend } from "./quick-send.js";
import { api } from '../connection.js';
import { state } from '../state.js';
import { ICONS } from '../icons.js';
import { isGuest } from '../share-live.js';
import { openInbox,openNotes,openFiles,mountMission } from './panels.js';
import { openLayouts,popChat,installRecentSwitcher,mountOrganisation,reopenLayout } from './workspace.js';
import { applyCustomTheme } from './appearance.js';
import { paneId,inWorkspace } from '../workspace.js';

export function workspaceCommands(){
  return [
    { label: 'Mission control', run: goMission }, { label: 'Needs you', run: openInbox },
    { label: 'Saved layouts', run: openLayouts }, { label: 'Pop chat out', run: popChat },
    { label: 'Connect LoomPad', run: openLoomPad },
    { label: 'Project notes', run: openNotes }, { label: 'Files from this chat', run: openFiles },
  ].map(function(c){ return Object.assign({ icon: ICONS.chat, sub: 'workspace' }, c); });
}
export function loadLayoutCommands(add){ api('/api/workspace').then(function(p){ add(p.layouts.map(function(l){ return { label: 'Open layout ' + l.name, icon: ICONS.chat, sub: 'saved layout', run: function(){ reopenLayout(l); } }; })); }).catch(function(){}); }
var shellDispose = null, homeDispose = null;
function goMission(){ if (state.goHome) state.goHome(); document.querySelector('[data-mission]')?.click(); }
export function disposeHomeWorkspace(){ if (homeDispose) homeDispose(); homeDispose = null; }
export function mountWorkspaceShell(){
  if (shellDispose) shellDispose();
  var nav = document.querySelector('.topnav'), rail = document.querySelector('.railbar'), foot = document.querySelector('.sfoot');
  function button(parent, label, fn, id, icon){ if (!parent) return; var b = document.createElement('button'); b.className = parent === nav ? 'navitem' : 'btn xs'; if (id) b.id = id; b.innerHTML = (icon || ICONS.chat) + (parent === foot ? '' : '<span>' + label + '</span>'); b.title = label; b.setAttribute('aria-label', label); if (parent === foot) b.className = 'iconbtn'; b.onclick = fn; parent.appendChild(b); }
  button(nav, 'Mission control', goMission, 'r4-mission', ICONS.telescope); button(nav, 'Needs you', openInbox, 'r4-inbox', ICONS.bell);
  button(rail, 'Notes', openNotes, 'r4-notes'); button(rail, 'Files', openFiles, 'r4-files');
  button(foot, 'Pop chat out', popChat, 'r4-popout', ICONS.external);
  mountPhoneNav();
  refreshBadge();
  var list = document.getElementById('slist');
  if (list) shellDispose = mountOrganisation(list);
  maybeQuickSend();
}
function hasTurns(){ return (state.projects || []).some(function(p){ return p.turns > 0 || (p.chats || []).some(function(c){ return c.lastReplyId > 0 || c.turns > 0; }); }); }
export function refreshHomeWorkspace(parent){ var details = parent.querySelector('.r4-home-onboarding'); if (details && !details.dataset.chosen && hasTurns()) details.open = false; }
export function mountHomeWorkspace(parent){
  var home = parent.querySelector('.home'); if (!home) return;
  var projects = home.querySelector('#hprojects'), onboarding = home.querySelector('.homegrid');
  if (projects && onboarding) onboarding.before(projects);
  if (onboarding) {
    var reviews = document.createElement('div'); reviews.className = 'homegrid'; projects.before(reviews);
    onboarding.classList.replace('homegrid', 'r4-onboarding-grid');
    onboarding.querySelectorAll('[data-scenario]').forEach(function(b){ b.textContent = ({ fleet: 'Run a team of agents', review: 'Review a change', memory: 'Try project memory' })[b.dataset.scenario] || b.textContent; });
    var details = document.createElement('details'); details.className = 'r4-home-onboarding'; details.innerHTML = '<summary>Get started with Loom</summary>';
    details.open = !hasTurns();
    details.querySelector('summary').onclick = function(){ details.dataset.chosen = '1'; };
    onboarding.before(details); details.appendChild(onboarding);
  }
  var tabs = document.createElement('div'); tabs.className = 'r4-home-tabs';
  tabs.innerHTML = '<button class="btn sm" role="tab" aria-selected="true" data-home>Home</button><button class="btn sm" role="tab" aria-selected="false" data-mission>Mission control</button>';
  var content = document.createElement('section'); content.className = 'r4-home-mission'; content.hidden = true;
  home.prepend(tabs); tabs.after(content); var dispose = null;
  function show(on){ Array.from(home.children).forEach(function(c){ if (c !== tabs && c !== content) c.hidden = on; }); content.hidden = !on; tabs.querySelector('[data-home]').setAttribute('aria-selected', String(!on)); tabs.querySelector('[data-mission]').setAttribute('aria-selected', String(on)); if (dispose) { dispose(); dispose = null; } if (on) dispose = mountMission(content); }
  tabs.querySelector('[data-home]').onclick = function(){ show(false); }; tabs.querySelector('[data-mission]').onclick = function(){ show(true); };
  disposeHomeWorkspace(); homeDispose = function(){ if (dispose) dispose(); };
}
var quickOpened = false;
export function maybeQuickSend(){
  if (!quickOpened && state.token && !isGuest() && /[?&]quick=1(?:&|$)/.test(location.search)) { quickOpened = true; quickSend(); }
}
export function installWorkspaceR4(){
  if (/[?&]popout=1(?:&|$)/.test(location.search)) document.documentElement.classList.add('r4-popout');
  applyCustomTheme(); installRecentSwitcher();
  window.addEventListener('storage', function(e){ if (e.key === 'loomR4Theme') applyCustomTheme(); });
  maybeQuickSend();
  var timer = setInterval(refreshBadge, WORKSPACE_POLL_MS);
  document.addEventListener('visibilitychange', refreshBadge);
  window.addEventListener('pagehide', function(){ clearInterval(timer); document.removeEventListener('visibilitychange', refreshBadge); });
  function menu(item){
    if (!state.token || isGuest()) return;
    if (item === 'r4:layouts') openLayouts();
    if (item === 'r4:mission') goMission();
    if (item === 'r4:inbox') openInbox();
    if (item === 'r4:popout') popChat();
  }
  if (window.loomNative && window.loomNative.onMenu) window.loomNative.onMenu(function(item){ if (inWorkspace()) return; menu(item); });
  window.addEventListener('message', function(e){ if (paneId() && e.source === window.parent && e.origin === location.origin && e.data && e.data.loom === 'command') menu(e.data.item); });
}

var badgeReadAt = 0;
function refreshBadge(){
  if (!state.token || isGuest() || paneId() || document.hidden || !document.getElementById('r4-inbox')) return;
  if (!state.pid && badgeReadAt && Date.now() - badgeReadAt < 30000) return;
  badgeReadAt = Date.now();
  workspaceRead('/api/inbox').then(function(j){ var b = document.getElementById('r4-inbox'); if (b) { b.innerHTML = ICONS.bell + '<span>Needs you' + (j.count ? ' · ' + j.count : '') + '</span>'; b.setAttribute('aria-label', j.count + ' items need you'); } }).catch(function(){});
}
