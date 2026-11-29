import { registerProjectHelp } from "./help/settings.js";
import { renderAgenticTools } from "./agentic-r4.js";
import { mountAppearance } from "./workspace-r4/appearance.js";
import { mountSessionSettings } from "./agents-r4.js";
import { dismissStartupDialogs, openStartupDialog } from './startup-dialogs.js';
import { renderOps } from "./ops.js";
/** Browser settings module. See README.md for ownership and startup. */
import { renderModelRouting } from './model-routing.js';

import { renderShortcuts } from './shortcuts.js';
import { renderIntegrationSettings } from "./integrations-ui.js";
import { agentLabel,brandMark } from './agents.js';
import { copyText } from './clipboard.js';
import { api,logout } from './connection.js';
import { avatarSrc,esc,rel } from './format.js';
import { ICONS,LOADER } from './icons.js';
import { openDialog,askConfirm,askText,chime,devicePref,setDevicePref,toast } from './notifications.js';
import { state } from './state.js';
import { JOB_KIND,loadTeam,loadTeamPolicy,loadTeamRunners,loadTeamShare,runnerName,teamAvatar,teamEditing,teamField,teamHooks,teamInviteHtml,teamInvites,teamNotify,teamPolicyHtml,teamRunners,teamShareHtml,teamShareOf,teamShares,wireTeamForms,wireTeamInvites,wireTeamShare } from './team.js';
import { ACCENTS,appearancePref,applyAppearance,isElectron,setThemePref,themePref } from './theme.js';
import { durfmt } from './transcript.js';
import { devMode, setDevMode } from './mode.js';
import { TRY_BTN, bindTryDemo } from './try-demo.js';


  /**
   * Add a project. The daemon does the real work (writes .loom/config.json,
   * detects which ADEs are installed, registers it); this only collects a
   * folder. Inside Electron that folder comes from the OS picker — in a
   * browser the daemon may be on another host, so the path is typed.
   */
  /**
   * Settings — one sectioned modal for everything about this Loom. A nav rail on
   * the left; one pane on the right. Setup is folded in as the first section
   * rather than living in its own lonely modal, joined by Diagnostics (loom
   * doctor), Preferences (how the brain and handoffs behave), Updates, Devices,
   * and About.
   *
   * Setup and Diagnostics read from the daemon that can actually see the machine
   * (/api/setup, /api/doctor) rather than anything baked into the page: a
   * checklist that says the same thing everywhere is a brochure. Preferences are
   * per-project and land live on the next turn/handoff \u2014 no restart.
   */
  function openSettingsModal(section){
    if (document.querySelector(".scrim")) return;
    // The project whose brain/handoff prefs we edit \u2014 the open one, if any.
    var pid = state.pid || (location.hash.match(/^#p\/([^/]+)/) || [])[1] || null;
    var SECTIONS = [
      { id: "setup", label: "Setup", icon: ICONS.tasks },
      { dev: true, id: "ops", label: "Operations", icon: ICONS.console },
      { dev: true, id: "diagnostics", label: "Diagnostics", icon: ICONS.console },
      { dev: true, id: "models", label: "Models", icon: ICONS.gear },
      { id: "shortcuts", label: "Shortcuts", icon: ICONS.keyboard },
      { id: "preferences", label: "Preferences", icon: ICONS.gear },
      { id: "updates", label: "Updates", icon: ICONS.up },
      { id: "devices", label: "Devices", icon: ICONS.agents },
      { id: "accounts", label: "Accounts", icon: ICONS.team },
      { dev: true, id: "aliases", label: "CLI aliases", icon: ICONS.console },
      { dev: true, id: "agentskills", label: "Loom for agents", icon: ICONS.agents },
      { id: "cloud", label: "Loom Cloud", icon: ICONS.cloud },
      { id: "team", label: "Team", icon: ICONS.team },
      { dev: true, id: "integrations", label: "Integrations & email", icon: ICONS.gear },
      { dev: true, id: "bridges", label: "Slack & Discord", icon: ICONS.chat },
      { id: "about", label: "About", icon: ICONS.info }
    ];
    var cur = section || "setup";
    var scrim = document.createElement("div");
    scrim.className = "scrim";
    scrim.innerHTML = '<div class="modal settings">' +
      '<div class="modalhead">Settings<button class="iconbtn" id="sclose" aria-label="close">' + ICONS.x + "</button></div>" +
      '<div class="setwrap"><nav class="setnav" id="setnav"></nav>' +
      '<div class="setpane" id="setpane">' + LOADER + "</div></div>" +
    "</div>";
    document.body.appendChild(scrim);
    var close = openDialog(scrim, { label: "Settings", onClose: function(){ gen++; delete teamHooks().settings; } });
    document.getElementById("sclose").onclick = close;

    var nav = document.getElementById("setnav");
    var pane = document.getElementById("setpane");
    function drawNav(){
      nav.innerHTML = '<div class="navh">Settings</div>' + SECTIONS.filter(function(s){ return devMode() || !s.dev; }).map(function(s){
        return '<button data-sec="' + s.id + '" class="' + (s.id === cur ? "on" : "") + '">' + s.icon + "<span>" + esc(s.label) + "</span></button>";
      }).join("");
      Array.prototype.forEach.call(nav.querySelectorAll("button"), function(b){
        b.onclick = function(){ cur = b.getAttribute("data-sec"); drawNav(); render(); };
      });
    }
    // Every section loads asynchronously into one pane. A slow response for a
    // section you've already left (Setup probing every agent CLI, say) used to
    // land late and overwrite the section you'd moved to. Requests carry the
    // navigation generation they started in; a stale answer is dropped.
    var gen = 0;
    function sapi(path, opts){
      var g = gen;
      var never = new Promise(function(){});
      return api(path, opts).then(
        function(r){ return g === gen ? r : never; },
        function(e){ if (g === gen) throw e; return never; }
      );
    }
    function busy(){ pane.innerHTML = LOADER; }
    function fail(err){ pane.innerHTML = '<div class="snote">' + esc(err && err.message ? err.message : String(err)) + "</div>"; }

    // A segmented control (Auto | Off), and the wiring that makes exactly one
    // button live and calls back with the chosen value.
    function seg(name, opts, val){
      return '<div class="seg" data-seg="' + name + '">' + opts.map(function(o){
        return '<button data-val="' + o.v + '" class="' + (o.v === val ? "on" : "") + '">' + esc(o.l) + "</button>";
      }).join("") + "</div>";
    }
    function bindSeg(name, fn){
      var box = pane.querySelector('[data-seg="' + name + '"]');
      if (!box) return;
      Array.prototype.forEach.call(box.querySelectorAll("button"), function(b){
        b.onclick = function(){
          if (b.classList.contains("on")) return;
          Array.prototype.forEach.call(box.querySelectorAll("button"), function(x){ x.classList.remove("on"); });
          b.classList.add("on");
          fn(b.getAttribute("data-val"));
        };
      });
    }

    // ---- Setup: what this machine still needs (from the daemon) --------------
    var ONE_CLICK = { "claude-code": 1, codex: 1, opencode: 1 };
    function srow(st, title, detail, cmd){
      return '<div class="srow2"><span class="sdot ' + st + '"></span>' +
        '<div class="sbody"><div class="st">' + title + "</div>" +
        (detail ? '<div class="sd">' + detail + "</div>" : "") +
        (cmd ? '<code class="scmd">' + esc(cmd) + "</code>" : "") + "</div></div>";
    }
    function renderSetup(){
      busy();
      sapi("/api/setup").then(function(s){
        var osname = s.platform === "darwin" ? "macOS" : s.platform === "win32" ? "Windows" : "Linux";
        var h = '<div class="setphead">Setup</div><div class="setpsub">What this machine still needs to run agents.</div>';
        h += '<div class="sgrouph">Runtime</div>';
        h += srow(s.node.ok ? "ok" : "bad", "Node " + esc(s.node.version),
          s.node.ok ? "new enough for the event log"
            : "Loom needs \u2265" + esc(s.node.needed) + " \u2014 on anything older your history is silently dropped",
          s.node.ok ? "" : (s.platform === "darwin" ? "brew install node"
            : s.platform === "win32" ? "winget install OpenJS.NodeJS" : "install node 22.5 or newer"));
        h += '<div class="sgrouph">Agents that can take a turn</div>';
        if (!s.ready) h += '<div class="snote">Nothing here can hold the baton yet \u2014 install one and Loom has something to drive.</div>' +
          '<div class="trycallout"><div><b>Try Loom first.</b> A small demo project with three scripted agents that need no keys and no CLIs, and a walkthrough of the whole loop.</div>' + TRY_BTN + "</div>";
        s.agents.filter(function(a){ return a.kind !== "demo"; }).forEach(function(a){
          // Three states, not two. "Installed" was the lie that cost an
          // afternoon: claude answered --version happily while refusing every
          // turn with "Not logged in".
          var st = !a.found ? "warn" : a.authed === false ? "bad" : a.authed === true ? "ok" : "warn";
          var detail = !a.found ? "not installed"
            : a.authed === true ? "signed in \u00b7 ready to take a turn"
            : a.authed === false ? (a.authDetail || "signed out") + " \u2014 it will refuse every turn until you:"
            : "installed \u2014 couldn\u2019t confirm it\u2019s signed in:";
          var row = srow(st, brandMark(a.kind) + " " + esc(a.label), esc(detail), !a.found ? a.install : a.authed === true ? "" : a.auth);
          // One click instead of a command to copy (#403): only the npm-installable CLIs, only for
          // the admin console on this machine; the daemon runs a fixed command and never sudo.
          if (!a.found && state.admin && ONE_CLICK[a.kind]) row = row.replace(/<\/div><\/div>$/, '</div><div class="acctacts"><button class="btn sm" data-install="' + esc(a.kind) + '">Install</button></div></div>');
          h += row;
        });
        h += '<div class="sgrouph">Agents you drive in their own window</div>';
        s.bridges.forEach(function(b){
          h += srow(b.driveable ? "ok" : b.reachable ? "warn" : "off",
            brandMark(b.kind) + " " + esc(b.label) + ' <span class="sport">:' + b.port + "</span>",
            b.driveable ? "ready to drive" : esc(b.reason || "not running"), b.driveable ? "" : b.launch);
        });
        h += '<div class="sgrouph">Permissions on ' + osname + "</div>";
        s.permissions.forEach(function(p){
          h += '<div class="srow2"><span class="sdot ' + (p.refused ? "no" : "info") + '"></span>' +
            '<div class="sbody"><div class="st">' + esc(p.title) + (p.refused ? ' <span class="sport">not needed</span>' : "") + "</div>" +
            '<div class="sd">' + esc(p.why) + '</div><div class="sd how">' + esc(p.how) + "</div></div></div>";
        });
        h += '<div class="sgrouph">Your phone</div>';
        h += srow("info", "Let it reach this machine", "Loom listens on localhost by default, which your phone can\u2019t see.", "loom up --restart --tailnet");
        h += srow("info", "Pair the device", "Single use \u2014 or add one under Devices.", "loom pair");
        h += '<div class="pillrow"><button class="btn ghost sm" id="setuprecheck">Re-check</button>' +
          '<span class="hintx">' + (s.ready ? "This machine can run agents." : "No agents installed yet.") + "</span></div>";
        pane.innerHTML = h;
        document.getElementById("setuprecheck").onclick = renderSetup;
        bindTryDemo(pane);
        Array.prototype.forEach.call(pane.querySelectorAll("[data-install]"), function(b){
          b.onclick = function(){
            var kind = b.getAttribute("data-install");
            b.disabled = true; b.textContent = "Installing\u2026";
            var note = document.createElement("div"); note.className = "sd"; note.textContent = "npm is installing it \u2014 a minute or two.";
            b.closest(".srow2").querySelector(".sbody").appendChild(note);
            sapi("/api/setup/install", { method: "POST", body: JSON.stringify({ kind: kind }) }).then(function(r){
              toast(r.ok ? "installed " + (r.version || kind) + " \u2014 now sign it in" : (r.error || "the install failed"));
              renderSetup();
            }).catch(function(e){ toast(e.message); renderSetup(); });
          };
        });
        Array.prototype.forEach.call(pane.querySelectorAll("[data-trydemo]"), function(b){
          var go = b.onclick; b.onclick = function(){ close(); go(); };
        });
      }).catch(fail);
    }

    // ---- Accounts: more than one Claude or ChatGPT subscription (#379) -------
    // Each account is a config home (CLAUDE_CONFIG_DIR / CODEX_HOME). Loom keeps only the path
    // and a label — never a credential — and asks the CLI itself whether it's signed in.
    var ACCOUNT_KINDS = [{ v: "claude-code", l: "Claude Code" }, { v: "codex", l: "Codex" }];
    function renderAccounts(){
      busy();
      sapi("/api/accounts").then(function(r){
        var list = (r && r.accounts) || [];
        var h = '<div class="setphead">Accounts</div>' +
          '<div class="setpsub">Two Claude or two ChatGPT subscriptions on one machine. Agents pick an account; when one hits its limit, Loom moves the work to another account of the same CLI before switching CLIs, and Orchestra spreads a fleet across them.</div>';
        ACCOUNT_KINDS.forEach(function(k){
          var mine = list.filter(function(a){ return a.kind === k.v; });
          h += '<div class="sgrouph">' + brandMark(k.v) + " " + esc(k.l) + "</div>";
          if (!mine.length) h += '<div class="snote">Only the default sign-in. Add an account to run a second subscription side by side.</div>';
          mine.forEach(function(a){
            var st = a.authed === true ? "ok" : a.authed === false ? "bad" : "warn";
            h += '<div class="srow2 acctrow"><span class="sdot ' + st + '"></span><div class="sbody">' +
              '<div class="st">' + esc(a.label) + ' <span class="sport">' + esc(a.id) + "</span></div>" +
              '<div class="sd">' + (a.authed === true ? "signed in" : a.authed === false ? "signed out — sign in once, from a terminal" : "couldn\u2019t confirm it\u2019s signed in") + " \u00b7 <code>" + esc(a.configDir) + "</code></div>" +
              '<div class="sd acctlogin" data-acctcmd="' + esc(a.id) + '"></div></div>' +
              '<div class="acctacts"><button class="btn ghost sm" data-acctlogin="' + esc(a.id) + '">' + (a.authed === true ? "Sign in again" : "Sign in") + "</button>" +
              '<button class="btn ghost sm" data-acctforget="' + esc(a.id) + '" title="removes it from Loom; its folder and sign-in stay on disk">Forget</button></div></div>';
          });
        });
        h += '<div class="sgrouph">Add an account</div>' +
          '<div class="acctadd"><select id="acctkind" aria-label="which CLI">' + ACCOUNT_KINDS.map(function(k){ return '<option value="' + k.v + '">' + esc(k.l) + "</option>"; }).join("") + "</select>" +
          '<input id="acctlabel" placeholder="label, e.g. work" maxlength="40" spellcheck="false">' +
          '<input id="acctdir" placeholder="config folder (optional \u2014 Loom makes one)" spellcheck="false">' +
          '<button class="btn sm" id="acctadd">Add</button></div>' +
          '<div class="hintx">Then pick it on an agent: <code>loom agents:add codex --account &lt;id&gt;</code>, or the account field when you add an agent.</div>';
        pane.innerHTML = h;
        document.getElementById("acctadd").onclick = function(){
          var label = document.getElementById("acctlabel").value.trim();
          if (!label) { document.getElementById("acctlabel").focus(); return; }
          var dir = document.getElementById("acctdir").value.trim();
          sapi("/api/accounts", { method: "POST", body: JSON.stringify({ kind: document.getElementById("acctkind").value, label: label, ...(dir ? { configDir: dir } : {}) }) })
            .then(function(){ toast("account added \u2014 sign it in next"); renderAccounts(); }).catch(function(e){ toast(e.message); });
        };
        Array.prototype.forEach.call(pane.querySelectorAll("[data-acctlogin]"), function(b){
          b.onclick = function(){
            var id = b.getAttribute("data-acctlogin");
            sapi("/api/accounts/" + encodeURIComponent(id) + "/login", { method: "POST" }).then(function(j){
              var box = pane.querySelector('[data-acctcmd="' + id + '"]');
              if (box) box.innerHTML = 'Run this in a terminal, sign in, then Re-check: <code class="scmd">' + esc(j.command) + '</code> <button class="btn ghost xs" data-acctcopy>Copy</button> <button class="btn ghost xs" data-acctre>Re-check</button>';
              var cp = box && box.querySelector("[data-acctcopy]"); if (cp) cp.onclick = function(){ copyText(j.command); };
              var re = box && box.querySelector("[data-acctre]"); if (re) re.onclick = renderAccounts;
            }).catch(function(e){ toast(e.message); });
          };
        });
        Array.prototype.forEach.call(pane.querySelectorAll("[data-acctforget]"), function(b){
          b.onclick = function(){
            var id = b.getAttribute("data-acctforget");
            askConfirm("Forget account " + id + "?\n\nIts folder and sign-in stay on disk; agents using it fall back to the default sign-in.", { ok: "Forget", danger: true }).then(function(ok){
              if (!ok) return;
              sapi("/api/accounts/" + encodeURIComponent(id), { method: "DELETE" }).then(renderAccounts).catch(function(e){ toast(e.message); });
            });
          };
        });
      }).catch(fail);
    }

    // ---- Loom for agents: the bundled Loom skills in each agent CLI (#405) ----
    // GET /api/agent-skills lists every destination; Codex and OpenCode share ~/.agents/skills, so
    // rows are grouped by directory. A folder of the same name that Loom didn't install is the
    // user's own and is never touched — it shows as "yours" rather than as something to fix.
    var SKILL_AGENT_LABEL = { "claude-code": "Claude Code", codex: "Codex", opencode: "OpenCode", grok: "Grok" };
    function renderAgentSkills(){
      busy();
      sapi("/api/agent-skills").then(function(r){
        var groups = [];
        (r.agents || []).forEach(function(a){
          var g = groups.filter(function(x){ return x.dir === a.dir; })[0];
          if (!g) { g = { dir: a.dir, agents: [], skills: a.skills || [] }; groups.push(g); }
          g.agents.push(a.agent);
        });
        var total = groups.length ? groups[0].skills.length : 0;
        var h = '<div class="setphead">Loom for agents</div>' +
          '<div class="setpsub">Teach Claude Code, Codex, OpenCode and Grok to drive Loom. These ' + total + ' skills cover projects, chats, fleets, Orchestra, triggers, teams and safe operations, so you can ask an agent to do it for you.</div>';
        groups.forEach(function(g){
          var cur = g.skills.filter(function(k){ return k.current; }).length;
          var old = g.skills.filter(function(k){ return k.managed && !k.current; }).length;
          var mine = g.skills.filter(function(k){ return k.installed && !k.managed; }).length;
          var st = cur === g.skills.length ? "ok" : cur || old ? "warn" : "off";
          var detail = cur === g.skills.length ? "all " + cur + " installed and current"
            : old ? old + " can be updated" + (cur ? " \u00b7 " + cur + " current" : "")
            : cur ? cur + " of " + g.skills.length + " installed"
            : "not installed";
          if (mine) detail += " \u00b7 " + mine + " folder" + (mine === 1 ? " is" : "s are") + " your own and left alone";
          var names = g.agents.map(function(a){ return brandMark(a) + " " + esc(SKILL_AGENT_LABEL[a] || a); }).join(" &amp; ");
          var act = cur === g.skills.length ? "" : '<button class="btn sm" data-skillsdo="install" data-skillsfor="' + esc(g.agents.join(",")) + '">' + (old || cur ? "Update" : "Install") + "</button>";
          var rm = cur || old ? '<button class="btn ghost sm" data-skillsdo="uninstall" data-skillsfor="' + esc(g.agents.join(",")) + '" title="removes only the skills Loom installed">Remove</button>' : "";
          h += '<div class="srow2 skillrow"><span class="sdot ' + st + '"></span><div class="sbody">' +
            '<div class="st">' + names + "</div>" +
            '<div class="sd">' + esc(detail) + " \u00b7 <code>" + esc(g.dir) + "</code></div>" +
            '<div class="sd skillchips">' + g.skills.map(function(k){
              return '<span class="skchip' + (k.current ? " on" : k.installed && !k.managed ? " mine" : k.managed ? " old" : "") + '" title="' + esc(k.current ? "installed, current" : k.installed && !k.managed ? "your own folder \u2014 Loom leaves it alone" : k.managed ? "installed, an older version" : "not installed") + '">' + esc(k.id) + "</span>";
            }).join("") + "</div></div>" +
            '<div class="acctacts">' + act + rm + "</div></div>";
        });
        var anyMissing = groups.some(function(g){ return g.skills.some(function(k){ return !k.current && !(k.installed && !k.managed); }); });
        // Loom's own MCP server (#404): registered with each CLI by the CLI's own `mcp add`
        h += '<div class="sgrouph">Loom\u2019s tools (MCP)</div>' +
          '<div class="snote">Let one agent drive the others: start a fleet on other models, follow it, read and add to the brain. Run one of these in a terminal on this computer.</div>' +
          [["claude-code", "Claude Code"], ["codex", "Codex"], ["opencode", "OpenCode"], ["grok", "Grok"]].map(function(a){
            var cmd = "loom connect " + a[0];
            return '<div class="srow2 mcprow"><span class="sdot info"></span><div class="sbody"><div class="st">' + brandMark(a[0]) + " " + esc(a[1]) + "</div>" +
              '<code class="scmd">' + esc(cmd) + "</code></div>" +
              '<div class="acctacts"><button class="btn ghost sm" data-copycmd="' + esc(cmd) + '">Copy</button></div></div>';
          }).join("") +
          '<div class="hintx">Or point any MCP client at <code>' + esc(location.origin) + '/mcp</code> with a Loom token. <code>loom connect --list</code> shows which agents have it.</div>';
        h += '<div class="pillrow">' + (anyMissing ? '<button class="btn sm" id="skillsall">Install for every agent</button>' : "") +
          '<span class="hintx">' + (r.autoUpdate ? "Loom keeps the skills it installed up to date when it starts." : "Automatic updates are off.") +
          " From a terminal: <code>loom skills install loom</code>.</span></div>";
        pane.innerHTML = h;
        function run(action, agents){
          sapi("/api/agent-skills/" + action, { method: "POST", body: JSON.stringify({ agents: agents }) }).then(function(res){
            var bad = (res.results || []).filter(function(x){ return x.action === "conflict" || x.action === "error"; });
            var did = (res.results || []).filter(function(x){ return x.action !== "unchanged" && x.action !== "conflict" && x.action !== "error"; }).length;
            toast(bad.length ? bad.length + " skipped: " + (bad[0].error || bad[0].action) : action === "install" ? (did ? "skills installed" : "already current") : "skills removed");
            renderAgentSkills();
          }).catch(function(e){ toast(e.message); });
        }
        Array.prototype.forEach.call(pane.querySelectorAll("[data-skillsdo]"), function(b){
          b.onclick = function(){
            var action = b.getAttribute("data-skillsdo"), agents = b.getAttribute("data-skillsfor").split(",");
            if (action === "install") return run(action, agents);
            askConfirm("Remove the Loom skills from " + agents.map(function(a){ return SKILL_AGENT_LABEL[a] || a; }).join(" and ") + "?\n\nOnly the folders Loom installed are removed; your own skills stay.", { ok: "Remove", danger: true })
              .then(function(ok){ if (ok) run(action, agents); });
          };
        });
        Array.prototype.forEach.call(pane.querySelectorAll("[data-copycmd]"), function(b){
          b.onclick = function(){ copyText(b.getAttribute("data-copycmd")); toast("copied"); };
        });
        var all = document.getElementById("skillsall");
        if (all) all.onclick = function(){ run("install", Object.keys(SKILL_AGENT_LABEL)); };
      }).catch(fail);
    }

    // ---- Diagnostics: loom doctor, live -------------------------------------
    function renderDiag(){
      busy();
      sapi("/api/doctor" + (pid ? "?project=" + encodeURIComponent(pid) : "")).then(function(d){
        var checks = d.checks || [];
        var bad = checks.filter(function(c){ return c.status === "fail"; }).length;
        var warn = checks.filter(function(c){ return c.status === "warn"; }).length;
        var h = '<div class="setphead">Diagnostics</div>' +
          '<div class="setpsub">loom doctor, run live on this daemon' + (pid ? " \u00b7 including the open project" : "") + ".</div>";
        h += '<div class="pillrow">';
        if (!bad && !warn) h += '<span class="updpill ok">All ' + checks.length + " checks pass</span>";
        else h += '<span class="updpill warn">' + (bad ? bad + " failing" : "") + (bad && warn ? " \u00b7 " : "") + (warn ? warn + " warning" + (warn > 1 ? "s" : "") : "") + "</span>";
        h += '<button class="btn ghost sm" id="diagrerun">Re-run</button></div>';
        h += '<div class="dsys" id="dsys"></div>';
        checks.forEach(function(c){
          var st = c.status === "ok" ? "ok" : c.status === "warn" ? "warn" : "bad";
          h += '<div class="dchk"><span class="sdot ' + st + '" style="margin-top:5px"></span>' +
            '<div class="sbody"><div class="dct">' + esc(c.name) + "</div>" +
            (c.detail ? '<div class="dcd">' + esc(c.detail) + "</div>" : "") + "</div></div>";
        });
        pane.innerHTML = h;
        document.getElementById("diagrerun").onclick = renderDiag;
        // what is actually running, beside what it checked
        Promise.all([sapi("/api/health"), sapi("/api/version")]).then(function(r){
          var hh = r[0] || {}, v = r[1] || {}, box = document.getElementById("dsys"); if (!box) return;
          var up = Number(v.uptimeSec || 0);
          var cells = [["Loom", (hh.version || "?") + " · " + String(hh.rev || v.rev || "").slice(0, 8)], ["Node", v.node || "?"],
            ["Platform", v.platform || "?"], ["Up for", durfmt(up * 1000)], ["Process", "pid " + (v.pid || "?")], ["Terminal", hh.terminal || "?"]];
          box.innerHTML = cells.map(function(c){ return '<div class="dsc"><span>' + esc(c[0]) + "</span><b>" + esc(c[1]) + "</b></div>"; }).join("");
        }).catch(function(){});
      }).catch(fail);
    }

    // ---- Preferences: theme, and per-project brain/handoff knobs -------------
    function renderPrefs(){
      var h = '<div class="setphead">Preferences</div><div class="setpsub">This device</div>';
      // Simple by default; Developer mode turns on the rest of what Loom has (mode.js)
      h += '<div class="sgrouph">Mode</div>';
      h += '<div class="prow"><div class="pl"><div class="pt">Developer mode</div>' +
        '<div class="pd">' + (devMode()
          ? "On: Orchestra, Crew, Insights and its metrics, the terminal, console, browser, the right-hand panel, MCPs and skills, and the cost meter."
          : "Off: Loom shows chat, your team, your agents, the board and memory. Turn it on for Orchestra, Crew, metrics, the terminal and the rest.") + "</div></div>" +
        '<div class="pc">' + seg("devmode", [{ v: "simple", l: "Simple" }, { v: "dev", l: "Developer" }], devMode() ? "dev" : "simple") + "</div></div>";
      h += '<div class="sgrouph">Appearance</div>';
      h += '<div class="prow"><div class="pl"><div class="pt">Theme</div>' +
        '<div class="pd">Light or dark. Open terminals repaint to match.</div></div>' +
        '<div class="pc">' + seg("theme", [{ v: "light", l: "Light" }, { v: "dark", l: "Dark" }, { v: "system", l: "System" }], themePref()) + "</div></div>";
      h += '<div class="prow"><div class="pl"><div class="pt">Text size</div>' +
        '<div class="pd">Scales the whole app on this device.</div></div>' +
        '<div class="pc">' + seg("textsize", [{ v: "s", l: "S" }, { v: "m", l: "M" }, { v: "l", l: "L" }, { v: "xl", l: "XL" }], appearancePref("textsize", "m")) + "</div></div>";
      h += '<div class="prow"><div class="pl"><div class="pt">Density</div>' +
        '<div class="pd">Compact fits more of a conversation on screen.</div></div>' +
        '<div class="pc">' + seg("density", [{ v: "comfy", l: "Comfortable" }, { v: "compact", l: "Compact" }], appearancePref("density", "comfy")) + "</div></div>";
      h += '<div class="prow"><div class="pl"><div class="pt">Accent</div>' +
        '<div class="pd">The thread colour: live replies, links, unread dots, the heatmap.</div></div>' +
        '<div class="pc"><div class="accents" role="group" aria-label="accent colour">' + Object.keys(ACCENTS).map(function(k){
          var on = appearancePref("accent", "cyan") === k;
          return '<button type="button" class="accentsw' + (on ? " on" : "") + '" data-accent="' + k + '" aria-pressed="' + on + '" title="' + k + '" style="--sw:' + ACCENTS[k][0] + '"></button>';
        }).join("") + "</div></div></div>";
      h += '<div class="prow"><div class="pl"><div class="pt">Motion</div><div class="pd">Reduce animations, or follow your operating system.</div></div><div class="pc">' + seg("motion", [{ v: "system", l: "System" }, { v: "reduce", l: "Reduced" }], appearancePref("motion", "system")) + "</div></div>";
      h += '<div class="sgrouph">Notifications · this device</div>';
      h += '<div class="prow"><div class="pl"><div class="pt">When a long turn finishes</div>' +
        '<div class="pd">A notification when an agent finishes something that took more than 20 seconds, while Loom is in the background.</div></div>' +
        '<div class="pc">' + seg("notifydone", [{ v: "on", l: "On" }, { v: "off", l: "Off" }], devicePref("notifyDone", true) ? "on" : "off") + "</div></div>";
      h += '<div class="prow"><div class="pl"><div class="pt">Chime</div>' +
        '<div class="pd">A soft two-note sound with it.</div></div>' +
        '<div class="pc">' + seg("chime", [{ v: "on", l: "On" }, { v: "off", l: "Off" }], devicePref("chime", false) ? "on" : "off") + "</div></div>";
      h += '<div id="projprefs"></div>';
      pane.innerHTML = h;
      mountSessionSettings(pane, pid);
      bindSeg("devmode", function(v){
        setDevMode(v === "dev");
        toast(v === "dev" ? "Developer mode on \u2014 every tool is back" : "Simple mode \u2014 just what you need");
        // redraw the app around the settings window, then this section with its new words
        if (state.rerender) state.rerender();
        drawNav(); renderPrefs();
      });
      bindSeg("notifydone", function(v){
        setDevicePref("notifyDone", v === "on");
        if (v === "on" && !window.loomNative && window.Notification && Notification.permission === "default") {
          try { Notification.requestPermission(); } catch (e) {}
        }
        toast(v === "on" ? "you’ll hear when long turns finish" : "finish notifications off");
      });
      bindSeg("chime", function(v){ setDevicePref("chime", v === "on"); if (v === "on") chime(); });
      bindSeg("motion", function(v){ try { localStorage.setItem("loomPref:motion", v); } catch (e) {} applyAppearance(); });
      bindSeg("textsize", function(v){ try { localStorage.setItem("loomPref:textsize", v); } catch (e) {} applyAppearance(); });
      bindSeg("density", function(v){ try { localStorage.setItem("loomPref:density", v); } catch (e) {} applyAppearance(); });
      Array.prototype.forEach.call(pane.querySelectorAll("[data-accent]"), function(b){
        b.onclick = function(){
          try { localStorage.setItem("loomPref:accent", b.getAttribute("data-accent")); } catch (e) {}
          Array.prototype.forEach.call(pane.querySelectorAll("[data-accent]"), function(x){ x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
          applyAppearance();
        };
      });
      bindSeg("theme", function(v){ setThemePref(v); });
      mountAppearance(pane);
      var pp = pane.querySelector('#projprefs');
      pp.innerHTML = pid ? '<div class="sgrouph">This project</div><p class="snote">Agents, memory, skills and project rules live in Project settings.</p><button class="btn outline" data-project-preferences>Open Project settings</button>' : '<p class="snote">Open a project to change its agents, memory and rules.</p>';
      var projectButton = pp.querySelector('[data-project-preferences]');
      if (projectButton) projectButton.onclick = function(){ close(); openProjectSettings(pid); };
      if (pid && !devMode()) {
        var basics = document.createElement('div');
        pp.appendChild(basics); mountProjectPreferences(basics, pid);
      }
    }

    // ---- Updates: is this Loom current, and bring it up to date -------------
    // Two different questions, and the answers come from different places: a
    // published release (every install has one to compare against) and, for a
    // checkout, how far its own tree is behind its remote.
    function renderUpdates(refresh){
      busy();
      sapi("/api/updates" + (refresh ? "?refresh=1" : "")).then(function(u){
        var g = u.git;
        var behind = g && g.behind ? g.behind : 0;
        var shortRev = (u.rev || "").slice(0, 7);
        var h = '<div class="setphead">Updates</div>' +
          '<div class="setpsub">Whether this Loom is current — the published release, the running build, and the code on disk.</div>';
        h += '<div class="pillrow">';
        if (u.behindRelease) h += '<span class="updpill warn">Loom ' + esc(u.latest) + " is out</span>";
        else if (u.latest) h += '<span class="updpill ok">Up to date</span>';
        else h += '<span class="updpill ok">Build ' + esc(shortRev || "unknown") + "</span>";
        if (u.root && behind > 0) h += '<span class="updpill warn">' + behind + " commit" + (behind > 1 ? "s" : "") + " behind</span>";
        h += '<button class="btn ghost sm" id="updcheck">Check again</button>';
        if (u.behindRelease && u.canApply) h += '<button class="btn primary sm" id="updnow">Update to ' + esc(u.latest) + "</button>";
        h += "</div>";
        h += '<dl class="abgrid"><dt>Version</dt><dd>' + esc(u.version) + "</dd>" +
          "<dt>Build</dt><dd>" + esc(shortRev || "—") + "</dd>" +
          "<dt>Installed</dt><dd>" + esc(u.install === "git" ? "git checkout" : u.install === "npm-global" ? "npm (global)" : "unknown") + "</dd>";
        if (u.latest) h += "<dt>Latest</dt><dd>" + esc(u.latest) + (u.release && u.release.url ? ' · <a href="' + esc(u.release.url) + '" target="_blank" rel="noopener">release notes</a>' : "") + "</dd>";
        if (u.root) h += "<dt>Source</dt><dd>" + esc(u.root) + "</dd>";
        if (g && g.branch) h += "<dt>Branch</dt><dd>" + esc(g.branch) + (g.ahead ? " (+" + g.ahead + " local)" : "") + "</dd>";
        h += "</dl>";
        if (u.behindRelease && u.canApply) {
          h += '<div class="snote">Update runs this, then restarts the daemon on the new build:</div>';
          h += '<code class="scmd">' + esc((u.steps || []).join("\n")) + "</code>";
        } else if (u.behindRelease && !u.canApply) {
          h += '<div class="snote">' + esc(u.refusal || "this install can’t update itself") + "</div>";
          if (u.release && u.release.url) h += '<code class="scmd">' + esc(u.release.url) + "</code>";
        } else if (u.root && behind > 0) {
          h += '<div class="snote">Your checkout is behind its remote, though the release matches. Pull and rebuild:</div>';
          h += '<code class="scmd">cd ' + esc(u.root) + " && git pull --ff-only && npm install && npm run build\nloom up --restart</code>";
        }
        if (u.changelog) {
          h += '<div class="sgrouph">Changes since ' + esc(u.version) + '</div>';
          (u.changelog.entries || []).forEach(function(entry){ h += '<div class="st">' + esc(entry.version) + '</div><pre class="scmd ops-output">' + esc(entry.notes) + '</pre>'; });
          if (!u.changelog.available) h += '<div class="snote">Changelog unavailable. Try again or open the release notes.</div>';
        }
        h += '<div class="updlog" id="updlog" style="display:none"></div>';
        pane.innerHTML = h;
        document.getElementById("updcheck").onclick = function(){ renderUpdates(true); };
        var go = document.getElementById("updnow");
        if (go) go.onclick = function(){ startUpdate(go, u); };
      }).catch(fail);
    }

    /**
     * Run the update, and stay useful while it runs: the daemon's own log
     * records already stream to every client, so the update's output is shown
     * where it happens. When the daemon goes down to come back on the new
     * build, the page waits for it and reloads itself.
     */
    function startUpdate(btn, u){
      askConfirm("Update Loom to " + u.latest + "?\n\nThis runs:\n" + (u.steps || []).join("\n") + "\n\nThe daemon restarts when it finishes.", { ok: "Update" })
        .then(function(ok){ if (ok) runUpdate(btn, u); });
    }
    function runUpdate(btn, u){
      btn.disabled = true;
      btn.textContent = "Updating…";
      var log = document.getElementById("updlog");
      if (log) { log.style.display = "block"; log.textContent = "starting…"; }
      state.updating = true;
      sapi("/api/updates/apply", { method: "POST", body: "{}" }).then(function(){
        if (log) log.textContent = "running " + (u.steps || []).join(" && ") + "…";
        waitForNewBuild();
      }).catch(function(e){
        state.updating = false;
        btn.disabled = false;
        btn.textContent = "Update to " + u.latest;
        if (log) log.textContent = e.message;
        toast(e.message);
      });
    }

    /** Poll /api/health until the daemon answers again, then reload onto it. */
    function waitForNewBuild(){
      var log = document.getElementById("updlog");
      var deadline = Date.now() + 15 * 60000;
      var wentDown = false;
      var t = setInterval(function(){
        fetch("/api/health").then(function(r){ return r.json(); }).then(function(h){
          if (!wentDown) return; // still the old daemon; wait for it to go
          clearInterval(t);
          if (log) log.textContent = "back on build " + String(h.rev || "").slice(0, 7) + " — reloading";
          setTimeout(function(){ location.reload(); }, 600);
        }).catch(function(){
          wentDown = true;
          if (log) log.textContent = "the daemon is restarting on the new build…";
        });
        if (Date.now() > deadline) {
          clearInterval(t);
          if (log) log.textContent = "the update is taking longer than expected — see the Console, or run loom up --restart";
        }
      }, 1500);
      state.timers.push(t);
    }

    // ---- Devices: paired clients, revoke, add -------------------------------
    function pairNewDevice(){
      var out = document.getElementById("devpairout");
      out.innerHTML = LOADER;
      sapi("/api/pair/new", { method: "POST", body: "{}" }).then(function(p){
        var mins = p.expiresAt ? Math.max(1, Math.round((p.expiresAt - Date.now()) / 60000)) : 10;
        var link = p.link || (p.url + "/#pair=" + p.token);
        out.innerHTML = '<div class="snote">On the other device, open <b>' + esc(p.url) +
          "</b> and it will pair automatically from this link. It works once and expires in about " + mins + " minutes.</div>" +
          (/[#&]relay=/.test(link) ? '<span class="cloudbadge">' + ICONS.cloud + "Works anywhere via Loom Cloud</span>" : "") +
          '<code class="scmd">' + esc(link) + "</code>";
      }).catch(function(e){
        // Only an admin client (the one holding the daemon's own token, i.e. the
        // desktop shell) may mint pairing tokens. A paired phone can't — say so,
        // and point at the CLI path that always works from this machine.
        var adminOnly = /admin/i.test(e.message || "");
        out.innerHTML = adminOnly
          ? '<div class="snote">Only an admin client can add a device from here. From a terminal on this machine:</div><code class="scmd">loom pair</code>'
          : '<div class="snote">' + esc(e.message) + "</div>";
      });
    }
    function revokeDevice(id){
      var me = id === state.clientId;
      askConfirm(me ? "Revoke THIS device? You\u2019ll be signed out and have to pair again."
        : "Revoke this device? Its token stops working immediately.", { ok: "Revoke", danger: true }).then(function(ok){
        if (!ok) return;
        sapi("/api/pair/clients/" + encodeURIComponent(id), { method: "DELETE" }).then(function(){
          if (me) { close(); logout(); return; }
          toast("device revoked");
          renderDevices();
        }).catch(function(e){ toast(e.message); });
      });
    }
    // Unused: not seen for 30 days, or never used a week after pairing. Every
    // re-pair mints a new entry, so these pile up; never this device.
    var DAY = 24 * 3600 * 1000;
    function isStale(c){
      if (c.id === state.clientId) return false;
      if (c.lastSeen) return Date.now() - c.lastSeen > 30 * DAY;
      return Date.now() - Number(c.createdAt || 0) > 7 * DAY;
    }
    function removeStale(list){
      askConfirm("Remove " + list.length + " unused device" + (list.length === 1 ? "" : "s") + "?\n\nTheir tokens stop working. Anything you still use can pair again in a minute.", { ok: "Remove them", danger: true })
        .then(function(ok){
          if (!ok) return;
          return Promise.all(list.map(function(c){ return sapi("/api/pair/clients/" + encodeURIComponent(c.id), { method: "DELETE" }).then(function(){ return true; }, function(){ return false; }); }))
            .then(function(results){ toast("Removed " + results.filter(Boolean).length + " of " + list.length + " unused devices"); renderDevices(); });
        });
    }
    function renderDevices(){
      busy();
      sapi("/api/pair/clients").then(function(d){
        var clients = (d.clients || []).slice().sort(function(a, b){
          return (Number(b.lastSeen) || Number(b.createdAt) || 0) - (Number(a.lastSeen) || Number(a.createdAt) || 0);
        });
        var stale = clients.filter(isStale);
        var h = '<div class="setphead">Devices</div>' +
          '<div class="setpsub">Every client paired to this Loom. Revoke one and its token stops working at once.</div>';
        h += '<div class="pillrow"><button class="btn primary sm" id="devpair">Pair a new device</button>' +
          (stale.length ? '<button class="btn ghost sm" id="devstale">Remove ' + stale.length + " unused</button>" : "") + '</div><div id="devpairout"></div>';
        if (!clients.length) h += '<div class="snote">No devices paired yet.</div>';
        clients.forEach(function(c){
          var me = c.id === state.clientId;
          h += '<div class="dev' + (isStale(c) ? " stale" : "") + '"><div class="di">' + ICONS.agents + "</div>" +
            '<div class="dn"><div class="dnt">' + esc(c.name || "device") + (me ? ' <span class="devme">this device</span>' : "") + "</div>" +
            '<div class="dnd">' + (c.lastSeen ? "last used " + rel(c.lastSeen) : "not used since pairing") + " \u00b7 paired " + rel(c.createdAt) + (c.push ? " \u00b7 push on" : "") + "</div></div>" +
            '<button class="btn ghost sm" data-revoke="' + esc(c.id) + '">Revoke</button></div>';
        });
        pane.innerHTML = h;
        document.getElementById("devpair").onclick = pairNewDevice;
        var ds = document.getElementById("devstale"); if (ds) ds.onclick = function(){ removeStale(stale); };
        Array.prototype.forEach.call(pane.querySelectorAll("[data-revoke]"), function(b){
          b.onclick = function(){ revokeDevice(b.getAttribute("data-revoke")); };
        });
      }).catch(fail);
    }

    // ---- Loom Cloud: the phone reaches this machine from any network ---------
    // The daemon holds a Supabase Realtime channel open and relays the phone's
    // requests through it, sealed end to end: the key travels only in the
    // pairing link's fragment, so Supabase carries ciphertext it cannot read.
    var cloudErr = "";
    function renderCloud(){
      busy();
      sapi("/api/cloud").then(drawCloud).catch(fail);
    }
    function drawCloud(c){
      c = c || {};
      var err = cloudErr || c.error || "";
      var h = '<div class="setphead">Loom Cloud</div>' +
        '<div class="setpsub">Reach this computer from your phone on any network. End-to-end encrypted \u2014 Supabase only relays ciphertext.</div>';
      h += '<div class="cloudst" id="cloudst">';
      if (c.connected) h += '<span class="updpill ok">Connected</span>';
      else if (c.enabled) h += '<span class="updpill warn">On \u00b7 not connected</span>';
      else h += '<span class="updpill" style="color:var(--muted-foreground);background:var(--muted)">Off</span>';
      if (c.enabled) h += '<span class="hintx">' + Number(c.clients || 0) + " phone" + (Number(c.clients) === 1 ? "" : "s") + " connected through the cloud</span>";
      h += "</div>";
      if (err) h += '<div class="snote" style="color:var(--err)">' + esc(err) + "</div>";
      if (c.stats) {
        h += '<dl class="abgrid"><dt>Requests</dt><dd>' + Number(c.stats.requests || 0) + "</dd>" +
          "<dt>Frames</dt><dd>" + Number(c.stats.frames || 0) + "</dd>" +
          "<dt>Rejected</dt><dd>" + Number(c.stats.rejected || 0) + "</dd></dl>";
      }
      // Loom's own relay project is the default, so there's nothing to fill
      // in; your own Supabase project is an option, not a prerequisite.
      var own = !!(c.supabaseUrl && c.supabaseUrl !== c.hostedUrl && c.hostedUrl);
      h += '<details class="cloudadv"' + (own ? " open" : "") + '><summary>Use your own Supabase project…</summary>';
      h += '<div class="cloudin">' +
        '<div class="field"><label for="cloudurl">Supabase URL</label>' +
        '<input id="cloudurl" placeholder="https://your-project.supabase.co" autocomplete="off" spellcheck="false" value="' + esc(c.supabaseUrl || "") + '"></div>' +
        '<div class="field"><label for="cloudkey">Anon key <span class="opt">' + (c.configured ? "\u2014 blank keeps the saved one" : "") + "</span></label>" +
        '<input id="cloudkey" type="password" placeholder="' + (c.configured ? "\u2022\u2022\u2022\u2022\u2022\u2022 saved" : "eyJhbGciOi\u2026") + '" autocomplete="off" spellcheck="false"></div>' +
        "</div></details>";
      h += '<div class="pillrow">' +
        '<button class="btn primary sm" id="cloudon">' + (c.enabled ? "Save & reconnect" : "Enable") + "</button>" +
        (c.enabled ? '<button class="btn ghost sm" id="cloudoff">Disable</button>' : "") +
        '<button class="btn ghost sm" id="cloudrot" title="a new channel and key">Rotate key</button></div>';
      h += '<div class="snote">After enabling, pair the phone again (Connect a phone): its link now carries the relay, and the pairing dialog says <b>Works anywhere via Loom Cloud</b>. Rotating the key signs out every phone that paired through the cloud.</div>';
      pane.innerHTML = h;
      cloudErr = "";
      function act(action, body, btn){
        btn.disabled = true;
        sapi("/api/cloud/" + action, { method: "POST", body: JSON.stringify(body || {}) })
          .then(function(s){ toast(action === "enable" ? (s.connected ? "Loom Cloud connected" : "Loom Cloud on") : action === "disable" ? "Loom Cloud off" : "new key \u2014 re-pair cloud phones"); drawCloud(s); })
          .catch(function(e){ cloudErr = e.message; toast(e.message); renderCloud(); });
      }
      document.getElementById("cloudon").onclick = function(){
        var url = document.getElementById("cloudurl").value.trim();
        var key = document.getElementById("cloudkey").value.trim();
        var body = {};
        if (url && url !== (c.supabaseUrl || "")) body.supabaseUrl = url;
        if (key) body.anonKey = key;
        act("enable", body, this);
      };
      var off = document.getElementById("cloudoff");
      if (off) off.onclick = function(){ act("disable", {}, off); };
      document.getElementById("cloudrot").onclick = async function(){
        if (!await askConfirm("Rotate the Loom Cloud key? Every phone paired through the cloud has to pair again.", { ok: "Rotate key", danger: true })) return;
        act("rotate", {}, this);
      };
    }

    // ---- Team: this machine on a Loom Team Hub (daemon/team.ts) --------------
    // Sign-in, teams, members, invites and keys. It edits the same state.team
    // Fleet draws from, so an action here repaints the Team block there too;
    // a teammate's frame repaints this pane, unless you're mid-typing.
    function teamSact(action, body){
      return sapi("/api/team/" + action, { method: "POST", body: JSON.stringify(body || {}) }).then(function(j){
        if (j && j.team) { state.team = j.team; state.teamErr = ""; teamNotify(true); }
        return j ? j.result : null;
      });
    }
    teamHooks().settings = function(force){
      if (cur !== "team" || !pane.isConnected || !state.team) return;
      if (!force && teamEditing(pane)) return;
      drawTeamSettings();
    };
    function renderTeam(){
      busy();
      // the hook above paints the pane from what arrives
      sapi("/api/team").then(function(j){ state.team = j; state.teamErr = ""; teamNotify(true); }).catch(fail);
    }
    // ---- the landing doctor (D62): is this repo set up to land safely? ------
    // Merge queue, required checks, workflows that run on merge_group. Run on
    // request (it asks GitHub); the one fix it makes is a PR, never a setting.
    var tdoc = null; // {loading} | {data} | {err}, plus {fix: {prUrl, files}} once asked
    function doctorHtml(){
      if (!pid) return "";
      var pr = (state.projects || []).filter(function(x){ return x.id === pid; })[0];
      var d = tdoc && tdoc.data;
      var icon = { ok: ICONS.check, warn: ICONS.alert, error: ICONS.x };
      var h = '<div class="sgrouph">Landing doctor</div><div class="tpol tdoc" data-tdoctor="' + esc(pid) + '">' +
        '<div class="tpolh">' + ICONS.shield + "<b>" + esc((pr && pr.name) || "This project") + "</b>" +
          (d ? "<small>" + esc((d.repo || "no GitHub repo") + " · " + d.branch) + "</small>" : "") + "</div>";
      if (!tdoc) h += '<div class="tpols">Checks the repo can land goal PRs safely: a merge queue or required checks on the default branch, and workflows that also run in the queue.</div>';
      else if (tdoc.loading) h += LOADER;
      else if (tdoc.err) h += '<div class="tpols" style="color:var(--err)">' + esc(tdoc.err) + "</div>";
      if (d) h += (d.findings || []).map(function(f){
        return '<div class="tdocf ' + esc(f.level) + '" data-tdocf="' + esc(f.level) + '">' + (icon[f.level] || ICONS.info) +
          "<span>" + esc(f.what) + (f.fix ? "<small>" + esc(f.fix) + "</small>" : "") + "</span></div>";
      }).join("");
      var fix = tdoc && tdoc.fix;
      if (fix) h += '<div class="tpols tdocpr">' + (fix.prUrl ? 'Opened <a href="' + esc(fix.prUrl) + '" target="_blank" rel="noreferrer">' + esc(fix.prUrl) + "</a>" : "Nothing to fix") +
        ((fix.files || []).length ? " — " + fix.files.map(function(f){ return "<code>" + esc(f) + "</code>"; }).join(", ") : "") + "</div>";
      h += '<div class="pillrow"><button class="btn outline sm" type="button" data-tdocrun' + (tdoc && tdoc.loading ? " disabled" : "") + ">" + (d ? "Check again" : "Run doctor") + "</button>" +
        (d && (d.fixable || []).length && !(fix && fix.prUrl) ? '<button class="btn primary sm" type="button" data-tdocfix>Open fix PR</button>' +
          '<span class="hintx">adds <b>merge_group:</b> to ' + d.fixable.length + " workflow" + (d.fixable.length === 1 ? "" : "s") + "</span>" : "") + "</div></div>";
      return h;
    }
    function wireDoctor(){
      var redraw = function(){ if (cur === "team" && pane.isConnected) drawTeamSettings(); };
      var run = pane.querySelector("[data-tdocrun]");
      if (run) run.onclick = function(){
        tdoc = { loading: true }; redraw();
        sapi("/api/projects/" + pid + "/team/doctor").then(function(j){ tdoc = { data: j }; }, function(err){ tdoc = { err: err.message || String(err) }; }).then(redraw);
      };
      var fx = pane.querySelector("[data-tdocfix]");
      if (fx) fx.onclick = function(){
        fx.disabled = true;
        sapi("/api/projects/" + pid + "/team/doctor/fix", { method: "POST", body: "{}" }).then(function(j){
          tdoc = { data: tdoc && tdoc.data, fix: j }; toast(j && j.prUrl ? "opened the fix PR" : "nothing to fix"); redraw();
        }).catch(function(err){ fx.disabled = false; toast(err.message); });
      };
    }
    // ---- this machine as a runner (D67, D74): admin-only, it's this daemon ----
    // Start/Stop take jobs from the hub; Pair makes the one-time link another
    // box joins with. Below, this project's runners that are mine, revocable.
    var trun = null, tpair = null, trShared = null; // status {loading}|{data}|{err}; the pairing link while shown; the toggle before Start
    function loadRunnerStatus(){
      trun = { loading: true, data: trun && trun.data };
      sapi("/api/runner").then(function(j){ trun = { data: j }; }, function(err){ trun = { err: err.message || String(err) }; })
        .then(function(){ if (cur === "team" && pane.isConnected) drawTeamSettings(); });
    }
    function runnerSact(action, body){
      return sapi("/api/runner/" + action, { method: "POST", body: JSON.stringify(body || {}) }).then(function(j){ loadRunnerStatus(); return j ? j.result : null; });
    }
    function runnerPanelHtml(){
      if (!trun) loadRunnerStatus();
      if (pid && !teamRunners[pid]) loadTeamRunners(pid); // the list below; paints again when it lands
      var d = (trun && trun.data) || null, cfg = (d && d.config) || {};
      var shared = trShared != null ? trShared : !!cfg.shared;
      var mine = pid ? ((teamRunners[pid] || {}).runners || []).filter(function(r){ return r.mine; }) : [];
      var h = '<div class="sgrouph">This machine as a runner</div><div class="tpol trunpanel" data-trunpanel>' +
        '<div class="tpolh">' + ICONS.orchestra + "<b>" + (d ? (d.running ? "Running" : "Stopped") : "Runner") + "</b>" +
          (d ? "<small>" + [cfg.shared ? "shared" : "personal", Number(cfg.capacity || 1) + " at a time", cfg.isolation || "", (cfg.kinds || []).join(", ")]
            .filter(Boolean).map(esc).join(" \u00b7 ") + "</small>" : "") + "</div>" +
        '<div class="tpols">Takes your goals from the hub \u2014 Start or Continue on runner, CI fixes while you\u2019re away \u2014 each in a fresh container with your agent logins and a GitHub token, nothing else. Usually an always-on box; this machine works too.</div>';
      if (!d && trun && trun.loading) h += LOADER;
      if (trun && trun.err) h += '<div class="tpols" style="color:var(--err)">' + esc(trun.err) + "</div>";
      if (d) h += (d.active || []).map(function(a){
        return '<div class="tdocf ok" data-tractive="' + esc(a.jobId) + '">' + ICONS.orchestra + "<span>" + esc(JOB_KIND[a.kind] || a.kind) + " \u00b7 <code>" + esc(a.repo || "") + "</code>" +
          (a.owner ? " for <b>" + esc(a.owner) + "</b>" : "") + "</span></div>";
      }).join("");
      if (d && d.lastError) h += '<div class="tdocf error">' + ICONS.x + "<span>" + esc(d.lastError) + "</span></div>";
      if (d && d.running && !d.token) h += '<div class="tdocf warn">' + ICONS.alert + "<span>No GitHub token for the runner<small>loom runner join takes a fine-grained token (contents and pull requests only), or uses gh auth</small></span></div>";
      h += '<label class="trsw"><input type="checkbox" data-trshared' + (shared ? " checked" : "") + "><span>Shared" +
        "<small>take teammates\u2019 goals when their repo\u2019s loom.team.json allows <code>runners.shared</code> \u2014 billed to you, shown in the feed</small></span></label>";
      h += '<div class="pillrow">' + (d && d.running ? '<button class="btn outline sm" type="button" data-trstop>Stop</button>' : '<button class="btn primary sm" type="button" data-trstart>Start</button>') +
        '<button class="btn outline sm" type="button" data-trpair>Pair a runner</button><span class="hintx">another box, with <b>loom runner join</b></span></div>';
      if (tpair) h += '<div class="tinv" data-trpairbox><div class="tinvw">' + ICONS.shield + "<span><b>It carries your team keys; send it like a password.</b> Whoever opens it can sign in as you on a runner and read every team goal. Use it once, on your own box.</span></div>" +
        '<div class="tinvrow"><input readonly class="tinvlink" aria-label="runner pairing link" value="' + esc(tpair) + '">' +
          '<button class="btn ghost sm" type="button" data-trpshow>Show</button>' +
          '<button class="btn outline sm" type="button" data-trpcopy>' + ICONS.copy + "Copy</button>" +
          '<button class="iconbtn" type="button" data-trphide title="forget this link" aria-label="forget this link">' + ICONS.x + "</button></div>" +
        "<span class=\"tinvx\">on the runner: <code class=\"trcmd\">loom runner join '\u2026'</code> " +
          '<button class="btn ghost xs" type="button" data-trpcmd>Copy command</button></span></div>';
      if (mine.length) h += '<div class="trsub">Your runners</div>' + mine.map(function(r){
        return '<div class="trn" data-trmine="' + esc(r.deviceId) + '"><span class="tnt"><span class="odot ' + (r.online ? "ok" : "off") + '"></span><b>' + esc(runnerName(r)) + "</b>" +
          (r.shared ? '<span class="tbdg">shared</span>' : "") + "<small>" + (esc((r.kinds || []).join(", ")) || "no agents yet") + " \u00b7 " + (r.online ? "online" : "seen " + rel(r.lastSeen)) + "</small></span>" +
          '<button class="btn ghost sm danger" type="button" data-trrevoke="' + esc(r.deviceId) + '" data-trlabel="' + esc(runnerName(r)) + '">Revoke</button></div>';
      }).join("");
      return h + "</div>";
    }
    function wireRunnerPanel(){
      var box = pane.querySelector("[data-trunpanel]"); if (!box) return;
      var redraw = function(){ if (cur === "team" && pane.isConnected) drawTeamSettings(); };
      var fail = function(b){ return function(err){ if (b) b.disabled = false; toast(err.message); }; };
      var sh = box.querySelector("[data-trshared]");
      if (sh) sh.onchange = function(){
        trShared = sh.checked;
        // running: restart with the new setting; stopped: it applies on Start
        if (trun && trun.data && trun.data.running) runnerSact("start", { shared: sh.checked }).then(function(){ toast(sh.checked ? "shared \u2014 takes teammates\u2019 goals" : "personal \u2014 your goals only"); }, fail(null));
      };
      var st = box.querySelector("[data-trstart]");
      if (st) st.onclick = function(){ st.disabled = true; runnerSact("start", trShared != null ? { shared: trShared } : {}).then(function(){ toast("runner started"); }, fail(st)); };
      var sp = box.querySelector("[data-trstop]");
      if (sp) sp.onclick = function(){ sp.disabled = true; runnerSact("stop").then(function(){ toast("runner stopped"); }, fail(sp)); };
      var pr = box.querySelector("[data-trpair]");
      if (pr) pr.onclick = function(){ pr.disabled = true; runnerSact("pair").then(function(r){ tpair = (r && r.link) || null; redraw(); }, fail(pr)); };
      var inp = box.querySelector("[data-trpairbox] .tinvlink");
      var ps = box.querySelector("[data-trpshow]");
      if (ps) ps.onclick = function(){ var on = inp.classList.toggle("shown"); ps.textContent = on ? "Hide" : "Show"; };
      var pc = box.querySelector("[data-trpcopy]"); if (pc) pc.onclick = function(){ inp.select(); copyText(tpair); };
      var pm = box.querySelector("[data-trpcmd]"); if (pm) pm.onclick = function(){ copyText("loom runner join '" + tpair + "'"); };
      var ph = box.querySelector("[data-trphide]"); if (ph) ph.onclick = function(){ tpair = null; redraw(); };
      Array.prototype.forEach.call(box.querySelectorAll("[data-trrevoke]"), function(b){
        b.onclick = async function(){
          var label = b.getAttribute("data-trlabel");
          if (!await askConfirm("Revoke " + label + "? It\u2019s removed from the hub and every team key rotates: your devices and teammates get the new key automatically; the runner can\u2019t read anything new.", { ok: "Revoke runner", danger: true })) return;
          b.disabled = true;
          runnerSact("revoke", { deviceId: b.getAttribute("data-trrevoke") }).then(function(){ toast("revoked " + label + " \u2014 team keys rotated"); if (pid) loadTeamRunners(pid, true); }, fail(b));
        };
      });
    }
    function drawTeamSettings(){
      var t = state.team || {}, teams = t.teams || [];
      var h = '<div class="setphead">Team</div>' +
        '<div class="setpsub">See what your teammates\u2019 agents are working on, live. Goal and task titles are end-to-end encrypted with the team key; prompts and transcripts never leave this machine.</div>';
      h += '<div class="cloudst" id="teamst">' + (t.signedIn
        ? '<span class="updpill ok">Signed in</span><span class="hintx"><b>' + esc(t.github) + "</b> on " + esc(t.hub) + "</span>"
        : '<span class="updpill" style="color:var(--muted-foreground);background:var(--muted)">Not signed in</span>') + "</div>";
      teams.forEach(function(tm){
        var owner = tm.role === "owner", members = tm.members || [];
        h += '<div class="sgrouph">' + esc(tm.name) + " \u00b7 " + esc(tm.role) + (tm.keyVersion != null ? " \u00b7 key v" + esc(tm.keyVersion) : "") + "</div>";
        h += '<div data-tsettings="' + esc(tm.id) + '">';
        members.forEach(function(m){
          var me = m.github === t.github;
          h += '<div class="dev tsetmem" data-tsmem="' + esc(m.github) + '">' + teamAvatar(m.github) +
            '<div class="dn"><div class="dnt">' + esc(m.github) + ' <span class="trole">' + esc(m.role) + "</span>" + (me ? ' <span class="devme">you</span>' : "") + "</div>" +
            '<div class="dnd">' + (m.name && m.name !== m.github ? esc(m.name) + " \u00b7 " : "") + Number(m.devices || 0) + " device" + (Number(m.devices) === 1 ? "" : "s") + "</div></div>" +
            (owner && !me ? '<button class="btn ghost sm danger" type="button" data-tremove="' + esc(m.id) + '" data-tteamid="' + esc(tm.id) + '" data-tlogin="' + esc(m.github) + '">Remove</button>' : "") + "</div>";
        });
        h += '<div class="snote">Repos: ' + ((tm.repos || []).map(function(r){ return "<b>" + esc(r) + "</b>"; }).join(", ") || "none shared yet") +
          ". A project is shared when you choose Shared, or automatically when its origin remote is one of these.</div>";
        // each of this machine's projects shared with this team, and the policy its repo sets
        (state.projects || []).forEach(function(pr){
          if (!teamShares[pr.id]) loadTeamShare(pr.id); // paints again when it lands
          var sh = teamShareOf(pr.id);
          if (sh.mode === "private" || !sh.team || sh.team.id !== tm.id) return;
          h += teamPolicyHtml(pr.id, pr.name + (sh.repo ? " \u00b7 " + sh.repo : ""));
        });
        h += teamInviteHtml(tm.id);
        h += '<div class="pillrow">' +
          (tm.role !== "viewer" ? '<button class="btn primary sm" type="button" data-tinvite="' + esc(tm.id) + '">Invite</button>' : "") +
          (owner ? '<button class="btn ghost sm" type="button" data-trotate="' + esc(tm.id) + '">Rotate key</button>' : "") +
          '<button class="btn ghost sm" type="button" data-tleave="' + esc(tm.id) + '">Leave</button></div></div>';
      });
      h += doctorHtml();
      if (t.signedIn) h += runnerPanelHtml();
      // your teams first; then making or joining another
      if (!t.signedIn) {
        // The hosted hub first: one button, your GitHub account. The form
        // below is for teams running their own loom hub.
        h += '<div class="sgrouph">Sign in</div>' +
          '<div class="pillrow"><button class="btn primary sm" type="button" id="tghsign">' + ICONS.github + "Sign in with GitHub</button>" +
          '<span class="hintx" id="tghnote">Uses the hosted Loom Team Hub. Only titles you share are sent, encrypted.</span></div>' +
          '<div class="sgrouph">Or use your own hub</div><div class="cloudin">' +
          teamField("Hub URL", "hub", 'class="mono" placeholder="https://hub.example.com"') +
          teamField('GitHub login <span class="opt">\u2014 blank uses the gh CLI\u2019s</span>', "cgh", 'placeholder="your GitHub username"') +
          teamField('Join secret <span class="opt">if the hub has one</span>', "csec", 'type="password"') + "</div>" +
          '<div class="pillrow"><button class="btn primary sm" type="button" data-tsignin>Sign in</button>' +
          '<span class="hintx">No hub yet? Run <b>loom hub --secret &lt;s&gt;</b> where your team can reach it.</span></div>';
      } else {
        h += '<div class="sgrouph">Create a team</div><div class="cloudin">' + teamField("Team name", "name", 'placeholder="e.g. Acme"') + "</div>" +
          '<div class="pillrow"><button class="btn outline sm" type="button" data-tcreate>Create team</button></div>';
      }
      h += '<div class="sgrouph">Join a team</div><div class="cloudin">' +
        teamField("Invite link", "link", 'class="mono" placeholder="https://\u2026/join/#\u2026"') + "</div>" +
        '<div class="pillrow"><button class="btn outline sm" type="button" data-tjoin>Join team</button>' +
        '<span class="hintx">' + (t.signedIn ? "The link names its hub; you join as " + esc(t.github) + "." : "Signs in to the link\u2019s hub with the login and secret above.") + "</span></div>";
      pane.innerHTML = h;
      var ghb = document.getElementById("tghsign");
      if (ghb) ghb.onclick = function(){
        var note = document.getElementById("tghnote");
        ghb.disabled = true;
        // Open the tab now, inside the click: a window opened after the
        // request comes back is a popup, and browsers block it silently.
        // (The desktop app hands every outside link to your real browser and
        // blocks nothing, so there it opens the URL itself once it has it.)
        var electron = isElectron();
        var win = null;
        if (!electron) { try { win = window.open("about:blank", "_blank"); } catch (e) { win = null; } }
        sapi("/api/team/hosted-signin", { method: "POST", body: "{}" }).then(function(j){
          if (j && j.url) {
            if (electron) window.open(j.url, "_blank");
            else if (win && !win.closed) { try { win.opener = null; } catch (e) {} win.location.href = j.url; }
            else if (note) { note.innerHTML = 'Your browser blocked the sign-in window — <a href="' + esc(j.url) + '" target="_blank" rel="noopener">open it here</a>.'; return; }
          }
          if (note) note.textContent = "Finish signing in with GitHub in the browser tab that opened — this page updates on its own.";
          // wait for the session to land (the daemon holds the callback)
          var tries = 0;
          var iv = setInterval(function(){
            if (++tries > 300 || !document.getElementById("tghsign")) { clearInterval(iv); return; }
            sapi("/api/team/hosted-signin").then(function(st){
              if (st && st.error) { clearInterval(iv); ghb.disabled = false; if (note) note.textContent = "Sign-in didn’t finish: " + st.error; return; }
              return sapi("/api/team").then(function(tt){ if (tt && tt.signedIn) { clearInterval(iv); state.team = tt; toast("signed in as " + (tt.github || "you")); renderTeam(); } });
            }).catch(function(){});
          }, 2000);
        }).catch(function(e){ if (win && !win.closed) win.close(); ghb.disabled = false; if (note) note.textContent = e.message; });
      };
      wireTeamForms(pane, teamSact);
      wireTeamInvites(pane, teamSact);
      wireDoctor();
      wireRunnerPanel();
      var nameOf = function(id){ var x = teams.filter(function(y){ return y.id === id; })[0]; return x ? x.name : "the team"; };
      var kvOf = function(id){ var x = teams.filter(function(y){ return y.id === id; })[0]; return x && x.keyVersion != null ? Number(x.keyVersion) : 0; };
      Array.prototype.forEach.call(pane.querySelectorAll("[data-tremove]"), function(b){
        b.onclick = async function(){
          var id = b.getAttribute("data-tteamid"), who = b.getAttribute("data-tlogin");
          if (!await askConfirm("Remove " + who + " from " + nameOf(id) + "?\n\nThe team key rotates to v" + (kvOf(id) + 1) + ": " + who +
            " keeps what they already saw, but can\u2019t read anything new. Everyone else\u2019s devices get the new key automatically.", { ok: "Remove member", danger: true })) return;
          b.disabled = true;
          teamSact("remove", { userId: b.getAttribute("data-tremove"), teamId: id })
            .then(function(r){ toast("removed " + who + " \u2014 key rotated to v" + ((r && r.keyVersion) || "?")); })
            .catch(function(e){ b.disabled = false; toast(e.message); });
        };
      });
      Array.prototype.forEach.call(pane.querySelectorAll("[data-trotate]"), function(b){
        b.onclick = async function(){
          var id = b.getAttribute("data-trotate");
          if (!await askConfirm("Rotate the key for " + nameOf(id) + "? Every member\u2019s device is sent the new key; anything published from now on is sealed with it.", { ok: "Rotate key", danger: true })) return;
          b.disabled = true;
          teamSact("rotate", { teamId: id })
            .then(function(r){ toast("key rotated to v" + ((r && r.keyVersion) || "?")); })
            .catch(function(e){ b.disabled = false; toast(e.message); });
        };
      });
      Array.prototype.forEach.call(pane.querySelectorAll("[data-tleave]"), function(b){
        b.onclick = async function(){
          var id = b.getAttribute("data-tleave");
          if (!await askConfirm("Leave " + nameOf(id) + "? You stop seeing its sessions and feed, and your projects stop publishing to it.", { ok: "Leave team", danger: true })) return;
          b.disabled = true;
          teamSact("leave", { teamId: id })
            .then(function(){ delete teamInvites[id]; toast("left " + nameOf(id)); })
            .catch(function(e){ b.disabled = false; toast(e.message); });
        };
      });
    }

    // ---- About --------------------------------------------------------------
    function renderAliases(){
      busy();
      sapi("/api/aliases").then(function(r){
        pane.innerHTML = '<div class="snote">Aliases on this computer. Arguments are passed literally to Loom; built-in commands take precedence.</div>' +
          '<div id="aliasrows">' + Object.keys(r.aliases).map(function(name){
            return '<div class="psrow"><div class="psinfo"><b>' + esc(name) + '</b><code>' + esc(r.aliases[name].join(" ")) + '</code></div><button class="btn xs outline" data-alias-rm="' + esc(name) + '">Remove</button></div>';
          }).join("") + '</div><div class="field"><label for="aliasname">Name</label><input id="aliasname" placeholder="review"></div>' +
          '<div class="field"><label for="aliasargs">Command arguments, one per line</label><textarea id="aliasargs" placeholder="send&#10;--wait&#10;Review my changes"></textarea></div>' +
          '<button class="btn outline" id="aliassave">Save alias</button><div class="snote" id="aliaserror" role="status"></div>';
        function change(method, body){
          sapi("/api/aliases", { method: method, body: JSON.stringify(body) }).then(renderAliases).catch(function(e){
            var out = pane.querySelector("#aliaserror"); if (out) out.textContent = e.message;
          });
        }
        pane.querySelector("#aliassave").onclick = function(){
          change("PUT", { name: pane.querySelector("#aliasname").value.trim(), args: pane.querySelector("#aliasargs").value.split("\n") });
        };
        Array.prototype.forEach.call(pane.querySelectorAll("[data-alias-rm]"), function(b){ b.onclick = function(){ change("DELETE", { name: b.getAttribute("data-alias-rm") }); }; });
      }).catch(fail);
    }

    function renderAbout(){
      busy();
      sapi("/api/health").then(function(hh){
        var shortRev = (hh.rev || "").slice(0, 7);
        var h = '<div class="abhead"><div class="abmark">lo<b>om</b></div>' +
          '<div><div style="font-size:13px;font-weight:600">Agent orchestration</div>' +
          '<div class="abver">v' + esc(hh.version) + " \u00b7 " + esc(shortRev) + "</div></div></div>";
        h += '<div class="setpsub">One thread, many agents \u2014 they share a working tree, a baton, and a brain.</div>';
        h += '<dl class="abgrid"><dt>Version</dt><dd>' + esc(hh.version) + "</dd>" +
          "<dt>Build</dt><dd>" + esc(hh.rev || "\u2014") + "</dd>" +
          "<dt>Terminal</dt><dd>" + esc(hh.terminal || "\u2014") + "</dd></dl>";
        h += '<div class="ablinks">' +
          '<a href="https://github.com/nickthelegend/loom" target="_blank" rel="noreferrer">' + ICONS.github + "GitHub</a>" +
          '<a href="https://github.com/nickthelegend/loom/blob/main/README.md" target="_blank" rel="noreferrer">' + ICONS.info + "Docs</a></div>";
        h += '<div class="setpsub" style="margin-top:16px">Brand marks by @lobehub/icons. The memory layer follows mem0.</div>';
        pane.innerHTML = h;
      }).catch(fail);
    }

    // ---- Slack & Discord: your agents in the team conversation (daemon/chat-bridge.ts) ----
    // The bot runs here, with your own tokens — Slack over Socket Mode, Discord over its gateway —
    // so nothing needs a public URL. Approach credit: Nuphos / openab.
    function renderBridges(){
      busy();
      sapi("/api/bridges").then(drawBridges).catch(fail);
    }
    function drawBridges(b){
      var h = '<div class="setphead">Slack &amp; Discord</div>' +
        '<div class="setpsub">Mention the bot and follow its current tool in the thread, then its final answer. It runs on this computer with your own bot — nothing hosted in between, no public URL.</div>';
      [["slack", "Slack", "xoxb-…", true], ["discord", "Discord", "bot token", false]].forEach(function(x){
        var p = x[0], c = b[p], st = c && c.status;
        var pill = !c ? '<span class="updpill" style="color:var(--muted-foreground);background:var(--muted)">Not set up</span>'
          : !c.enabled ? '<span class="updpill" style="color:var(--muted-foreground);background:var(--muted)">Off</span>'
          : st && st.connected ? '<span class="updpill ok">Connected</span>' : '<span class="updpill warn">' + esc((st && st.error) || "Connecting") + "</span>";
        h += '<div class="sgrouph">' + x[1] + " " + pill + (st ? '<span class="hintx">heard ' + Number(st.heard || 0) + " · ignored " + Number(st.ignored || 0) + "</span>" : "") + "</div>";
        h += '<div class="cloudin">' +
          '<div class="field"><label>Bot token' + (c ? ' <span class="opt">— blank keeps ' + esc(c.botToken) + "</span>" : "") + '</label><input data-b="' + p + '-bot" type="password" placeholder="' + x[2] + '" autocomplete="off" spellcheck="false"></div>' +
          (x[3] ? '<div class="field"><label>App-level token (Socket Mode)' + (c && c.appToken ? ' <span class="opt">— blank keeps ' + esc(c.appToken) + "</span>" : "") + '</label><input data-b="slack-app" type="password" placeholder="xapp-…" autocomplete="off" spellcheck="false"></div>' : "") +
          '<div class="field"><label>Listens to <span class="opt">user ids, comma-separated — required</span></label><input data-b="' + p + '-users" value="' + esc(c ? (c.users || []).join(", ") : "") + '" spellcheck="false"></div>' +
          '<label class="trsw"><input type="checkbox" data-b="' + p + '-same-approvers"' + (!c || c.approvers === undefined ? ' checked' : '') + '><span>Let everyone listed above answer approvals</span></label>' +
          '<div class="field"><label>Approvers <span class="opt">user ids, comma-separated; empty = nobody</span></label><input data-b="' + p + '-approvers" value="' + esc(c ? (c.approvers || []).join(", ") : "") + '"' + (!c || c.approvers === undefined ? ' disabled' : '') + ' spellcheck="false"></div>' +
          '<div class="field"><label>In channels <span class="opt">ids; blank = any channel the bot is in</span></label><input data-b="' + p + '-channels" value="' + esc(c ? (c.channels || []).join(", ") : "") + '" spellcheck="false"></div>' +
          (p === "discord" ? '<div class="field"><label>Orchestra progress channel <span class="opt">one thread per run; blank disables</span></label><input data-b="discord-orchestra" value="' + esc((c && c.orchestraChannel) || "") + '"></div>' : '<p class="hintx">Add a /loom slash command with commands scope in your Slack app. /loom &lt;goal&gt; starts Orchestra on this bridge’s project.</p>') +
          '<div class="field"><label>Project <span class="opt">blank = the only one</span></label><input data-b="' + p + '-project" value="' + esc((c && c.project) || "") + '" spellcheck="false"></div>' +
          "</div>" +
          '<div class="pillrow"><button class="btn primary sm" data-save="' + p + '">' + (c && c.enabled ? "Save & reconnect" : "Connect") + "</button>" +
          (c && c.enabled ? '<button class="btn ghost sm" data-off="' + p + '">Turn off</button>' : "") +
          (c ? '<button class="btn ghost sm" data-forget="' + p + '">Forget</button>' : "") + "</div>";
      });
      h += '<div class="snote">Slack: turn on Socket Mode, give the bot <code>app_mentions:read</code>, <code>channels:history</code>, <code>chat:write</code> and <code>im:history</code>, and make an app-level token with <code>connections:write</code>. Discord: turn on the Message Content intent. Enable Slack Interactivity &amp; Shortcuts for approval buttons. Only the people you list are heard; approvers can Allow / Deny in the channel, with their names recorded.</div>';
      pane.innerHTML = h;
      var val = function(k){ var i = pane.querySelector('[data-b="' + k + '"]'); return i ? i.value.trim() : ""; };
      ["slack", "discord"].forEach(function(p){
        var same = pane.querySelector('[data-b="' + p + '-same-approvers"]');
        same.onchange = function(){ pane.querySelector('[data-b="' + p + '-approvers"]').disabled = same.checked; };
      });
      Array.prototype.forEach.call(pane.querySelectorAll("[data-save]"), function(btn){
        btn.onclick = function(){
          var p = btn.getAttribute("data-save"), body = { enabled: true, users: val(p + "-users"), channels: val(p + "-channels"), project: val(p + "-project") };
          if (p === "discord") body.orchestraChannel = val("discord-orchestra");
          body.approvers = pane.querySelector('[data-b="' + p + '-same-approvers"]').checked ? null : val(p + "-approvers");
          if (val(p + "-bot")) body.botToken = val(p + "-bot");
          if (p === "slack" && val("slack-app")) body.appToken = val("slack-app");
          btn.disabled = true;
          sapi("/api/bridges/" + p, { method: "PUT", body: JSON.stringify(body) })
            .then(function(r){ toast(r.status && r.status.connected ? p + " connected" : p + " saved — connecting"); renderBridges(); })
            .catch(function(e){ toast(e.message); btn.disabled = false; });
        };
      });
      Array.prototype.forEach.call(pane.querySelectorAll("[data-off]"), function(btn){
        btn.onclick = function(){ var p = btn.getAttribute("data-off"); sapi("/api/bridges/" + p, { method: "PUT", body: JSON.stringify({ enabled: false }) }).then(renderBridges).catch(function(e){ toast(e.message); }); };
      });
      Array.prototype.forEach.call(pane.querySelectorAll("[data-forget]"), function(btn){
        btn.onclick = function(){ var p = btn.getAttribute("data-forget"); sapi("/api/bridges/" + p, { method: "DELETE" }).then(renderBridges).catch(function(e){ toast(e.message); }); };
      });
    }

    function render(){
      gen++;
      if (cur === "diagnostics") renderDiag();
      else if (cur === "models") renderModelRouting(pane, pid, sapi);
      else if (cur === "shortcuts") renderShortcuts(pane);
      else if (cur === "ops") renderOps(pane, sapi, pid);
      else if (cur === "preferences") renderPrefs();
      else if (cur === "updates") renderUpdates();
      else if (cur === "devices") renderDevices();
      else if (cur === "accounts") renderAccounts();
      else if (cur === "aliases") renderAliases();
      else if (cur === "agentskills") renderAgentSkills();
      else if (cur === "cloud") renderCloud();
      else if (cur === "integrations") renderIntegrationSettings(pane, sapi);
      else if (cur === "bridges") renderBridges();
      else if (cur === "team") renderTeam();
      else if (cur === "about") renderAbout();
      else renderSetup();
    }
    drawNav();
    render();
    return function(){ if (scrim.isConnected) close(); };
  }

  // The sidebar foot and the first-run nudge open Settings on its Setup section.
  function openSetupModal(automatic){
    if (automatic === true) openStartupDialog(function(){ return openSettingsModal("setup"); });
    else openSettingsModal("setup");
  }



  function mountProjectPreferences(pp, pid){
    var pane = pp;
    function seg(name, opts, val){
      return '<div class="seg" data-seg="' + name + '">' + opts.map(function(o){
        return '<button data-val="' + o.v + '" class="' + (o.v === val ? "on" : "") + '">' + esc(o.l) + "</button>";
      }).join("") + "</div>";
    }
    function bindSeg(name, fn){
      var box = pane.querySelector('[data-seg="' + name + '"]');
      if (!box) return;
      Array.prototype.forEach.call(box.querySelectorAll("button"), function(b){
        b.onclick = function(){
          if (b.classList.contains("on")) return;
          Array.prototype.forEach.call(box.querySelectorAll("button"), function(x){ x.classList.remove("on"); });
          b.classList.add("on");
          fn(b.getAttribute("data-val"));
        };
      });
    }

    function patchCfg(body, message){
      api('/api/projects/' + encodeURIComponent(pid) + '/config', { method: 'PATCH', body: JSON.stringify(body) })
        .then(function(){ if (message) toast(message); if (pp.isConnected) mountProjectPreferences(pp, pid); })
        .catch(function(e){ toast(e.message); });
    }
      pp.innerHTML = LOADER;
      api("/api/projects/" + pid + "/config").then(function(cfg){
        var pname = state.project && state.project.name ? state.project.name : "this project";
        var hh = '<div class="sgrouph">Brain \u00b7 ' + esc(pname) + "</div>";
        if (devMode()) hh += '<div class="prow"><div class="pl"><div class="pt">Native context continuity</div>' +
          '<div class="pd">Sequential Codex, Claude Code and OpenCode switching with per-chat sessions, protected user context and delivery diagnostics. Uses SQLite search; helpers and local inference are disabled. Bridges and parallel execution are not supported in this mode.</div></div>' +
          '<div class="pc">' + seg("continuity", [{ v: "on", l: "On" }, { v: "off", l: "Off" }], cfg.brain.continuity ? "on" : "off") + "</div></div>";
        if (!cfg.brain.continuity) {
          hh += '<div class="prow"><div class="pl"><div class="pt">Memory extractor</div>' +
            '<div class="pd">After each turn a small model reads what changed and files what\u2019s worth keeping. Off means the brain holds only what you write by hand.</div></div>' +
            '<div class="pc">' + seg("extractor", [{ v: "auto", l: "Auto" }, { v: "off", l: "Off" }], cfg.brain.extractor) + "</div></div>";
          // Which model does the reading: Claude Haiku runs on your Claude plan,
          // every turn; a free or local model keeps that usage for your own work.
          if (cfg.brain.extractor !== "off") hh += '<div class="prow"><div class="pl"><div class="pt">Extractor model</div>' +
            '<div class="pd" id="extmodelnote">Claude Haiku uses your Claude plan on every turn, whichever agent took it. A local Ollama model costs nothing; OpenRouter\u2019s free models share its daily cap.</div></div>' +
            '<div class="pc"><select id="extmodel"><option value="">' + esc(cfg.brain.model || "haiku") + "</option></select></div></div>";
          if (devMode()) hh += '<div class="prow"><div class="pl"><div class="pt">Semantic retrieval</div>' +
            '<div class="pd">Finds memories that mean the same thing in different words — “how does login work” reaching a note about JWKS. Needs a local model runtime Loom doesn’t ship: <code>npm i -g @huggingface/transformers</code> (~470MB once), then a 23MB model downloads on first use. Without it, retrieval is the three lexical channels it has always been.</div></div>' +
            '<div class="pc">' + seg("semantic", [{ v: "on", l: "On" }, { v: "off", l: "Off" }], cfg.brain.semantic ? "on" : "off") + "</div></div>";
          if (devMode()) hh += '<div class="sgrouph">Handoffs</div>';
          if (devMode()) hh += '<div class="prow"><div class="pl"><div class="pt">Brief style</div>' +
            '<div class="pd">How the baton note is written when one agent hands to the next. Template is instant and free; LLM distills it with a small Claude.</div></div>' +
            '<div class="pc">' + seg("projection", [{ v: "template", l: "Template" }, { v: "llm", l: "LLM" }], cfg.projection.mode) + "</div></div>";
        }
        if (devMode()) hh += '<div class="prow"><div class="pl"><div class="pt">Loom tools for agents</div>' +
          '<div class="pd">Give the agents Loom runs here the Loom MCP tools: start agents on other models, message them, run an Orchestra, search and add to the brain. Each turn gets its own credential that can only read this project and use those tools. Orchestra workers always get them.</div></div>' +
          '<div class="pc">' + seg("loomtools", [{ v: "on", l: "On" }, { v: "off", l: "Off" }], cfg.loomTools ? "on" : "off") + "</div></div>";
        var agents = cfg.agents || [];
        hh += '<div class="prow"><div class="pl"><div class="pt">Default agent</div>' +
          '<div class="pd">Who receives a message when nobody holds the baton.</div></div>' +
          '<div class="pc"><select id="defagent"><option value="">First available</option>' +
          agents.map(function(a){ return '<option value="' + esc(a.id) + '"' + (a.id === cfg.defaultAgent ? " selected" : "") + ">" + esc(a.id) + "</option>"; }).join("") +
          "</select></div></div>";
        pp.innerHTML = hh;
        if (devMode()) renderAgenticTools(pp, pid);
        bindSeg("continuity", function(v){ patchCfg({ brain: { continuity: v === "on" } }, "Native continuity " + v); });
        bindSeg("extractor", function(v){ patchCfg({ brain: { extractor: v } }, v === "off" ? "Extractor off" : "Extractor on"); });
        bindSeg("loomtools", function(v){ patchCfg({ loomTools: v === "on" }, v === "on" ? "Agents here can use Loom's tools" : "Loom tools off for this project"); });
        var ext = pp.querySelector("#extmodel");
        if (ext) {
          var cur = cfg.brain.model || "haiku";
          var fill = function(opts){
            if (!opts.some(function(o){ return o[0] === cur; })) opts.push([cur, cur]);
            ext.innerHTML = opts.map(function(o){ return '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("");
          };
          fill([["haiku", "Claude Haiku \u2014 your Claude plan"]]);
          api("/api/providers").then(function(r){
            var on = {}; (r.providers || []).forEach(function(p){ if (p.configured) on[p.id] = true; });
            var opts = [["haiku", "Claude Haiku \u2014 your Claude plan"]];
            if (on.openrouter) opts.push(["openrouter/pool:free", "OpenRouter free models (daily cap)"]);
            if (!on.ollama) return fill(opts);
            return api("/api/models?provider=ollama").then(function(m){
              (m.models || []).slice(0, 20).forEach(function(x){ var id = x.id || x; opts.push(["ollama/" + id, "Ollama \u00b7 " + id + " (local, free)"]); });
              fill(opts);
            }).catch(function(){ fill(opts); });
          }).catch(function(){});
          ext.onchange = function(){ patchCfg({ brain: { model: ext.value } }, "Extractor model: " + ext.value); };
        }
        bindSeg("semantic", function(v){
          patchCfg({ brain: { semantic: v === "on" } },
            v === "on" ? "Semantic retrieval on — it warms up in the background" : "Semantic retrieval off");
        });
        bindSeg("projection", function(v){ patchCfg({ projection: { mode: v } }, "Briefs: " + v); });
        pp.querySelector("#defagent").onchange = function(){ patchCfg({ defaultAgent: this.value }, "Default agent saved"); };
      }).catch(function(e){ pp.innerHTML = '<div class="snote">' + esc(e.message) + "</div>"; });
  }

  // Per-project settings: toggle agents on/off and set each agent's role. Every
  // change lands on .loom/config.json and re-renders the fleet everywhere.
  function openProjectSettings(pid){
    dismissStartupDialogs();
    if (document.querySelector(".scrim")) return;
    var scrim = document.createElement("div"); scrim.className = "scrim";
    scrim.innerHTML = '<div class="modal psetmodal"><div class="modalhead">Project settings<button class="iconbtn" id="psx" aria-label="close">' + ICONS.x + '</button></div><div class="modalbody" id="psbody"><div class="loader"><i></i><i></i><i></i><i></i></div></div></div>';
    document.body.appendChild(scrim);
    registerProjectHelp(scrim, pid);
    var close = openDialog(scrim, { label: "Project settings", onClose: function(){ delete teamHooks().pset; } });
    document.getElementById("psx").onclick = close;
    function afterChange(){
      load();
      if (state.refreshProjects) state.refreshProjects();
      if (state.selectProject && state.project && state.project.id === pid) state.selectProject(pid);
    }
    function renderBody(p){
      var body = document.getElementById("psbody"); if (!body) return;
      var agents = p.agents || [];
      var roleOpts = ["planner", "builder", "reviewer", "executor", "researcher", "general"];
      var rows = agents.map(function(a){
        var on = a.enabled !== false;
        var opts = roleOpts.slice();
        if (a.role && opts.indexOf(a.role) < 0) opts.push(a.role);
        var roleSel = '<select class="psrole" data-agent="' + esc(a.id) + '"' + (on ? "" : " disabled") + ">" +
          opts.map(function(r){ return '<option value="' + esc(r) + '"' + (r === a.role ? " selected" : "") + ">" + esc(r) + "</option>"; }).join("") + "</select>";
        return '<div class="psrow' + (on ? "" : " off") + '">' +
          '<label class="psswitch" aria-label="toggle ' + esc(a.id) + '"><input type="checkbox" class="psen" data-agent="' + esc(a.id) + '"' + (on ? " checked" : "") + (a.holdsBaton ? " disabled" : "") + '><span class="pssl"></span></label>' +
          '<div class="psinfo"><div class="psname">' + esc(a.id) + (a.holdsBaton ? ' <span class="psbaton">baton</span>' : "") + '</div><div class="pskind">' + esc(a.kind) + (a.model ? " \u00b7 " + esc(a.model) : "") + "</div></div>" +
          '<div class="psrolewrap"><span class="pslabel">role</span>' + roleSel +
          '<button type="button" class="btn xs ' + (a.instructions ? "outline psinstr on" : "ghost psinstr") + '" data-instr="' + esc(a.id) + '" title="' +
            esc(a.instructions ? "Standing instructions: " + a.instructions.slice(0, 160) : "Add standing instructions this agent gets before every turn") + '">' +
            ICONS.pencil + (a.instructions ? "Instructions" : "Instruct") + "</button>" +
          '<button type="button" class="btn xs ghost psinstr" data-avatar="' + esc(a.id) + '" title="' + (a.avatar ? "change its picture" : "give this agent a picture") + '">' +
            (avatarSrc(a.avatar) ? '<img class="psav" src="' + esc(avatarSrc(a.avatar)) + '" alt="">' : ICONS.camera) + (a.avatar ? "Picture" : "Picture") + "</button>" +
          (a.avatar ? '<button type="button" class="btn xs ghost" data-avatarx="' + esc(a.id) + '" title="remove its picture" aria-label="remove picture">' + ICONS.x + "</button>" : "") +
          (a.kind === "model" ? '<button type="button" class="btn xs ghost psinstr" data-sampling="' + esc(a.id) + '" title="' +
            esc("Temperature " + (a.sampling && a.sampling.temperature != null ? a.sampling.temperature : "default") + " · max tokens " + (a.sampling && a.sampling.maxTokens ? a.sampling.maxTokens : "default")) + '">' +
            ICONS.gear + "Sampling</button>" : "") +
          '<button type="button" class="btn xs ghost psinstr" data-check="' + esc(a.id) + '" title="is it installed, signed in, and is its model there? No prompt is sent">' + ICONS.check + "Check</button>" +
          "</div></div>" + '<div class="pscheck" data-chkout="' + esc(a.id) + '"></div>';
      }).join("");
      body.innerHTML = '<div class="pshdr"><div class="psproj">' + esc(p.name) + '</div><div class="obsub">' + agents.length + " agents \u00b7 baton " + esc(p.holder || "\u2014") + "</div></div>" +
        '<div class="psrow"><span class="psinfo">Project config</span><button class="btn xs outline" id="psvalidate">Validate config</button></div><div class="pshint psvalidation" id="psvalidation" role="status"></div>' +
        '<div class="pssec">Agents \u2014 switch on/off, set each role</div><div class="psrows">' + rows + "</div>" +
        '<div class="pshint">Off agents stay in the roster but can\u2019t take turns or hold the baton. Changes land on the next turn \u2014 no restart. You can\u2019t switch off the baton holder; hand it off first.</div>' +
        '<div class="pssec" style="margin-top:14px">Tools \u2014 skills and MCP servers</div><div class="psrows">' +
          '<div class="psrow"><div class="psinfo"><div class="psname">Skills</div><div class="pskind" id="psskills">instructions your agents load for this project</div></div>' +
            '<button type="button" class="btn xs outline" data-pstools="skills">' + ICONS.spark + "Manage</button></div>" +
          '<div class="psrow"><div class="psinfo"><div class="psname">MCP servers</div><div class="pskind" id="psmcps">tools Claude Code and Codex can call \u2014 GitHub, Linear, Slack, databases</div></div>' +
            '<button type="button" class="btn xs outline" data-pstools="mcp">' + ICONS.plug + "Manage</button></div></div>" +
        '<div class="pssec" style="margin-top:14px">Policies \u2014 all off by default</div>' +
        '<div class="psrows" id="pspolicies"><div class="loader"><i></i><i></i><i></i><i></i></div></div>' +
        '<div class="pssec" style="margin-top:14px">Team</div><div id="psteam">' + LOADER + "</div>" +
        '<div class="pssec" style="margin-top:14px">Storage</div><div id="psstore" class="psstore">' + LOADER + "</div>";
      var preferences = document.createElement('div'); preferences.className = 'project-preferences';
      body.appendChild(preferences); mountProjectPreferences(preferences, pid);
      document.getElementById("psvalidate").onclick = function(){
        var button = this, out = document.getElementById("psvalidation");
        button.disabled = true;
        api("/api/projects/" + encodeURIComponent(pid) + "/config/validate").then(function(r){
          out.textContent = [r.valid ? ".loom/config.json is valid" : ".loom/config.json is invalid"].concat(r.errors.map(function(e){ return e.path + ": " + e.message; }), r.warnings).join("\n");
        }).catch(function(e){ out.textContent = e.message; }).finally(function(){ button.disabled = false; });
      };
      if (state.team) drawPsTeam(); else loadTeam().then(drawPsTeam);
      drawPsStore();
      api("/api/projects/" + pid + "/skills").then(function(r){
        var el = document.getElementById("psskills"), list = (r && r.skills) || [];
        var on = list.filter(function(x){ return x.enabled; }).length;
        if (el) el.textContent = list.length ? on + " of " + list.length + " on \u2014 install from GitHub or a folder" : "none installed yet \u2014 install from GitHub or a folder";
      }).catch(function(){});
      api("/api/projects/" + pid + "/mcps").then(function(r){
        var el = document.getElementById("psmcps"), list = ((r && r.mcps) || []).filter(function(m){ return m.url || m.command; });
        if (el && list.length) el.textContent = list.length + " installed \u2014 " + list.map(function(m){ return m.name || m.id; }).slice(0, 4).join(", ");
      }).catch(function(){});
      Array.prototype.forEach.call(body.querySelectorAll("[data-pstools]"), function(b){
        b.onclick = function(){
          var kind = b.getAttribute("data-pstools");
          close();
          // settings for another project: go there, then open it once its composer is up
          if (state.pid !== pid) location.hash = "#p/" + pid;
          var tries = 0;
          (function go(){
            if (state.openTools && state.pid === pid && document.getElementById("box")) return state.openTools(kind);
            if (++tries < 40) setTimeout(go, 100); else toast("open the project's chat, then try again");
          })();
        };
      });
      // The policy toggles, from the same settings the CLI and config file use.
      api("/api/projects/" + pid + "/config").then(function(cfg){
        var host = document.getElementById("pspolicies"); if (!host) return;
        var POLS = [
          ["git.commitPerTurn", "Commit each turn", "one commit per turn, agent as co-author, staged by the turn\u2019s own files", (cfg.git || {}).commitPerTurn],
          ["git.branchPerChat", "Branch per chat", "create a chat branch on its first edit", (cfg.git || {}).branchPerChat],
          ["git.branchPerTask", "Branch per card", "dragging a card to Working checks out task/<id>-<slug>", (cfg.git || {}).branchPerTask],
          ["git.worktreePerAgent", "Worktree per agent", "each agent in its own checkout on agent/<id> \u2014 applies to agents spawned from now on", (cfg.git || {}).worktreePerAgent],
          ["git.mergeOnHandoff", "Merge on handoff", "with worktrees on: the baton carries agent/&lt;from&gt; into the next agent\u2019s checkout \u2014 refused when either side has uncommitted work; a conflict stops a route", (cfg.git || {}).mergeOnHandoff],
          ["safety.snapshotBeforeRoutes", "Snapshot before routes", "checkpoint brain+board+config before a fleet runs unattended", (cfg.safety || {}).snapshotBeforeRoutes],
        ];
        host.innerHTML = POLS.map(function(pol){
          return '<div class="psrow">' +
            '<label class="psswitch" aria-label="' + esc(pol[1]) + '"><input type="checkbox" class="pspol" data-pol="' + pol[0] + '"' + (pol[3] ? " checked" : "") + '><span class="pssl"></span></label>' +
            '<div class="psinfo"><div class="psname">' + esc(pol[1]) + '</div><div class="pskind">' + pol[2] + "</div></div></div>";
        }).join("");
        Array.prototype.forEach.call(host.querySelectorAll(".pspol"), function(cb){
          cb.onchange = function(){
            var parts = cb.getAttribute("data-pol").split(".");
            var patch = {}; patch[parts[0]] = {}; patch[parts[0]][parts[1]] = cb.checked;
            api("/api/projects/" + pid + "/config", { method: "PATCH", body: JSON.stringify(patch) })
              .catch(function(err){ toast(err.message || "could not save"); cb.checked = !cb.checked; });
          };
        });
      }).catch(function(){
        var host = document.getElementById("pspolicies");
        if (host) host.innerHTML = '<div class="obsub">Policies unavailable \u2014 the daemon didn\u2019t answer.</div>';
      });
      Array.prototype.forEach.call(body.querySelectorAll(".psen"), function(cb){
        cb.onchange = function(){
          var agent = cb.getAttribute("data-agent");
          api("/api/projects/" + pid + "/agents/" + encodeURIComponent(agent) + "/enabled", { method: "PUT", body: JSON.stringify({ enabled: cb.checked }) })
            .then(afterChange).catch(function(err){ toast(err.message || "could not toggle"); cb.checked = !cb.checked; });
        };
      });
      /** Crop to a square and shrink to 96px on the device; only that small PNG is sent. */
      function pictureFrom(file){
        return new Promise(function(resolve, reject){
          if (!/^image\//.test(file.type)) return reject(new Error("that isn’t an image"));
          var url = URL.createObjectURL(file), img = new Image();
          img.onload = function(){
            var side = Math.min(img.width, img.height), c = document.createElement("canvas");
            c.width = c.height = 96;
            c.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 96, 96);
            URL.revokeObjectURL(url);
            resolve(c.toDataURL("image/png"));
          };
          img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error("couldn’t read that image")); };
          img.src = url;
        });
      }
      Array.prototype.forEach.call(body.querySelectorAll("[data-avatar]"), function(b){
        b.onclick = function(){
          var agent = b.getAttribute("data-avatar");
          var inp = document.createElement("input");
          inp.type = "file"; inp.accept = "image/png,image/jpeg,image/webp";
          inp.onchange = function(){
            var f = inp.files && inp.files[0]; if (!f) return;
            pictureFrom(f).then(function(dataUrl){
              return api("/api/projects/" + pid + "/agents/" + encodeURIComponent(agent) + "/avatar", { method: "PUT", body: JSON.stringify({ avatar: dataUrl }) });
            }).then(function(){ toast(agent + " has a picture now"); afterChange(); }).catch(function(err){ toast(err.message); });
          };
          inp.click();
        };
      });
      Array.prototype.forEach.call(body.querySelectorAll("[data-check]"), function(b){
        b.onclick = function(){
          var id = b.getAttribute("data-check");
          var out = body.querySelector('[data-chkout="' + id + '"]');
          if (!out) return;
          b.disabled = true;
          out.innerHTML = '<div class="pschk dim">checking ' + esc(id) + "…</div>";
          api("/api/projects/" + pid + "/agents/" + encodeURIComponent(id) + "/check", { method: "POST", body: "{}" }).then(function(r){
            out.innerHTML = '<div class="pschkhead ' + (r.ok ? "ok" : "bad") + '">' + (r.ok ? ICONS.check + esc(id) + " is ready" : ICONS.alert + esc(id) + " isn’t ready") +
              '<span class="dim"> · ' + (r.ms < 1000 ? r.ms + " ms" : (r.ms / 1000).toFixed(1) + " s") + "</span></div>" +
              (r.checks || []).map(function(c){
                return '<div class="pschk ' + (c.ok ? "ok" : "bad") + '"><span class="pschkn">' + (c.ok ? "✓ " : "✗ ") + esc(c.name) + "</span>" + esc(c.detail) + "</div>";
              }).join("");
          }).catch(function(err){
            out.innerHTML = '<div class="pschk bad">' + esc(err.message) + "</div>";
          }).then(function(){ b.disabled = false; });
        };
      });
      Array.prototype.forEach.call(body.querySelectorAll("[data-avatarx]"), function(b){
        b.onclick = function(){
          var agent = b.getAttribute("data-avatarx");
          api("/api/projects/" + pid + "/agents/" + encodeURIComponent(agent) + "/avatar", { method: "PUT", body: JSON.stringify({ avatar: null }) })
            .then(function(){ toast(agent + "’s picture removed"); afterChange(); }).catch(function(err){ toast(err.message); });
        };
      });
      Array.prototype.forEach.call(body.querySelectorAll("[data-sampling]"), function(b){
        b.onclick = function(){
          var agent = b.getAttribute("data-sampling");
          var a = (p.agents || []).filter(function(x){ return x.id === agent; })[0] || {};
          var cur = a.sampling || {};
          var sc = document.createElement("div");
          sc.className = "scrim cfscrim";
          sc.innerHTML = '<div class="modal cfmodal" role="dialog" aria-modal="true"><div class="cft">Sampling for ' + esc(agent) + "</div>" +
            '<div class="cfb">How ' + esc(agent) + ' writes. Leave a field blank for the provider’s default.</div>' +
            '<label class="cflab">Temperature <span>0 is steady, 1 is lively, up to 2</span><input class="cfin" id="smtemp" type="number" min="0" max="2" step="0.1" placeholder="default"></label>' +
            '<label class="cflab">Max tokens per reply <span>16 to 200000</span><input class="cfin" id="smmax" type="number" min="16" max="200000" step="1" placeholder="default"></label>' +
            '<div class="cfa"><button type="button" class="btn sm ghost" id="smcancel">Cancel</button><button type="button" class="btn sm primary" id="smsave">Save</button></div></div>';
          document.body.appendChild(sc);
          var t = document.getElementById("smtemp"), m = document.getElementById("smmax");
          if (cur.temperature != null) t.value = cur.temperature;
          if (cur.maxTokens) m.value = cur.maxTokens;
          function done(){ sc.remove(); document.removeEventListener("keydown", key, true); }
          function key(e){ if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(); } }
          document.addEventListener("keydown", key, true);
          sc.onmousedown = function(e){ if (e.target === sc) done(); };
          document.getElementById("smcancel").onclick = done;
          document.getElementById("smsave").onclick = function(){
            var body2 = { temperature: t.value === "" ? null : Number(t.value), maxTokens: m.value === "" ? null : Number(m.value) };
            api("/api/projects/" + pid + "/agents/" + encodeURIComponent(agent) + "/sampling", { method: "PUT", body: JSON.stringify(body2) })
              .then(function(){ done(); toast(agent + " sampling saved — it takes on the next turn"); afterChange(); })
              .catch(function(err){
                var e = sc.querySelector(".mferr");
                if (!e) { e = document.createElement("div"); e.className = "mferr"; e.setAttribute("role", "alert"); sc.querySelector(".cfa").insertAdjacentElement("beforebegin", e); }
                e.textContent = err.message;
              });
          };
          setTimeout(function(){ t.focus(); }, 0);
        };
      });
      Array.prototype.forEach.call(body.querySelectorAll("[data-instr]"), function(b){
        b.onclick = function(){
          var agent = b.getAttribute("data-instr");
          var a = (p.agents || []).filter(function(x){ return x.id === agent; })[0] || {};
          askText("Standing instructions for " + agent, {
            value: a.instructions || "", multiline: true,
            placeholder: "e.g. Use pnpm, never npm. Don’t touch db/migrations. Keep replies short.",
            note: "Sent ahead of every turn " + agent + " takes in this project. Empty clears them.",
            ok: "Save",
          }).then(function(text){
            if (text === null) return;
            api("/api/projects/" + pid + "/agents/" + encodeURIComponent(agent) + "/instructions", { method: "PUT", body: JSON.stringify({ instructions: text }) })
              .then(function(r){ toast(r.instructions ? agent + " will get these before every turn" : agent + "’s instructions cleared"); afterChange(); })
              .catch(function(err){ toast(err.message); });
          });
        };
      });
      Array.prototype.forEach.call(body.querySelectorAll(".psrole"), function(sel){
        sel.onchange = function(){
          var agent = sel.getAttribute("data-agent");
          api("/api/projects/" + pid + "/agents/" + encodeURIComponent(agent) + "/role", { method: "POST", body: JSON.stringify({ role: sel.value }) })
            .then(afterChange).catch(function(err){ toast(err.message || "could not set role"); });
        };
      });
    }
    function kb(n){ return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
    /** The event log on disk, and a button that gives back its free pages. */
    function drawPsStore(){
      var host = document.getElementById("psstore"); if (!host) return;
      api("/api/projects/" + pid + "/log/size").then(function(s){
        host.innerHTML = '<div class="psrow"><div class="psinfo"><div class="psname">Event log</div>' +
          '<div class="pskind">' + kb(s.bytes) + " · " + Number(s.events).toLocaleString() + " events — the whole history of this project’s threads</div></div>" +
          '<button type="button" class="btn xs outline" id="pscompact" title="reclaim space the log no longer uses (SQLite VACUUM) — nothing is deleted">Compact</button></div>';
        document.getElementById("pscompact").onclick = function(){
          var b = this; b.disabled = true; b.textContent = "Compacting…";
          api("/api/projects/" + pid + "/log/compact", { method: "POST", body: "{}" }).then(function(r){
            var saved = r.before.bytes - r.after.bytes;
            toast(saved > 0 ? "compacted — " + kb(saved) + " back, every event kept" : "already compact — every event kept");
            drawPsStore();
          }).catch(function(err){ toast(err.message); b.disabled = false; b.textContent = "Compact"; });
        };
      }).catch(function(){ host.innerHTML = '<div class="pshint" style="margin-top:0">Couldn’t read the log size.</div>'; });
    }
    // Sharing with the team (D8) — only when this machine is on one.
    function drawPsTeam(){
      var host = document.getElementById("psteam"); if (!host) return;
      var t = state.team, teams = (t && t.teams) || [];
      if (!teams.length) {
        host.innerHTML = '<div class="pshint" style="margin-top:0">' + (state.teamErr ? esc(state.teamErr)
          : (t && t.signedIn ? "Signed in to a team hub, but not on a team yet." : "Not on a team.") +
            ' <button class="btn ghost xs" type="button" id="psteamgo">Settings → Team</button>') + "</div>";
        var go = document.getElementById("psteamgo");
        if (go) go.onclick = function(){ close(); openSettingsModal("team"); };
        return;
      }
      if (!psPolicyAsked) { psPolicyAsked = true; loadTeamPolicy(pid, true); } // fresh each time the modal opens
      host.innerHTML = teamShareHtml(pid, true) + teamPolicyHtml(pid);
      wireTeamShare(host, drawPsTeam);
    }
    var psPolicyAsked = false;
    teamHooks().pset = function(){ drawPsTeam(); };
    function load(){
      api("/api/projects/" + pid).then(function(j){ renderBody(j.project); }).catch(function(){ var b = document.getElementById("psbody"); if (b) b.innerHTML = '<div class="obsub" style="padding:20px">Could not load project.</div>'; });
    }
    load();
  }


  /**
   * New project: start one from nothing, clone one, or point Loom at a folder that's already
   * there (#371). New and Clone make the folder under your Loom projects folder on the daemon's
   * machine, so they work from anywhere the app runs — no path to type. Approach after T3 Code's
   * AddProjectScreen (MIT).
   */
  function openProjectModal(initial){
    if (document.querySelector(".scrim")) return;
    var native = !!(window.loomNative && window.loomNative.pickFolder);
    var mode = initial === "clone" || initial === "folder" ? initial : "new";
    var found = null; // agent CLIs on the daemon's machine, from /api/setup
    var picks = {};   // kind -> { on, model, count }
    var scrim = document.createElement("div");
    scrim.className = "scrim";
    scrim.innerHTML = '<div class="modal npmodal">' +
      '<div class="modalhead">New project<button class="iconbtn" id="pclose" aria-label="close">' + ICONS.x + "</button></div>" +
      '<div class="modalbody">' +
        '<div class="seg npseg" role="tablist">' +
          '<button type="button" role="tab" data-np="new">New</button>' +
          '<button type="button" role="tab" data-np="clone">Clone</button>' +
          '<button type="button" role="tab" data-np="folder">Existing folder</button></div>' +
        '<div class="nppane" data-pane="new">' +
          '<div class="field"><label>Name</label>' +
            '<input id="npname" spellcheck="false" autocomplete="off" placeholder="e.g. landing page">' +
            '<span class="ferr" id="nperr" role="alert"></span>' +
            '<span class="hintx">A new folder under your Loom projects folder, with git and a first commit.</span></div>' +
          '<div class="field"><label for="nptemplate">Starter template</label><select id="nptemplate"><option value="">Empty project</option></select><span class="hintx" id="nptemplatehint"></span></div>' +
          '<div class="field"><label>Agents <span class="opt">who works here</span></label>' +
            '<div class="npagents" id="npagents"><div class="obsub">looking for agent CLIs…</div></div>' +
            '<span class="hintx">Tick none to use every agent found on this machine. Same agent twice? Raise the count — each gets its own name.</span></div>' +
        "</div>" +
        '<div class="nppane" data-pane="clone">' +
          '<div class="field"><label>Repository URL</label>' +
            '<input id="npurl" spellcheck="false" autocomplete="off" placeholder="https://github.com/you/repo.git">' +
            '<span class="ferr" id="npcerr" role="alert"></span>' +
            '<span class="hintx" id="npprog">Cloned on the daemon’s machine with its own git credentials.</span></div>' +
          '<div class="field"><label>Name <span class="opt">optional</span></label>' +
            '<input id="npcname" spellcheck="false" autocomplete="off" placeholder="defaults to the repo name"></div>' +
        "</div>" +
        '<div class="nppane" data-pane="folder">' +
          '<div class="field"><label>Project folder</label>' +
            '<div class="pickrow"><input id="pdir" spellcheck="false" autocomplete="off" placeholder="' +
              (native ? "choose a folder…" : "/path/to/repo on the daemon host") + '">' +
              (native ? '<button class="btn outline" id="pbrowse">Choose…</button>' : "") + "</div>" +
            '<span class="ferr" id="perr" role="alert"></span>' +
            '<span class="hintx">Loom writes a <code>.loom/</code> folder here and leaves the rest of the repo alone.</span></div>' +
          '<div class="field"><label>Name <span class="opt">optional</span></label>' +
            '<input id="pname" spellcheck="false" autocomplete="off" placeholder="defaults to the folder name"></div>' +
        "</div>" +
      "</div>" +
      '<div class="modalfoot"><button class="btn ghost" id="pcancel">Cancel</button>' +
      '<button class="btn primary" id="pcreate">Create project<span class="kbd">⌘↵</span></button></div>' +
    "</div>";
    document.body.appendChild(scrim);
    api("/api/init-templates").then(function(r){
      if (!scrim.isConnected) return;
      var select = scrim.querySelector("#nptemplate");
      select.innerHTML += r.templates.map(function(t){ return '<option value="' + esc(t.name) + '">' + esc(t.name + " — " + t.description) + '</option>'; }).join("");
    }).catch(function(e){ if (scrim.isConnected) scrim.querySelector("#nptemplatehint").textContent = e.message; });

    var closed = false;
    function close(){ closed = true; scrim.remove(); document.removeEventListener("keydown", onKey); }
    scrim.addEventListener("click", function(ev){ if (ev.target === scrim) close(); });
    document.getElementById("pclose").onclick = close;
    document.getElementById("pcancel").onclick = close;
    var dirEl = document.getElementById("pdir");
    var btn = document.getElementById("pcreate");
    var label = { "new": "Create project", clone: "Clone project", folder: "Add project" };
    function setMode(m){
      mode = m;
      Array.prototype.forEach.call(scrim.querySelectorAll("[data-np]"), function(b){
        var on = b.getAttribute("data-np") === m;
        b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false");
      });
      Array.prototype.forEach.call(scrim.querySelectorAll(".nppane"), function(p){ p.hidden = p.getAttribute("data-pane") !== m; });
      if (!btn.disabled) btn.innerHTML = esc(label[m]) + '<span class="kbd">⌘↵</span>';
      setTimeout(function(){
        if (closed || !scrim.isConnected) return;
        var f = document.getElementById(m === "new" ? "npname" : m === "clone" ? "npurl" : "pdir");
        if (f) f.focus();
      }, 30);
    }
    Array.prototype.forEach.call(scrim.querySelectorAll("[data-np]"), function(b){
      b.onclick = function(){ setMode(b.getAttribute("data-np")); };
    });
    if (native) document.getElementById("pbrowse").onclick = function(){
      window.loomNative.pickFolder().then(function(p){
        if (!p) return;
        dirEl.value = p;
        var nm = document.getElementById("pname");
        if (!nm.value) nm.placeholder = p.split(/[\\/]/).filter(Boolean).pop() || "";
      }).catch(function(err){ toast(String(err.message || err)); });
    };

    // the agent rows: every CLI the daemon's machine has, each with a model and a count
    function drawAgents(){
      if (closed || !scrim.isConnected) return; // /api/setup can answer after the dialog has gone
      var host = document.getElementById("npagents");
      if (!host) return;
      var list = (found || []).filter(function(a){ return a.found; });
      if (!found) return;
      if (!list.length) { host.innerHTML = '<div class="obsub">No agent CLIs found on this machine — the project starts with none; add one later.</div>'; return; }
      host.innerHTML = list.map(function(a){
        var p = picks[a.kind] || (picks[a.kind] = { on: false, model: "", count: 1 });
        return '<div class="nparow' + (p.on ? " on" : "") + '" data-kind="' + esc(a.kind) + '">' +
          '<label class="npatick"><input type="checkbox" data-np-on' + (p.on ? " checked" : "") + '>' +
            '<span class="pic">' + brandMark(a.kind, "brand") + "</span>" +
            '<span class="npalbl">' + esc(a.label || agentLabel(a.kind)) + (a.authed === false ? ' <span class="opt">not signed in</span>' : "") + "</span></label>" +
          '<input class="npamodel" data-np-model spellcheck="false" autocomplete="off" placeholder="' + (a.kind === "model" ? "model id (needed)" : "default model") + '" value="' + esc(p.model) + '"' + (p.on ? "" : " disabled") + ">" +
          '<input class="npacount" data-np-count type="number" min="1" max="8" value="' + p.count + '" aria-label="how many"' + (p.on ? "" : " disabled") + ">" +
        "</div>";
      }).join("");
      Array.prototype.forEach.call(host.querySelectorAll(".nparow"), function(row){
        var kind = row.getAttribute("data-kind"), p = picks[kind];
        row.querySelector("[data-np-on]").onchange = function(e){ p.on = e.target.checked; drawAgents(); };
        row.querySelector("[data-np-model]").oninput = function(e){ p.model = e.target.value; };
        row.querySelector("[data-np-count]").oninput = function(e){ p.count = Math.max(1, Math.min(8, parseInt(e.target.value, 10) || 1)); };
      });
    }
    // the demo agent belongs to "Try a demo project" (#402), not to a real one
    api("/api/setup").then(function(r){ found = ((r && r.agents) || []).filter(function(a){ return a.kind !== "demo"; }); drawAgents(); })
      .catch(function(){ found = []; drawAgents(); });

    function fieldErr(id, input, msg){
      var e = document.getElementById(id); if (e) e.textContent = msg || "";
      if (input) { input.classList.toggle("bad", !!msg); if (msg) input.focus(); }
    }
    ["npname", "npurl", "pdir"].forEach(function(id){
      var el = document.getElementById(id);
      el.addEventListener("input", function(){ fieldErr(id === "npname" ? "nperr" : id === "npurl" ? "npcerr" : "perr", el, ""); });
    });
    function busy(text){ btn.disabled = true; btn.textContent = text; }
    function idle(){ btn.disabled = false; btn.innerHTML = esc(label[mode]) + '<span class="kbd">⌘↵</span>'; }
    function opened(p, config, verb){
      if (!closed) close();
      var agents = (config && config.agents) || [];
      toast(agents.length
        ? p.name + " " + verb + " · " + agents.length + " agent" + (agents.length === 1 ? "" : "s") + ": " + agents.map(function(a){
          var m = a.options && a.options.model;
          return (a.id !== a.kind ? a.id : agentLabel(a.kind, a.id)) + (m ? " on " + String(m).split("/").pop() : "");
        }).join(", ")
        : p.name + " " + verb + " · no agent CLIs found on this machine — install one, or add a model agent");
      if (state.refreshProjects) state.refreshProjects();
      if (p.id) { if (state.selectProject) state.selectProject(p.id); else location.hash = "#p/" + p.id; }
    }
    var cap = function(err){ return String(err.message || err).replace(/^./, function(c){ return c.toUpperCase(); }); };

    function createNew(){
      var nameEl = document.getElementById("npname");
      var name = (nameEl.value || "").trim();
      if (!name) return fieldErr("nperr", nameEl, "Give it a name.");
      var agents = Object.keys(picks).filter(function(k){ return picks[k].on; }).map(function(k){
        var p = picks[k], a = { kind: k };
        if (p.model.trim()) a.model = p.model.trim();
        if (p.count > 1) a.count = p.count;
        return a;
      });
      // a model agent with no model refuses every turn: ask now, not at the first message
      if (picks.model && picks.model.on && !picks.model.model.trim()) return fieldErr("nperr", null, "Model (API) needs a model id — e.g. openrouter/anthropic/claude-opus-5-5.");
      busy("Creating…");
      api("/api/projects/new", { method: "POST", body: JSON.stringify(Object.assign({ name: name, template: document.getElementById("nptemplate").value || undefined }, agents.length ? { agents: agents } : {})) })
        .then(function(j){ opened(j.project || {}, j.config, "created"); })
        .catch(function(err){ idle(); fieldErr("nperr", nameEl, cap(err)); });
    }
    function createClone(){
      var urlEl = document.getElementById("npurl");
      var url = (urlEl.value || "").trim();
      if (!url) return fieldErr("npcerr", urlEl, "Paste the repository’s URL.");
      var name = (document.getElementById("npcname").value || "").trim();
      var prog = document.getElementById("npprog");
      busy("Cloning…");
      api("/api/projects/clone", { method: "POST", body: JSON.stringify(name ? { url: url, name: name } : { url: url }) })
        .then(function(j){
          var poll = function(){
            if (closed || !scrim.isConnected) return; // the clone carries on; the project shows up in the list when it's done
            api("/api/projects/jobs/" + encodeURIComponent(j.jobId)).then(function(job){
              if (job.status === "done" && job.project) return opened(job.project, job.config, "cloned");
              if (job.status === "failed") { idle(); prog.textContent = ""; return fieldErr("npcerr", urlEl, cap(job.error || "the clone failed")); }
              if (job.progress && prog) prog.textContent = job.progress;
              setTimeout(poll, 800);
            }).catch(function(err){ idle(); fieldErr("npcerr", urlEl, cap(err)); });
          };
          poll();
        })
        .catch(function(err){ idle(); fieldErr("npcerr", urlEl, cap(err)); });
    }
    function addFolder(){
      var dir = (dirEl.value || "").trim();
      if (!dir) return fieldErr("perr", dirEl, native ? "Choose a folder first." : "Enter the path to a folder on this machine.");
      var name = (document.getElementById("pname").value || "").trim();
      busy("Adding…");
      api("/api/projects", { method: "POST", body: JSON.stringify(name ? { dir: dir, name: name } : { dir: dir }) })
        // say what was actually detected rather than a bare "added"
        .then(function(j){ opened(j.project || {}, j.config, "added"); })
        .catch(function(err){ idle(); fieldErr("perr", dirEl, cap(err)); });
    }
    function create(){
      if (btn.disabled) return; // a double-click is one project, not two requests
      if (mode === "new") createNew(); else if (mode === "clone") createClone(); else addFolder();
    }
    btn.onclick = create;
    function onKey(e){
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      // Enter in a one-line text field submits, as it does everywhere else
      else if (e.key === "Enter" && (e.metaKey || e.ctrlKey || (e.target && e.target.tagName === "INPUT" && e.target.type !== "checkbox"))) { e.preventDefault(); create(); }
    }
    document.addEventListener("keydown", onKey);
    setMode(mode);
  }
export { openProjectModal,openProjectSettings,openSettingsModal,openSetupModal };
