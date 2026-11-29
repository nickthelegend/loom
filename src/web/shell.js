/** Browser shell module. See README.md for ownership and startup. */
import { openSessions } from './agents-r4.js';
import { recordChat } from "./workspace-r4/workspace.js";
import { mountWorkspaceShell,mountHomeWorkspace,disposeHomeWorkspace,refreshHomeWorkspace } from "./workspace-r4/index.js";

import { publishSelection,saveTab } from './session.js';
import { devMode } from './mode.js';
import { agentGlyph,agentLabel,brandMark } from './agents.js';
import { copyText } from './clipboard.js';
import { api,clearTimers,logout } from './connection.js';
import { esc,highlight,hue,money } from './format.js';
import { ICONS,LOADER } from './icons.js';
import { applyRail,applyWidths,cssPx,makeResizer,railOpen,shellEl,toggleRail } from './layout.js';
import { openMenu } from './menus.js';
import { onlineRunners,runnerName } from './team.js';
import { askConfirm,askText,devicePref,isUnread,setDevicePref,toast } from './notifications.js';
import { openPalette } from './palette.js';
import { renderProject } from './project.js';
import { openProjectModal,openProjectSettings,openSetupModal } from './settings.js';
import { SETUP_SEEN_KEY,root,state } from './state.js';
import { needsYou,drawStatusbar,loadGithub,loadLoomPad,loadUpdate } from './statusbar.js';
import { openTaskModal } from './tasks.js';
import { THEME_BTN,bindTheme } from './theme.js';
import { emptyArt } from './transcript.js';
import { TRY_BTN, bindTryDemo } from './try-demo.js';
import { renderHome } from './welcome.js';
import { openImportChats } from './import-chats.js';
import { shortModel } from './permissions.js';
import { openSharing, projectPresenceHtml } from './sharing.js';
import { openShareLive } from './share-live.js';
import { openTriggers } from './triggers-ui.js';


  // ---- router ----------------------------------------------------------
  // The workspace on anything with a mouse, at any width: narrowing a desktop
  // window used to swap in the phone layout and take the sidebar, the tabs and
  // the panels away. The single column is for touch phones only.
  var mq = window.matchMedia("(min-width:900px), (hover:hover) and (pointer:fine)");

  function isDesktop(){ return mq.matches; }

  function clearShell(){ if (state.shellTimer) { clearInterval(state.shellTimer); state.shellTimer = null; } }


  // Desktop workspace: projects/agents rail + tabbed pane + source-control rail.
  function renderShell(){
    clearTimers();
    clearShell();
    var m = location.hash.match(/^#p\/(.+)$/);
    // No project in the URL: reopen the one you were last in, not the first.
    // #home is Home (#403): no project open, and nothing auto-opens one while it's up.
    var home = location.hash === "#home";
    var cur = m ? m[1] : home ? null : (function(){ try { return localStorage.getItem("loomProject"); } catch (e) { return null; } })();
    // The project the URL asked for, kept separately from the one on screen so
    // a deep link that loses the race with the first /api/projects can still be
    // honoured when it arrives. select() clears it — see refresh().
    var wanted = cur;
    root.innerHTML =
      '<div class="dshell">' +
      '<aside class="sidebar">' +
        '<div class="shead"><span class="wordmark">lo<b>om</b></span></div>' +
        '<div class="topnav"><button class="navitem" id="navhome">' + ICONS.spark + "Home</button>" +
        '<button class="navitem" id="newtask">' + ICONS.tasks + "New task<span class=\"kbd\">N</span></button>" +
        '<button class="navitem" id="newproj">' + ICONS.folderPlus + "New project<span class=\"kbd\">P</span></button></div>" +
        '<div class="snav">' + ICONS.search + '<input id="sfilter" placeholder="Search" autocomplete="off" spellcheck="false">' +
          '<button class="snkbd" id="palettebtn" type="button" title="Search everything (\u2318K)" aria-label="open command palette">\u2318K</button></div>' +
        '<div class="stitle">projects<button id="addproj" class="iconbtn" title="new project" aria-label="new project">' + ICONS.plus + "</button></div>" +
        '<div class="slist" id="slist">' + LOADER + "</div>" +
        '<div class="sfoot">' +
        '<a class="iconbtn" title="Loom on GitHub" href="https://github.com/nickthelegend/loom" target="_blank" rel="noreferrer">' + ICONS.help + "</a>" +
        '<button id="setupbtn" class="iconbtn" title="Settings" aria-label="settings">' + ICONS.gear + "</button>" +
        '<span class="spacer"></span>' +
        THEME_BTN +
        '<button id="unpair" class="iconbtn" title="unpair this device">' + ICONS.unpair + "</button></div>" +
        '<div class="rz rz-sidebar" id="rz-sidebar" title="drag to resize"></div>' +
      "</aside>" +
      '<section class="dmain" id="dmain"></section>' +
      '<aside class="rail">' +
        '<div class="rz rz-rail" id="rz-rail" title="drag to resize"></div>' +
        '<div class="railbar">' +
          '<button class="iconbtn rvbtn" data-view="explorer" title="Explorer">' + ICONS.files + "</button>" +
          '<button class="iconbtn rvbtn" data-view="search" title="Search">' + ICONS.search + "</button>" +
          '<button class="iconbtn rvbtn" data-view="scm" title="Source Control">' + ICONS.branch + "</button>" +
          '<button class="iconbtn rvbtn" data-view="tasks" title="Agents" aria-label="Agents">' + ICONS.agents + "</button>" +
          '<button class="iconbtn rvbtn" data-view="outline" title="Outline: your prompts in this chat" aria-label="Outline">' + ICONS.clipboard + "</button>" +
          '<span class="spacer"></span>' +
          '<button id="railrefresh" class="iconbtn" title="refresh">' + ICONS.refresh + "</button>" +
          // No second panel toggle. #railbtn in the tab strip is the one control
          // and it works both ways; this one wore the same icon a few inches
          // away and could only ever close — two buttons for one job, and you
          // had to learn which was which.
        "</div>" +
        '<div class="rhead" id="railtitle"><span class="b">Explorer</span></div>' +
        '<div class="rbody" id="railbody"><div class="rempty">select a project</div></div></aside>' +
      '<div class="statusbar" id="statusbar"></div>' +
      "</div>";
    document.getElementById("unpair").onclick = logout;
    document.getElementById("setupbtn").onclick = openSetupModal;
    // First run: show it rather than wait to be found. Someone who has just
    // paired has no agents set up and no reason to guess that the small icon in
    // the sidebar foot is where that happens — and Loom with nothing to drive
    // is a window with nothing in it. Once only; the button is always there.
    try {
      // ...unless this window was opened to walk through the demo, which ends at Setup anyway.
      if (!localStorage.getItem(SETUP_SEEN_KEY) && !(state.demoTourWanted && state.demoTourWanted())) {
        localStorage.setItem(SETUP_SEEN_KEY, "1");
        setTimeout(function(){ openSetupModal(true); }, 400);
      }
    } catch (e) {
      // private mode, no storage — the button still works
    }
    // The toggle lives in the shell's foot now, so bind it here — renderProject
    // also calls bindTheme, but it never runs when no project is selected.
    bindTheme();
    document.getElementById("newtask").onclick = function(){ openTaskModal(cur); };
    function goHome(){
      clearTimers(); disposeHomeWorkspace();
      state.pid = null; state.project = null; state.chat = null; state.git = null;
      state.drawRail = null; state.refreshExplorer = null; state.composer = null; state.showTab = null;
      document.querySelector('.dshell')?.classList.add('home-active');
      document.querySelector('.dshell')?.classList.remove('railopen');
      document.getElementById('railbody').textContent = '';
      document.title = 'Loom';
      home = true; cur = null; homeView = null;
      if (location.hash !== "#home") history.replaceState(null, "", "#home");
      drawList(); drawEmpty(); drawStatusbar();
    }
    state.goHome = goHome;
    document.getElementById("navhome").onclick = goHome;
    if (!state.railView) state.railView = localStorage.getItem("loomRailView") || "explorer";
    applyWidths();
    makeResizer("rz-sidebar", {
      get: function(){ return cssPx(shellEl(), "--sbw", 264); },
      set: function(w){ shellEl().style.setProperty("--sbw", w + "px"); },
      min: 200, max: function(){ return Math.min(520, window.innerWidth - 480); },
      def: 264, key: "loomSbW",
    });
    makeResizer("rz-rail", {
      get: function(){ return cssPx(shellEl(), "--railw", 304); },
      set: function(w){ shellEl().style.setProperty("--railw", w + "px"); },
      min: 220, max: function(){ return Math.min(620, window.innerWidth - 520); },
      def: 304, key: "loomRailW", invert: true,
    });
    Array.prototype.forEach.call(document.querySelectorAll(".railbar .rvbtn"), function(b){
      b.onclick = function(){
        state.railView = b.getAttribute("data-view");
        localStorage.setItem("loomRailView", state.railView);
        if (!railOpen()) toggleRail();
        if (state.drawRail) state.drawRail();
      };
    });
    applyRail();
    var filter = "";
    // The box narrows the project list instantly — that's a local filter over
    // names you already have — and a beat later searches inside the open
    // project's conversations. Two speeds on purpose: the list must not lag
    // your typing, and the search must not fire a request per keystroke.
    var chatTo;
    document.getElementById("sfilter").oninput = function(){
      filter = (this.value || "").trim().toLowerCase();
      drawList();
      clearTimeout(chatTo);
      chatTo = setTimeout(runChatSearch, 260);
    };
    document.getElementById("sfilter").onkeydown = function(e){
      if (e.key === "Escape") {
        this.value = ""; filter = ""; state.chatHits = null; drawList();
      }
    };
    document.getElementById("addproj").onclick = function(){ var b = this.getBoundingClientRect(); openMenu(b.left, b.bottom, [
      { label: 'New project', icon: ICONS.plus, run: openProjectModal },
      { label: 'Organise projects', icon: ICONS.gear, run: function(){ state.organiseProjects?.(); } }
    ]); };
    document.getElementById("newproj").onclick = openProjectModal;
    var pbtn = document.getElementById("palettebtn");
    if (pbtn) pbtn.onclick = function(ev){ ev.preventDefault(); openPalette(); };
    state.refreshProjects = refresh;
    document.getElementById("railrefresh").onclick = function(){
      // refresh whichever view is showing: Explorer re-reads the file tree,
      // the others re-read the working tree / project state.
      if (state.refreshExplorer && state.railView === "explorer") { state.refreshExplorer(); return; }
      state.tree = null;
      // Source control draws from git status, not the tree: drop it and drawScm fetches it again
      if (state.railView === "scm") state.git = null;
      if (state.drawRail) state.drawRail();
      api("/api/projects/" + (cur || "") + "/tree").then(function(j){
        state.tree = j.tree || {};
        if (state.drawRail) state.drawRail();
      }).catch(function(err){ toast(err.message); });
      refresh();
    };
    var dmain = document.getElementById("dmain");
    var homeView = null;
    mountWorkspaceShell();
    function drawEmpty(){
      // Home (#403): Get started, the demo, Loom for agents, your projects, who's winning
      if (homeView && dmain.querySelector(".home")) { homeView.refreshProjects(); refreshHomeWorkspace(dmain); return; }
      document.querySelector('.dshell')?.classList.add('home-active');
      homeView = renderHome(dmain, { openProject: function(id){ select(id); } });
      mountHomeWorkspace(dmain);
    }
    /**
     * Search the open project's conversations.
     *
     * Scoped to the open project: that's the thread you remember, and searching
     * every project's log on every keystroke is a different feature with a
     * different cost. Two characters minimum — one letter matches everything
     * and answers nothing.
     */
    function runChatSearch(){
      var q = (filter || "").trim();
      if (!cur || q.length < 2) {
        if (state.chatHits) { state.chatHits = null; drawList(); }
        return;
      }
      api("/api/projects/" + cur + "/chats/search?q=" + encodeURIComponent(q))
        .then(function(j){
          state.chatHits = { q: q, hits: j.hits || [], truncated: !!j.truncated };
          drawList();
        })
        .catch(function(){ /* the list still filters; a failed search shouldn't blank it */ });
    }

    /**
     * Matching messages, appended under whatever the list showed.
     *
     * Both paths call this — the one with projects and the one without —
     * because "no project called that" is usually the start of a search, not
     * the end of one.
     */
    function drawChatHits(el){
      var ch = state.chatHits;
      if (!ch || !ch.q || (filter || "").trim() !== ch.q) return;
      el.innerHTML += '<div class="stitle">in this conversation' +
        (ch.hits.length ? '<span class="cnt">' + ch.hits.length + (ch.truncated ? "+" : "") + "</span>" : "") +
        "</div>";
      el.innerHTML += ch.hits.length
        ? ch.hits.map(function(h){
            var who = h.agentId || "you";
            return '<div class="chit" data-hit-chat="' + esc(h.chat) + '" data-hit-id="' + h.eventId + '"' +
              ' title="open this message in ' + esc(h.chat) + '">' +
              '<span class="cw">' + esc(who) + "</span>" +
              '<span class="cs">' + highlight(h.snippet, ch.q) + "</span></div>";
          }).join("")
        : '<div class="rempty" style="padding:8px 10px">nothing in this project’s messages either</div>';
      Array.prototype.forEach.call(el.querySelectorAll("[data-hit-chat]"), function(row){
        row.onclick = function(){ setChat(cur, row.getAttribute("data-hit-chat")); };
      });
    }

    // Which projects are expanded, remembered across reloads. Absent from the
    // map means "follow selection" — the current project opens on its own, so a
    // fresh user needs no clicks, and only an explicit toggle is persisted.
    function projOpenMap(){
      try { return JSON.parse(localStorage.getItem("loomProjOpen") || "{}"); } catch (e) { return {}; }
    }
    function isProjOpen(id, sel){
      var m = projOpenMap();
      return Object.prototype.hasOwnProperty.call(m, id) ? !!m[id] : !!sel;
    }
    function toggleProj(id, sel){
      var m = projOpenMap();
      var now = Object.prototype.hasOwnProperty.call(m, id) ? !!m[id] : !!sel;
      m[id] = !now;
      localStorage.setItem("loomProjOpen", JSON.stringify(m));
    }

    function drawList(){
      var el = document.getElementById("slist"); if (!el) return;
      if (!state.projects.length) {
        el._drawn = null;
        el.innerHTML = '<div class="sys" style="padding:24px 8px;line-height:1.7">no projects yet<br><span style="opacity:.75">run <b class="mono" style="font-weight:500">loom init</b></span><div style="margin-top:10px">' + TRY_BTN + "</div></div>";
        bindTryDemo(el);
        return;
      }
      var shown = !filter ? state.projects : state.projects.filter(function(p){
        if (String(p.name || "").toLowerCase().indexOf(filter) >= 0) return true;
        return (p.agents || []).some(function(a){ return String(a.id).toLowerCase().indexOf(filter) >= 0; });
      });
      if (!shown.length) {
        // No project by that name is not the end of the search — it is usually the
        // start of one. The early return here meant the chat hits below never
        // rendered in the exact case you were searching for a message rather than
        // a project, which is the common case.
        el._drawn = null;
        el.innerHTML = '<div class="sys" style="padding:16px 8px">no project called “' + esc(filter) + '”</div>';
        drawChatHits(el);
        return;
      }
      var listHtml = shown.map(function(p){
        var r = p.route, act = r && (r.status === "running" || r.status === "waiting_human");
        var adapters = (p.agents || []).filter(function(a){ return a.tier === "adapter"; });
        var sel = p.id === cur;
        var open = isProjOpen(p.id, sel);
        var gh = hue(p.id + p.name);
        var rows = '<div class="srow' + (sel ? " sel" : "") + '" data-id="' + esc(p.id) + '">' +
          '<div class="n">' +
          '<button class="scaret' + (open ? " open" : "") + '" data-caret="' + esc(p.id) + '" aria-label="' + (open ? "collapse " : "expand ") + esc(p.name) + '" aria-expanded="' + (open ? "true" : "false") + '">' + ICONS.chevron + "</button>" +
          '<span class="pglyph' + (needsYou(p) ? " hot" : "") + '" style="background:color-mix(in srgb, hsl(' + gh + ',60%,50%) 20%, transparent);color:hsl(' + gh + ',60%,var(--agent-l))">' + esc((p.name || "?").slice(0, 1).toUpperCase()) + '</span><span class="nm">' + esc(p.name) + "</span>" + projectPresenceHtml(p.presence) +
          // The gear takes the trailing slot, so the count needs its own
          // margin-left:auto — .cnt's rule loses to the badge's inline style.
          (act ? '<span class="badge live" style="margin-left:auto">' + (r.current + 1) + "/" + r.steps.length + "</span>" : '<span class="cnt" style="margin-left:auto">' + adapters.length + "</span>") +
          '<button class="psetbtn" data-pset="' + esc(p.id) + '" title="project settings" aria-label="settings for ' + esc(p.name) + '">' + ICONS.gear + "</button></div>" +
          (p.error
            ? '<div class="m merr">' + ICONS.alert + (p.missing ? "folder missing" : "needs loom init") + "</div></div>"
            // Simple mode says working or idle; the baton and the spend are Developer mode's words
            : devMode() ? '<div class="m">baton ' + esc(p.holder || "—") + (p.costUsd > 0 ? " · " + money(p.costUsd) : "") + (needsYou(p) ? " · needs you" : "") + "</div></div>"
              : '<div class="m">' + (needsYou(p) ? '<span class="mwork">needs you</span>' : (p.agents || []).some(function(a){ return a.busy; }) || (p.activity || []).length ? '<span class="mwork">working</span>' : "idle") + "</div></div>");
        if (open && !p.error) {
          // A project holds conversations. The agents that work them live in
          // the rail's roster — they belong to the project, not to one chat.
          var chats = (p.chats || [{ id: "main", title: "Main", createdAt: 0 }]).slice();
          // Main first, then newest first; past a handful the older threads
          // fold behind a "show more" row — an afternoon of orchestra runs
          // otherwise buries the sidebar in t1/t2/t3 rows. The open thread is
          // always shown, wherever it falls.
          var here = currentChat(), SHOW = 8;
          var mainC = chats.filter(function(c){ return c.id === "main"; });
          var archOpen = !!(state.chatsArchived && state.chatsArchived[p.id]);
          var archived = chats.filter(function(c){ return c.id !== "main" && c.archived; });
          var rest = chats.filter(function(c){ return c.id !== "main" && (!c.archived || archOpen || (sel && c.id === here)); }).sort(function(a, b){
            // pinned threads first, then newest first
            return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.createdAt || 0) - (a.createdAt || 0);
          });
          // Filed threads live under their folder; with "group by agent" on,
          // the loose ones gather under whoever answers them. Groups are never
          // cut by "show older" — you folded them yourself if they're long.
          var byAgent = devicePref("chatsByAgent", false);
          var groups = [], gIndex = {};
          var byIdG = {}; (p.agents || []).forEach(function(a){ byIdG[a.id] = a; });
          // A run, race, crew or import made these threads: they fold under it
          // (ChatInfo.group, from the daemon) — an afternoon of orchestra runs
          // is a handful of rows, not fifty.
          var runs = [], rIndex = {};
          rest = rest.filter(function(c){
            if (c.folder || !c.group || c.pinned) return true;
            var gk = "g:" + c.group.kind + ":" + c.group.id;
            if (!rIndex[gk]) { rIndex[gk] = { key: gk, run: c.group, name: c.group.title, chats: [], newest: 0 }; runs.push(rIndex[gk]); }
            rIndex[gk].chats.push(c);
            rIndex[gk].newest = Math.max(rIndex[gk].newest, c.createdAt || 0, c.group.at || 0);
            return false;
          });
          runs.sort(function(a, b){ return b.newest - a.newest; });
          rest = rest.filter(function(c){
            var key = c.folder ? "f:" + c.folder : byAgent ? "a:" + (c.agentId || "") : "";
            if (!key) return true;
            if (!gIndex[key]) {
              gIndex[key] = { key: key, folder: !!c.folder, name: c.folder || (c.agentId ? (byIdG[c.agentId] ? agentLabel(byIdG[c.agentId].kind, c.agentId) : c.agentId) : "Follows the baton"), agentId: c.folder ? "" : c.agentId || "", chats: [] };
              groups.push(gIndex[key]);
            }
            gIndex[key].chats.push(c);
            return false;
          });
          groups.sort(function(a, b){ return (b.folder ? 1 : 0) - (a.folder ? 1 : 0) || (a.folder || a.agentId ? 0 : 1) - (b.folder || b.agentId ? 0 : 1) || a.name.localeCompare(b.name); });
          var moreOpen = !!(state.chatsMore && state.chatsMore[p.id]);
          var older = moreOpen ? 0 : Math.max(0, rest.length - SHOW);
          var visible = moreOpen ? rest : rest.slice(0, SHOW).concat(rest.slice(SHOW).filter(function(c){ return (sel && c.id === here) || c.pinned; }));
          if (!moreOpen && sel && rest.slice(SHOW).some(function(c){ return c.id === here; })) older--;
          var byId = {}; (p.agents || []).forEach(function(a){ byId[a.id] = a; });
          var chatRowHtml = function(c){
            var curC = c.id === currentChat();
            return '<div class="crow' + (curC ? " cur" : "") + '" data-p="' + esc(p.id) +
              '" data-chat="' + esc(c.id) + '"' + (curC ? ' data-current="true"' : "") + ">" +
              '<span class="ci">' + (c.pinned ? ICONS.pin : c.archived ? ICONS.archive : ICONS.chat) + "</span>" +
              '<span class="cnm">' + esc(c.title) + "</span>" +
              (!curC && isUnread(p.id, c) ? '<span class="udot" title="new replies since you last looked" aria-label="unread"></span>' : "") +
              // Is it working, did it finish, did it fail — from the run's
              // own task rows, so this is a fact Loom already had rather than
              // a guess. A thread that never ran shows nothing at all.
              chatStatusMark(p, c.id) +
              // Who answers here, when the thread has an opinion — so the
              // shape of what's running is readable without opening anything.
              (c.agentId
                ? '<span class="cwho" title="' + esc(c.agentId + (c.model ? " · " + c.model : "")) + '">' +
                  esc(c.model ? c.model.split("/").pop() : byId[c.agentId] ? agentLabel(byId[c.agentId].kind, c.agentId) : c.agentId) + "</span>"
                : "") +
              (c.id === "main"
                ? ""
                : '<button class="cx iconbtn" data-delchat="' + esc(c.id) +
                  '" title="forget this chat" aria-label="forget chat ' + esc(c.title) + '">' + ICONS.x + "</button>") +
              "</div>";
          };
          rows += mainC.map(chatRowHtml).join("");
          groups.forEach(function(g){
            var fkey = p.id + "|" + g.key, shut = foldShut(fkey);
            var unread = g.chats.some(function(c){ return c.id !== currentChat() && isUnread(p.id, c); });
            rows += '<div class="crow fold' + (shut ? "" : " open") + '" data-fold="' + esc(fkey) + '"' + (g.folder ? ' data-folder="' + esc(g.name) + '" data-p="' + esc(p.id) + '"' : "") + ' role="button" aria-expanded="' + (shut ? "false" : "true") + '">' +
              '<span class="ci fcar">' + ICONS.chevron + "</span>" +
              (g.folder ? '<span class="ci">' + ICONS.folder + "</span>" : '<span class="ci fg">' + (g.agentId ? agentGlyph((byId[g.agentId] || {}).kind, g.agentId) : ICONS.agents) + "</span>") +
              '<span class="cnm">' + esc(g.name) + "</span>" +
              (shut && unread ? '<span class="udot" aria-label="unread inside"></span>' : "") +
              '<span class="fcnt">' + g.chats.length + "</span></div>";
            rows += g.chats.filter(function(c){ return !shut || (sel && c.id === here); }).map(function(c){ return chatRowHtml(c).replace('class="crow', 'class="crow infold'); }).join("");
          });
          var RUNS_SHOW = 6, runsOpen = !!(state.runsMore && state.runsMore[p.id]);
          runs.forEach(function(g, ri){
            var hasHere = sel && g.chats.some(function(c){ return c.id === here; });
            if (!runsOpen && ri >= RUNS_SHOW && !hasHere) return;
            var live = /^(running|planning|starting|reviewing|waiting_human|awaiting_approval)$/.test(g.run.status || "");
            var fkey = p.id + "|" + g.key, shut = foldShut(fkey, !(live || hasHere));
            var unread = g.chats.some(function(c){ return c.id !== currentChat() && isUnread(p.id, c); });
            var st = g.run.status || "";
            var dot = /^(running|planning|starting|reviewing)$/.test(st) ? '<span class="cstat run" title="running"></span>'
              : /^(waiting_human|awaiting_approval)$/.test(st) ? '<span class="cstat wait" title="waiting on you"></span>'
              : st === "completed" ? '<span class="cstat done" title="finished"></span>'
              : /^(failed|aborted|stopped|interrupted)$/.test(st) ? '<span class="cstat bad" title="' + esc(st) + '"></span>' : "";
            var icon = g.run.kind === "crew" ? ICONS.team : g.run.kind === "import" ? ICONS.download : ICONS.orchestra;
            var kindWord = g.run.kind === "race" ? "Race" : g.run.kind === "crew" ? "Crew" : g.run.kind === "import" ? "" : "Orchestra";
            rows += '<div class="crow fold run' + (shut ? "" : " open") + '" data-fold="' + esc(fkey) + '" data-runfold="' + esc(g.key) + '" data-p="' + esc(p.id) + '" role="button" aria-expanded="' + (shut ? "false" : "true") + '" title="' + esc((kindWord ? kindWord + " \u00b7 " : "") + g.name) + '">' +
              '<span class="ci fcar">' + ICONS.chevron + "</span>" +
              '<span class="ci fg">' + icon + "</span>" +
              '<span class="cnm">' + esc(g.name) + "</span>" +
              (shut && unread ? '<span class="udot" aria-label="unread inside"></span>' : "") + dot +
              '<span class="fcnt">' + g.chats.length + "</span></div>";
            rows += g.chats.filter(function(c){ return !shut || (sel && c.id === here); }).map(function(c){ return chatRowHtml(c).replace('class="crow', 'class="crow infold'); }).join("");
          });
          if (runs.length > RUNS_SHOW) {
            rows += '<div class="crow more" data-runsmore="' + esc(p.id) + '"><span class="ci">' + ICONS.dots + '</span><span class="cnm">' +
              (runsOpen ? "Show fewer runs" : "Show " + (runs.length - RUNS_SHOW) + " older runs") + "</span></div>";
          }
          rows += visible.map(chatRowHtml).join("");
          if (older > 0 || moreOpen && rest.length > SHOW) {
            rows += '<div class="crow more" data-chatsmore="' + esc(p.id) + '"><span class="ci">' + ICONS.dots + '</span><span class="cnm">' +
              (moreOpen ? "Show fewer" : "Show " + older + " older") + "</span></div>";
          }
          if (archived.length) {
            rows += '<div class="crow more" data-chatsarch="' + esc(p.id) + '"><span class="ci">' + ICONS.archive + '</span><span class="cnm">' +
              (archOpen ? "Hide archived" : "Archived · " + archived.length) + "</span></div>";
          }
          rows += '<div class="crow add" data-newchat="' + esc(p.id) + '">' +
            '<span class="ci">' + ICONS.plus + '</span><span class="cnm">New chat</span></div>' +
            // chats you had with Claude Code, Codex or OpenCode in this folder, outside Loom
            '<div class="crow add" data-importchats="' + esc(p.id) + '">' +
            '<span class="ci">' + ICONS.download + '</span><span class="cnm">Import chats\u2026</span></div>';
        }
        return '<div class="sgroup">' + rows + "</div>";
      }).join("");
      // The list is redrawn on every poll; rebuilding identical rows threw
      // away hover and focus under the pointer every five seconds (and made
      // a click on a row land on a node that no longer existed).
      if (!filter && el._drawn === listHtml) return;
      el._drawn = filter ? null : listHtml;
      el.innerHTML = listHtml;

      drawChatHits(el);

      Array.prototype.forEach.call(el.querySelectorAll("[data-chatsarch]"), function(row){
        row.onclick = function(ev){
          ev.stopPropagation();
          var id = row.getAttribute("data-chatsarch");
          state.chatsArchived = state.chatsArchived || {};
          state.chatsArchived[id] = !state.chatsArchived[id];
          drawList();
        };
      });
      Array.prototype.forEach.call(el.querySelectorAll("[data-runsmore]"), function(row){
        row.onclick = function(ev){
          ev.stopPropagation();
          var id = row.getAttribute("data-runsmore");
          state.runsMore = state.runsMore || {};
          state.runsMore[id] = !state.runsMore[id];
          drawList();
        };
      });
      Array.prototype.forEach.call(el.querySelectorAll("[data-runfold]"), function(row){
        row.oncontextmenu = function(ev){
          ev.preventDefault(); ev.stopPropagation();
          var pid = row.getAttribute("data-p"), gk = row.getAttribute("data-runfold");
          var proj = (state.projects || []).filter(function(q){ return q.id === pid; })[0];
          var mine = ((proj && proj.chats) || []).filter(function(c){ return c.group && "g:" + c.group.kind + ":" + c.group.id === gk && !c.archived; });
          openMenu(ev.clientX, ev.clientY, [
            { head: row.getAttribute("title") || "" },
            { label: "Archive its " + mine.length + " chat" + (mine.length === 1 ? "" : "s"), icon: ICONS.archive, run: function(){
                Promise.all(mine.map(function(c){ return api("/api/projects/" + pid + "/chats/" + encodeURIComponent(c.id), { method: "PATCH", body: JSON.stringify({ archived: true }) }); }))
                  .then(function(){ if (mine.some(function(c){ return c.id === currentChat(); })) setChat(pid, "main"); refresh(); toast("archived · under Archived in the sidebar"); })
                  .catch(function(e){ toast(e.message); });
              } },
          ]);
        };
      });
      Array.prototype.forEach.call(el.querySelectorAll("[data-fold]"), function(row){
        // a run's group is open by default only while it's live (or holds the open chat)
        row.onclick = function(ev){
          ev.stopPropagation();
          var k = row.getAttribute("data-fold");
          setFoldShut(k, row.getAttribute("aria-expanded") === "true");
          drawList();
        };
        if (row.getAttribute("data-folder")) row.oncontextmenu = function(ev){
          ev.preventDefault(); ev.stopPropagation();
          folderMenu(row.getAttribute("data-p"), row.getAttribute("data-folder"), ev.clientX, ev.clientY);
        };
      });
      Array.prototype.forEach.call(el.querySelectorAll("[data-chatsmore]"), function(row){
        row.onclick = function(ev){
          ev.stopPropagation();
          var id = row.getAttribute("data-chatsmore");
          state.chatsMore = state.chatsMore || {};
          state.chatsMore[id] = !state.chatsMore[id];
          drawList();
        };
      });
      Array.prototype.forEach.call(el.querySelectorAll(".srow"), function(row){
        row.onclick = function(){ select(row.getAttribute("data-id")); };
        row.oncontextmenu = function(ev){
          ev.preventDefault();
          ev.stopPropagation();
          projectMenu(row.getAttribute("data-id"), ev.clientX, ev.clientY);
        };
      });
      // The gear opens that project's settings without selecting it.
      Array.prototype.forEach.call(el.querySelectorAll("[data-pset]"), function(btn){
        btn.onclick = function(ev){ ev.stopPropagation(); openProjectSettings(btn.getAttribute("data-pset")); };
      });
      // The caret opens/closes a project's chats without selecting it — so you
      // can peek at another project's conversations while staying in this one.
      // Selecting a project still auto-opens it (isProjOpen falls back to sel),
      // so the common path needs no extra click.
      Array.prototype.forEach.call(el.querySelectorAll("[data-caret]"), function(btn){
        btn.onclick = function(ev){
          ev.stopPropagation();
          var id = btn.getAttribute("data-caret");
          toggleProj(id, id === cur);
          drawList();
        };
      });
      // A hit takes you to the conversation it's in. It doesn't scroll to the
      // message yet — the thread loads its own tail — so this is honest about
      // being "open the chat", not "jump to line".
      Array.prototype.forEach.call(el.querySelectorAll("[data-hit-chat]"), function(row){
        row.onclick = function(){ setChat(cur, row.getAttribute("data-hit-chat")); };
      });
      // Switch conversation. Same project, same brain, same baton — a
      // different thread of talking.
      Array.prototype.forEach.call(el.querySelectorAll(".crow[data-chat]"), function(row){
        row.onclick = function(){
          var pidC = row.getAttribute("data-p"), cid = row.getAttribute("data-chat");
          setChat(pidC, cid);
        };
        row.oncontextmenu = function(ev){
          ev.preventDefault();
          ev.stopPropagation();
          chatMenu(row.getAttribute("data-p"), row.getAttribute("data-chat"), ev.clientX, ev.clientY);
        };
      });
      Array.prototype.forEach.call(el.querySelectorAll("[data-delchat]"), function(b){
        b.onclick = function(ev){
          ev.stopPropagation();
          var cid = b.getAttribute("data-delchat");
          api("/api/projects/" + cur + "/chats/" + cid, { method: "DELETE" })
            .then(function(){
              // its events stay in the log; only the listing goes
              if (currentChat() === cid) setChat(cur, "main");
              refresh();
              toast("chat forgotten \u00b7 its history stays in the brain");
            })
            .catch(function(err){ toast(err.message); });
        };
      });
      // Double-click to rename a conversation — it's your name for it.
      Array.prototype.forEach.call(el.querySelectorAll(".crow[data-chat]"), function(row){
        var cid = row.getAttribute("data-chat");
        if (cid === "main") return; // main's name isn't yours to change
        row.ondblclick = function(ev){
          ev.stopPropagation();
          var nm = row.querySelector(".cnm");
          if (!nm || nm.querySelector("input")) return;
          var was = nm.textContent;
          var inp = document.createElement("input");
          inp.className = "chatinput";
          inp.value = was;
          inp.maxLength = 60;
          nm.textContent = "";
          nm.appendChild(inp);
          inp.focus(); inp.select();
          var done = false;
          function finish(save){
            if (done) return; done = true;
            var next = inp.value.trim();
            if (!save || !next || next === was) { drawList(); return; }
            api("/api/projects/" + cur + "/chats/" + cid + "/rename",
                { method: "POST", body: JSON.stringify({ title: next }) })
              .then(function(){ refresh(); })
              .catch(function(err){ toast(err.message); drawList(); });
          }
          inp.onkeydown = function(e){
            if (e.key === "Enter") { e.preventDefault(); finish(true); }
            else if (e.key === "Escape") { e.preventDefault(); finish(false); }
          };
          inp.onblur = function(){ finish(true); };
          inp.onclick = function(e){ e.stopPropagation(); };
        };
      });
      Array.prototype.forEach.call(el.querySelectorAll("[data-importchats]"), function(row){
        row.onclick = function(ev){ ev.stopPropagation(); openImportChats(row.getAttribute("data-importchats")); };
      });
      // Every open project has a New chat row now, not just the selected one.
      Array.prototype.forEach.call(el.querySelectorAll("[data-newchat]"), function(addRow){
        addRow.onclick = function(ev){
          ev.stopPropagation();
          var pidN = addRow.getAttribute("data-newchat");
          var proj = (state.projects || []).filter(function(p){ return p.id === pidN; })[0];
          openChatAgentPick(addRow, proj, function(agentId){ createChatWith(pidN, agentId); });
        };
      });
    }

    /**
     * Make a chat and start it on the agent you chose.
     *
     * It used to mean "hand this agent the baton", because the baton was the
     * only answer to "who answers here" — which is also why a new chat always
     * landed on whoever happened to be holding it. A thread can now name its
     * own agent, so picking one PINS it: the thread answers with that agent
     * without disturbing whatever is working elsewhere.
     */
    function createChatWith(pidN, agentId){
      var proj = (state.projects || []).filter(function(p){ return p.id === pidN; })[0];
      var picked = proj && (proj.agents || []).filter(function(a){ return a.id === agentId; })[0];
      // An adapter is PINNED to the thread rather than handed the baton: the
      // thread then answers with it wherever the baton happens to be, which is
      // what lets two threads talk to two agents at once. A bridge can't take
      // a turn at all, so the composer is aimed at it and its own ask-flow
      // does the rest, as before.
      var pin = picked && picked.tier === "adapter" ? agentId : null;
      var body = pin ? JSON.stringify({ agentId: pin }) : "{}";
      api("/api/projects/" + pidN + "/chats", { method: "POST", body: body })
        .then(function(j){
          state.pendingSelect = agentId || null;
          refresh();
          setChat(pidN, j.chat.id);
        })
        .catch(function(err){ toast(err.message); });
    }


  /**
   * The dot on a thread row: running, done, failed, waiting — or nothing.
   *
   * Every answer comes from something the daemon already reports: an orchestra
   * task's own status, and the project's needsInput. Nothing here infers
   * "done" from silence — a thread whose agent went away is not running, and
   * it is not finished either, so it says nothing rather than something wrong.
   */
  function chatStatusMark(p, chatId){
    var run = p && p.orchestra;
    var rows = (run && run.threads) || [];
    var t = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].chat === chatId) { t = rows[i]; break; }
    // The run's own thread carries the run's own status.
    if (!t && run && run.chat === chatId) {
      if (run.status === "running" || run.status === "planning") {
        return '<span class="cstat run" title="this goal is running"></span>';
      }
      if (run.status === "waiting_human") return '<span class="cstat wait" title="this goal is waiting on you"></span>';
      if (run.status === "completed") return '<span class="cstat done" title="this goal finished"></span>';
      if (run.status === "failed" || run.status === "aborted") {
        return '<span class="cstat bad" title="this goal ' + esc(run.status) + '"></span>';
      }
    }
    if (!t) return "";
    if (t.status === "running") return '<span class="cstat run" title="' + esc(t.agent) + ' is working on this"></span>';
    if (t.status === "done") return '<span class="cstat done" title="finished"></span>';
    if (t.status === "failed" || t.status === "cancelled") {
      return '<span class="cstat bad" title="' + esc(t.status) + '"></span>';
    }
    if (t.status === "blocked" || t.status === "waiting") {
      return '<span class="cstat wait" title="' + esc(t.status) + '"></span>';
    }
    return '<span class="cstat idle" title="not started"></span>';
  }

  /** A little popover of a project's agents, anchored to the New chat row. */
    function openChatAgentPick(anchor, proj, onPick){
      closeAgentPick();
      var agents = (proj && proj.agents) || [];
      if (!agents.length) { onPick(null); return; } // nothing to choose — just make it
      var pop = document.createElement("div");
      pop.className = "pickpop"; pop.id = "chatpick";
      // Switched-off agents can't answer, so they aren't offered.
      var usable = agents.filter(function(a){ return a.enabled !== false; });
      if (!usable.length) usable = agents;
      pop.innerHTML = '<div class="pickhead">start this chat with</div>' +
        usable.map(function(a){
          var bridge = a.tier === "bridge", lbl = agentLabel(a.kind, a.id);
          var sub = bridge ? "drives its own window" : a.model ? shortModel(a.model) : a.kind === "model" ? "no model yet" : "default model";
          return '<button class="pickrow" data-pick="' + esc(a.id) + '">' +
            '<span class="pic">' + agentGlyph(a.kind, a.id, "brand lg") + "</span>" +
            '<span class="mtx"><span class="pnm">' + esc(lbl) + (a.id !== lbl && a.id !== a.kind && String(a.kind || "").indexOf(a.id) !== 0 ? '<span class="mfrom">' + esc(a.id) + "</span>" : "") + "</span>" +
            '<span class="prole">' + esc(sub) + "</span></span></button>";
        }).join("");
      document.body.appendChild(pop);
      var r = anchor.getBoundingClientRect();
      pop.style.left = Math.round(r.left) + "px";
      pop.style.top = Math.round(r.bottom + 4) + "px";
      // If it would fall off the bottom, flip above the row.
      var ph = pop.getBoundingClientRect().height;
      if (r.bottom + 4 + ph > window.innerHeight) pop.style.top = Math.max(8, Math.round(r.top - ph - 4)) + "px";
      Array.prototype.forEach.call(pop.querySelectorAll("[data-pick]"), function(b){
        b.onclick = function(ev){ ev.stopPropagation(); var id = b.getAttribute("data-pick"); closeAgentPick(); onPick(id); };
      });
      setTimeout(function(){
        document.addEventListener("mousedown", agentPickAway);
      }, 0);
    }
    function agentPickAway(ev){
      var pop = document.getElementById("chatpick");
      if (pop && !pop.contains(ev.target)) closeAgentPick();
    }
    function closeAgentPick(){
      document.removeEventListener("mousedown", agentPickAway);
      var pop = document.getElementById("chatpick");
      if (pop) pop.remove();
    }
    /** Reasoning effort each agent kind takes, for the chat's Model & effort popover (#370). */
    var CHAT_EFFORTS = {
      "claude-code": ["low", "medium", "high", "xhigh", "max"],
      codex: ["minimal", "low", "medium", "high", "xhigh"],
      "antigravity-cli": ["low", "medium", "high"],
      echo: ["low", "medium", "high"],
    };
    /**
     * Which model (and effort) a bound chat runs on — two chats on one agent can sit on different
     * models. Suggestions come from the agent's own CLI; any id can be typed. Empty means the
     * agent's default, and the change applies from the next turn.
     */
    function openChatModelPick(anchor, proj, chat){
      closeAgentPick();
      var agent = ((proj && proj.agents) || []).filter(function(a){ return a.id === chat.agentId; })[0];
      if (!agent) { toast("bind this chat to an agent first"); return; }
      var efforts = CHAT_EFFORTS[agent.kind] || [];
      var model = chat.model || "", effort = chat.effort || "";
      var pop = document.createElement("div");
      pop.className = "pickpop chatmodel"; pop.id = "chatpick";
      pop.setAttribute("role", "dialog");
      pop.innerHTML = '<div class="pickhead">model for this chat · ' + esc(agentLabel(agent.kind, agent.id)) + "</div>" +
        '<div class="cmlist" id="cmlist"><div class="cmrow dim">loading models…</div></div>' +
        '<input class="cmin" id="cmcustom" type="text" spellcheck="false" autocomplete="off" placeholder="or type a model id">' +
        (efforts.length ? '<div class="pickhead">effort</div><div class="cmeff" id="cmeff">' +
          [""].concat(efforts).map(function(e){
            return '<button type="button" class="cmchip" data-eff="' + esc(e) + '">' + esc(e || "default") + "</button>";
          }).join("") + "</div>" : "") +
        '<div class="cmact"><button type="button" class="btn sm ghost" id="cmcancel">Cancel</button>' +
        '<button type="button" class="btn sm primary" id="cmsave">Save</button></div>';
      document.body.appendChild(pop);
      var custom = pop.querySelector("#cmcustom");
      function paint(){
        Array.prototype.forEach.call(pop.querySelectorAll("[data-model]"), function(b){
          b.classList.toggle("on", b.getAttribute("data-model") === (custom.value.trim() || model));
        });
        Array.prototype.forEach.call(pop.querySelectorAll("[data-eff]"), function(b){
          b.classList.toggle("on", b.getAttribute("data-eff") === effort);
        });
      }
      function fill(models){
        if (model && models.indexOf(model) < 0) models = [model].concat(models);
        pop.querySelector("#cmlist").innerHTML = [""].concat(models.slice(0, 12)).map(function(m){
          return '<button type="button" class="pickrow cmrow" data-model="' + esc(m) + '">' +
            (m ? esc(m) : "Agent's default" + (agent.model ? ' <span class="prole">' + esc(shortModel(agent.model)) + "</span>" : "")) + "</button>";
        }).join("");
        Array.prototype.forEach.call(pop.querySelectorAll("[data-model]"), function(b){
          b.onclick = function(ev){ ev.stopPropagation(); model = b.getAttribute("data-model"); custom.value = ""; paint(); };
        });
        paint();
      }
      api("/api/projects/" + proj.id + "/agents/" + encodeURIComponent(agent.id) + "/models")
        .then(function(r){ fill((r && r.models) || []); })
        .catch(function(){ fill([]); });
      Array.prototype.forEach.call(pop.querySelectorAll("[data-eff]"), function(b){
        b.onclick = function(ev){ ev.stopPropagation(); effort = b.getAttribute("data-eff"); paint(); };
      });
      custom.oninput = paint;
      custom.onkeydown = function(ev){ if (ev.key === "Enter") { ev.preventDefault(); save(); } if (ev.key === "Escape") closeAgentPick(); };
      pop.querySelector("#cmcancel").onclick = function(){ closeAgentPick(); };
      pop.querySelector("#cmsave").onclick = save;
      function save(){
        var next = custom.value.trim() || model;
        var body = { agentId: agent.id };
        if (next) body.model = next;
        if (effort) body.effort = effort;
        api("/api/projects/" + proj.id + "/chats/" + encodeURIComponent(chat.id) + "/agent", { method: "POST", body: JSON.stringify(body) })
          .then(function(){
            closeAgentPick(); refresh();
            toast("this chat runs on " + (next || "the agent's default") + (effort ? " · " + effort : "") + " from the next turn");
          })
          .catch(function(err){ toast(err.message); });
      }
      var r = anchor.getBoundingClientRect();
      pop.style.left = Math.round(Math.min(r.left, window.innerWidth - 300)) + "px";
      pop.style.top = Math.round(r.bottom + 4) + "px";
      var ph = pop.getBoundingClientRect().height;
      if (r.bottom + 4 + ph > window.innerHeight) pop.style.top = Math.max(8, Math.round(r.top - ph - 4)) + "px";
      setTimeout(function(){ document.addEventListener("mousedown", agentPickAway); }, 0);
    }
    /**
     * Right-click a project: everything you can do to it, where you clicked.
     *
     * These were scattered — settings behind a gear, rename nowhere, and
     * removing a project only in loom projects --forget. A context menu is
     * where people look for them, and it costs nothing to put them there.
     */
    function projectMenu(pid, x, y){
      var p = (state.projects || []).filter(function(q){ return q.id === pid; })[0];
      if (!p) return;
      openMenu(x, y, [
        { head: p.name },
        { label: "Open", icon: ICONS.thread, run: function(){ select(pid); } },
        { label: "New chat", icon: ICONS.chat, run: function(){
            var row = document.querySelector('[data-newchat="' + pid + '"]');
            if (row) row.click(); else { select(pid); toast("open the project to start a chat"); }
          } },
        { label: "Import chats\u2026", icon: ICONS.download, hint: "Claude, Codex, OpenCode", run: function(){ openImportChats(pid); } },
        { sep: true },
        { label: "Triggers…", icon: ICONS.clock, hint: "schedules & webhooks", run: function(){ openTriggers(pid, p.name); } },
        { label: "Agents and sessions…", icon: ICONS.gear, run: function(){ openSessions(pid); } },
        { label: "Project settings…", icon: ICONS.gear, run: function(){ openProjectSettings(pid); } },
        { label: "Rename…", icon: ICONS.file, run: function(){ renameProject(pid, p.name); } },
        { label: "Copy path", icon: ICONS.copy, hint: "folder", run: function(){ copyText(p.dir || ""); } },
        { sep: true },
        // NOT "Delete": this unregisters the project and leaves every file
        // where it is. A menu item that says delete and doesn't, or says
        // delete and does, are both worse than one that says what happens.
        { label: "Remove from Loom", icon: ICONS.trash, danger: true, run: function(){ forgetProject(pid, p.name); } },
      ]);
    }

    /**
     * Right-click a thread. Double-click already renamed one and the ✕ already
     * forgot one; this is where you look for them, plus the binding that only
     * existed when you created the thread.
     */
    function chatMenu(pid, cid, x, y){
      var p = (state.projects || []).filter(function(q){ return q.id === pid; })[0];
      var c = ((p && p.chats) || []).filter(function(q){ return q.id === cid; })[0] || { id: cid, title: "Main" };
      var isMain = cid === "main";
      var items = [
        { head: c.title },
        { label: "Open", icon: ICONS.chat, run: function(){ setChat(pid, cid); } },
        { sep: true },
        { label: "Answered by…", icon: ICONS.agents, hint: c.agentId || "the baton", run: function(){
            var row = document.querySelector('.crow[data-chat="' + cid + '"]');
            openChatAgentPick(row || document.body, p, function(agentId){ bindChat(pid, cid, agentId); });
          } },
      ];
      // A bound chat picks its own model and effort — the same agent can run Opus here and Sonnet there.
      if (!isMain && c.agentId) items.push({ label: "Model & effort…", icon: ICONS.agents, hint: (c.model ? c.model.split("/").pop() : "agent default") + (c.effort ? " · " + c.effort : ""), run: function(){
          var row = document.querySelector('.crow[data-chat="' + cid + '"]');
          openChatModelPick(row || document.body, p, c);
        } });
      // Main follows the baton and its name is not yours to change — the menu
      // says so by not offering, rather than by offering and refusing.
      if (!isMain) {
        items.push({ label: c.pinned ? "Unpin" : "Pin to top", icon: ICONS.pin, run: function(){ flagChat(pid, cid, { pinned: !c.pinned }); } });
        items.push({ label: c.archived ? "Unarchive" : "Archive", icon: ICONS.archive, hint: c.archived ? "" : "hide, keep history", run: function(){ flagChat(pid, cid, { archived: !c.archived }); } });
        items.push({ label: "Move to folder…", icon: ICONS.folder, hint: c.folder || "", run: function(){ moveToFolder(p, c); } });
        if (c.folder) items.push({ label: "Take out of " + c.folder, icon: ICONS.folder, run: function(){ flagChat(pid, cid, { folder: null }); } });
      }
      items.push({ label: devicePref("chatsByAgent", false) ? "Stop grouping by agent" : "Group chats by agent", icon: ICONS.agents, run: function(){
        setDevicePref("chatsByAgent", !devicePref("chatsByAgent", false)); drawList();
      } });
      items.push({ label: "Sharing and approvals…", icon: ICONS.team, run: function(){ openSharing(pid, cid); } });
      items.push({ label: "Share live…", icon: ICONS.team, hint: "a teammate joins this chat", run: function(){ openShareLive(pid, cid, c.title); } });
      // Pick the conversation up on another machine (#364): history and the agent's place go with it
      if (!isMain) items.push(c.movedTo
        ? { label: "Moved to " + c.movedTo.name, icon: ICONS.unpair, hint: "continue it there", run: function(){ toast("this chat continues on " + c.movedTo.name + " \u2014 move it back from there"); } }
        : { label: "Move to another machine…", icon: ICONS.unpair, hint: "your runners", run: function(){ moveChatMenu(pid, cid, c.title); } });
      // When a PR this chat opened fails CI or gets a review, the fix request comes back here (#378)
      var PRF = { off: "off", ci: "CI failures", "ci+reviews": "CI + reviews" };
      items.push({ label: "PR feedback…", icon: ICONS.pr, hint: PRF[c.prFeedback || "ci"], run: function(){
          var row = document.querySelector('.crow[data-chat="' + cid + '"]');
          var r = (row || document.body).getBoundingClientRect();
          openMenu(Math.round(r.left + 24), Math.round(r.bottom), [
            { head: "When this chat's PR or GitLab MR needs work" },
            { label: "Attach PR / GitLab MR…", icon: ICONS.pr, run: function(){
              askText("Pull request or GitLab merge request URL", { placeholder: "https://gitlab.com/group/project/-/merge_requests/1", ok: "Attach" }).then(function(pr){
                if (!pr) return;
                return api("/api/projects/" + pid + "/chats/" + encodeURIComponent(cid) + "/prs", { method: "POST", body: JSON.stringify({ pr: pr }) }).then(function(){ toast("Feedback attached to this chat"); });
              }).catch(function(e){ toast(e.message); });
            } },
            { label: "Send CI failures back", icon: (c.prFeedback || "ci") === "ci" ? ICONS.check : ICONS.pr, hint: "default", run: function(){ setPrFeedback(pid, cid, "ci"); } },
            { label: "CI failures and reviews", icon: c.prFeedback === "ci+reviews" ? ICONS.check : ICONS.pr, hint: "from people with write access", run: function(){ setPrFeedback(pid, cid, "ci+reviews"); } },
            { label: "Off", icon: c.prFeedback === "off" ? ICONS.check : ICONS.x, run: function(){ setPrFeedback(pid, cid, "off"); } },
          ]);
        } });
      items.push({ label: "Instructions…", icon: ICONS.file, hint: "standing guidance for this chat", run: function(){
        api("/api/projects/" + pid + "/chats/" + encodeURIComponent(cid) + "/instructions").then(function(j){
          return askText("Instructions for “" + c.title + "”", { value: j.instructions || "", multiline: true, ok: "Save",
            placeholder: "e.g. Python 3.12. Keep answers short. Never touch the migrations folder.",
            note: "Sent with every turn in this chat, whichever agent answers. Leave it empty to clear." });
        }).then(function(text){
          if (text === null || text === undefined) return;
          return api("/api/projects/" + pid + "/chats/" + encodeURIComponent(cid) + "/instructions", { method: "PUT", body: JSON.stringify({ instructions: String(text) }) })
            .then(function(r){ toast(r.instructions ? "instructions saved for this chat" : "instructions cleared"); });
        }).catch(function(e){ toast(e.message); });
      } });
      items.push({ label: "Export as Markdown", icon: ICONS.download, run: function(){
        if (pid === cur && currentChat() === cid && state.exportThread) { state.exportThread(); return; }
        setChat(pid, cid);
        setTimeout(function(){ if (state.exportThread) state.exportThread(); }, 600);
      } });
      if (!isMain) {
        items.push({ label: "Rename…", icon: ICONS.file, run: function(){ renameChat(pid, cid, c.title); } });
        items.push({ sep: true });
        items.push({ label: "Forget this chat", icon: ICONS.trash, danger: true, run: function(){ forgetChat(pid, cid); } });
      }
      openMenu(x, y, items);
    }

    /** Which sidebar groups you folded, kept on this device. */
    function foldShut(key, dflt){
      try {
        var m = JSON.parse(localStorage.getItem("loomFolds") || "{}");
        return key in m ? !!m[key] : !!dflt;
      } catch (e) { return !!dflt; }
    }
    function setFoldShut(key, shut){
      try {
        var m = JSON.parse(localStorage.getItem("loomFolds") || "{}");
        m[key] = shut ? 1 : 0; // "open" is a choice too: a run's group defaults to shut once it's done
        localStorage.setItem("loomFolds", JSON.stringify(m));
      } catch (e) {}
    }
    function moveToFolder(p, c){
      var names = [];
      (p.chats || []).forEach(function(x){ if (x.folder && names.indexOf(x.folder) < 0) names.push(x.folder); });
      askText("Move “" + c.title + "” to a folder", {
        value: c.folder || "", ok: "Move", required: true, placeholder: "folder name",
        note: names.length ? "Folders here: " + names.join(", ") + ". A new name makes a new folder." : "A folder exists while something is in it.",
      }).then(function(name){
        if (name === null || !name.trim() || name.trim() === c.folder) return;
        flagChat(p.id, c.id, { folder: name.trim() });
      });
    }
    /** Right-click a folder: rename it (every thread in it moves), or empty it. */
    function folderMenu(pid, name, x, y){
      var p = (state.projects || []).filter(function(q){ return q.id === pid; })[0];
      if (!p) return;
      var inside = (p.chats || []).filter(function(c){ return c.folder === name; });
      var each = function(folder, done){
        Promise.all(inside.map(function(c){
          return api("/api/projects/" + pid + "/chats/" + encodeURIComponent(c.id), { method: "PATCH", body: JSON.stringify({ folder: folder }) });
        })).then(function(){ refresh(); toast(done); }).catch(function(err){ toast(err.message); });
      };
      openMenu(x, y, [
        { head: name + " · " + inside.length },
        { label: "Rename folder…", icon: ICONS.file, run: function(){
            askText("Rename folder", { value: name, ok: "Rename", required: true }).then(function(next){
              if (next === null || !next.trim() || next.trim() === name) return;
              each(next.trim(), "renamed to " + next.trim());
            });
          } },
        { label: "Ungroup", icon: ICONS.folder, hint: "threads stay", run: function(){ each(null, "folder removed · its threads are back in the list"); } },
      ]);
    }

    function flagChat(pid, cid, flags){
      api("/api/projects/" + pid + "/chats/" + encodeURIComponent(cid), { method: "PATCH", body: JSON.stringify(flags) })
        .then(function(){
          if (flags.archived && currentChat() === cid) setChat(pid, "main");
          refresh();
          toast(flags.folder ? "moved to " + flags.folder : flags.folder === null ? "out of the folder" : flags.pinned ? "pinned to the top" : flags.pinned === false ? "unpinned" : flags.archived ? "archived · under Archived in the sidebar" : "back in the list");
        })
        .catch(function(err){ toast(err.message); });
    }

    function setPrFeedback(pid, cid, mode){
      api("/api/projects/" + pid + "/chats/" + encodeURIComponent(cid), { method: "PATCH", body: JSON.stringify({ prFeedback: mode }) })
        .then(function(){ refresh(); toast(mode === "off" ? "this chat won't hear about its PRs" : mode === "ci" ? "CI failures on this chat's PRs come back here" : "CI failures and reviews on this chat's PRs come back here"); })
        .catch(function(err){ toast(err.message); });
    }

    /** Choose one of your online runners and move the chat there, after its current turn. */
    function moveChatMenu(pid, cid, title){
      var row = document.querySelector('.crow[data-chat="' + cid + '"]');
      var r = (row || document.body).getBoundingClientRect();
      var show = function(list){
        var rs = (list || []).filter(function(x){ return x.online && x.mine; });
        if (!rs.length) { toast("none of your runners is online \u2014 start one with loom runner, then try again"); return; }
        openMenu(Math.round(r.left + 24), Math.round(r.bottom), [{ head: "Move \u201c" + title + "\u201d to" }].concat(rs.map(function(x){
          return { label: runnerName(x), icon: ICONS.unpair, hint: x.platform || "", run: function(){
            askConfirm("Move this chat to " + runnerName(x) + "?\n\nIt waits for the running turn, then its history and the agent's place go there. This copy stays as a record and stops taking messages.", { ok: "Move it" }).then(function(ok){
              if (!ok) return;
              toast("moving \u2014 waiting for the current turn\u2026");
              api("/api/projects/" + pid + "/chats/" + encodeURIComponent(cid) + "/move", { method: "POST", body: JSON.stringify({ to: x.deviceId }) })
                .then(function(){ refresh(); toast("moved to " + runnerName(x)); })
                .catch(function(err){ toast(err.message); });
            });
          } };
        })));
      };
      api("/api/projects/" + pid + "/team/runners").then(function(j){ show((j && j.runners) || []); })
        .catch(function(){ show(onlineRunners(pid, true)); });
    }

    function bindChat(pid, cid, agentId){
      if (cid === "main") { toast("the main thread follows the baton"); return; }
      api("/api/projects/" + pid + "/chats/" + cid + "/agent",
          { method: "POST", body: JSON.stringify({ agentId: agentId || null }) })
        .then(function(){ refresh(); toast(agentId ? "this thread answers with " + agentId : "back to following the baton"); })
        .catch(function(err){ toast(err.message); });
    }

    function renameChat(pid, cid, was){
      askText("Rename this chat", { value: was || "", ok: "Rename" }).then(function(next){
        if (next === null) return;
        next = next.trim();
        if (!next || next === was) return;
        api("/api/projects/" + pid + "/chats/" + cid + "/rename", { method: "POST", body: JSON.stringify({ title: next }) })
          .then(function(){ refresh(); })
          .catch(function(err){ toast(err.message); });
      });
    }

    function forgetChat(pid, cid){
      api("/api/projects/" + pid + "/chats/" + cid, { method: "DELETE" })
        .then(function(){
          if (currentChat() === cid) setChat(pid, "main");
          refresh();
          toast("chat forgotten · its history stays in the brain");
        })
        .catch(function(err){ toast(err.message); });
    }

    /** Rename in place, from the menu — the same call the settings pane makes. */
    function renameProject(pid, was){
      askText("Rename this project", { value: was || "", ok: "Rename" }).then(function(next){
        if (next === null) return;
        next = next.trim();
        if (!next || next === was) return;
        api("/api/projects/" + pid, { method: "PATCH", body: JSON.stringify({ name: next }) })
          .then(function(){ refresh(); toast("renamed"); })
          .catch(function(err){ toast(err.message); });
      });
    }

    /**
     * Stop tracking a project. Its directory, its .loom/ and its history stay
     * exactly where they are — which is why the confirm says so rather than
     * asking "are you sure?" about something it hasn't described.
     */
    function forgetProject(pid, name){
      askConfirm('Remove "' + name + '" from Loom?\n\nIts folder, its history and its .loom directory stay on disk. Add the folder again to bring it back.', { ok: "Remove", danger: true }).then(function(ok){
        if (!ok) return;
        api("/api/projects/" + pid, { method: "DELETE" })
          .then(function(){
            if (pid === cur) { cur = null; try { localStorage.removeItem("loomProject"); } catch (e) {} }
            refresh();
            toast("removed from Loom — the folder is untouched");
          })
          .catch(function(err){ toast(err.message); });
      });
    }

    function select(pid){
      disposeHomeWorkspace(); document.querySelector('.dshell')?.classList.remove('home-active');
      cur = pid;
      home = false; homeView = null;
      try { localStorage.setItem("loomProject", pid); } catch (e) {}
      wanted = null; // whatever the URL wanted, this is a real choice now
      history.replaceState(null, "", "#p/" + pid);
      var info = (state.projects || []).filter(function(q){ return q.id === pid; })[0];
      if (info && info.error) { drawUnavailable(info); drawList(); return; }
      renderProject(pid, dmain, true);
      publishSelection(pid, currentChat());
      drawList();
    }
    /**
     * A project Loom can't open — its folder gone, or never initialised — is
     * one clear page with the way out, not an error in every tab.
     */
    function drawUnavailable(info){
      clearTimers();
      state.project = null;
      dmain.innerHTML = '<div class="unavail">' + emptyArt("orch") +
        '<div class="uat">' + (info.missing ? "This project’s folder is gone" : "Loom can’t open this project") + "</div>" +
        '<div class="uab">' + (info.missing
          ? "<code>" + esc(info.dir) + "</code> doesn’t exist any more — it was moved, deleted, or it was a temporary folder a restart cleared. Its history went with it."
          : esc(info.error || "") + ".") + "</div>" +
        '<div class="uaa">' +
          '<button type="button" class="btn primary" id="uaforget">' + ICONS.trash + "Remove from Loom</button>" +
          (info.missing ? "" : '<button type="button" class="btn outline" id="uacopy">' + ICONS.copy + "Copy <code>loom init</code></button>") +
        "</div>" +
        '<div class="uah">' + (info.missing ? "Moved it? Remove it here, then add the folder where it lives now with New project." : "Run it in that folder, then come back — the project opens as usual.") + "</div></div>";
      var f = document.getElementById("uaforget");
      if (f) f.onclick = function(){ forgetProject(info.id, info.name); };
      var c = document.getElementById("uacopy");
      if (c) c.onclick = function(){ copyText("cd " + JSON.stringify(info.dir) + " && loom init"); };
      drawStatusbar();
    }
    state.selectProject = select;
    state.setChat = setChat; // the palette jumps to a conversation by id
    /** The conversation you're in, per project, remembered across reloads. */
    var liveChats = {};
    function currentChat(){
      if (!cur) return "main";
      try { return liveChats[cur] || (liveChats[cur] = localStorage.getItem("loomChat:" + cur) || "main"); } catch (e) { return "main"; }
    }
    function setChat(pidC, cid){
      liveChats[pidC] = cid;
      recordChat(pidC, cid);
      saveTab(pidC, "thread");
      publishSelection(pidC, cid);
      try { localStorage.setItem("loomChat:" + pidC, cid); } catch (e) {}
      // opening a conversation means reading it: land on Chat, not the tab the project was on
      if (state.tabByProject) delete state.tabByProject[pidC];
      if (pidC !== cur) { select(pidC); return; }
      state.chat = cid;
      renderProject(cur, dmain, true); // reload the thread for this chat
      drawList();
    }
    state.currentChat = currentChat;
    // so a view can ask the sidebar to re-read (new threads from Ask several)
    state.refreshShell = function(){ refresh(); };
    function refresh(){
      api("/api/projects").then(function(j){
        state.projects = j.projects || [];
        if (!state.projects.length) { drawList(); drawEmpty(); drawStatusbar(); return; }
        var exists = state.projects.some(function(p){ return p.id === cur; });
        if (home) { drawList(); drawEmpty(); }
        else if (!document.getElementById("feed")) select(cur && exists ? cur : state.projects[0].id);
        // A link to a project this client has never listed — one just created,
        // or a URL from another device — loses a race: the first /api/projects
        // reply doesn't contain it, the exists check is false, and it quietly
        // opens projects[0] instead. The project then turns up in the sidebar a
        // poll later while the address bar still reads #p/<the other one>, and
        // you are looking at a project you did not ask for with no sign that
        // anything went wrong.
        //
        // wanted is cleared by select(), so this fires at most once and never
        // yanks the view back after you have clicked somewhere yourself.
        else if (wanted && wanted !== cur && state.projects.some(function(p){ return p.id === wanted; })) select(wanted);
        else drawList();
        drawStatusbar();
      }).catch(function(err){ toast(err.message); });
    }
    if (!cur) drawEmpty();
    drawStatusbar();
    refresh();
    loadGithub(); // fills the status-bar GitHub badge
    loadUpdate(); // and whether a newer Loom is published
    loadLoomPad(); // fills the status-bar LoomPad connectivity pill
    state.shellTimer = setInterval(function(){ if (!document.hidden) refresh(); }, 5000);
  }
export { clearShell,isDesktop,mq,renderShell };
