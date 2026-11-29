/** Browser transcript module. See README.md for ownership and startup. */
import { AGENT_LABELS,agentGlyph,agentLabel,brandMark,hasBrand,kindOf,labelOf } from './agents.js';
import { approvalCard } from './approvals.js';
import { avatarSrc,esc,hue,mdToHtml,money,tokens } from './format.js';
import { ICONS } from './icons.js';
import { toast } from './notifications.js';
import { state } from './state.js';
import { orchGoalName } from './team.js';
import { shortModel } from './permissions.js';


  // ---- event rendering -----------------------------------------------------
  // ---- thread presentation ------------------------------------------------
  // A reply reads like a document with a byline, not a chat bubble: who wrote
  // it (their mark, their name, the model), when, then the words at full
  // measure. Tool use folds into one quiet "activity" line per stretch, and a
  // turn ends on a footer that says how long it took and what it cost.
  /** "just now", "12m ago" for the last hour; the clock after that. */
  function relClock(ts){
    var t = Number(ts) || Date.now(), s = (Date.now() - t) / 1000;
    if (s < 45) return "just now";
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + "m ago";
    return clock(t);
  }
  function clock(ts){
    var d = new Date(Number(ts) || Date.now());
    var h = d.getHours(), m = d.getMinutes();
    return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m;
  }
  function durfmt(ms){
    ms = Number(ms) || 0;
    if (ms < 1000) return Math.max(0, Math.round(ms)) + "ms";
    var s = Math.round(ms / 1000);
    if (s < 60) return s + "s";
    var m = Math.floor(s / 60);
    return m + "m" + (s % 60 ? " " + (s % 60) + "s" : "");
  }
  /** The agent's mark in a small tile — its logo, or a monogram in its hue. */
  // An agent going in circles (core/loops.ts): what it kept doing, and the
  // three ways out — stop it, nudge it to step back, or give the task to
  // another agent, who's told what the first one kept getting wrong.
  function loopCard(e){
    var p = e.payload || {}, who = e.agentId || "";
    var others = ((state.project && state.project.agents) || []).filter(function(a){ return a.id !== who; });
    var what = p.loop === "repeating"
      ? "the same call, " + Number(p.count || 0) + " times this turn"
      : Number(p.count || 0) + " times this turn, failing each time";
    return '<div class="loopcard" data-loop-agent="' + esc(who) + '"' + (e.chat ? ' data-loop-chat="' + esc(e.chat) + '"' : "") + ">" +
      '<div class="lph"><span class="lpi">' + ICONS.refresh + "</span><b>" + esc(labelOf(who)) + " is going in circles</b>" +
      (p.nudged ? '<span class="lpauto">nudged</span>' : "") + "</div>" +
      '<div class="lpt"><code>' + esc(String(p.call || "").slice(0, 200)) + "</code> \u2014 " + esc(what) +
      (p.nudged ? ". Loom stopped it and asked it to step back." : ".") + "</div>" +
      (p.output ? '<details class="lpo"><summary>last output</summary><pre>' + esc(String(p.output)) + "</pre></details>" : "") +
      '<div class="lpb">' +
        '<button type="button" class="btn xs" data-loop-act="stop">' + ICONS.stop + "Stop</button>" +
        (p.nudged ? "" : '<button type="button" class="btn xs" data-loop-act="nudge">Nudge it</button>') +
        (others.length ? '<span class="lph2"><select class="lpto" aria-label="hand to">' + others.map(function(a){
            return '<option value="' + esc(a.id) + '">' + esc(labelOf(a.id)) + "</option>"; }).join("") + "</select>" +
          '<button type="button" class="btn xs" data-loop-act="handoff">Hand it off</button></span>' : "") +
      "</div></div>";
  }

  // Night Shift (core/shift.ts): the line when it starts, and the morning report —
  // each task's outcome, what decided it, and a way into its chat.
  var SHIFT = {
    verified: ["ok", "Verified"], done: ["", "Done"], didnt_hold: ["err", "Didn\u2019t hold"], failed: ["err", "Failed"],
    needs_you: ["warn", "Needs you"], not_started: ["", "Not started"], running: ["", "Still running"],
  };
  function shiftCard(e){
    var p = e.payload || {};
    if (p.phase === "started") {
      var k = (p.tasks || []).length;
      return '<div class="sys shiftline">\ud83c\udf19 Night shift started \u2014 ' + k + " task" + (k === 1 ? "" : "s") +
        (p.to ? " for " + esc(labelOf(p.to)) : "") + (p.until ? ", no new ones after " + esc(new Date(p.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })) : "") +
        (p.maxUsd ? ", up to " + money(p.maxUsd) : "") + ' <button type="button" class="btn xs outline" data-shift-stop="' + esc(p.shiftId || "") + '">Stop the shift</button></div>';
    }
    if (p.phase !== "report") return "";
    var rows = (p.tasks || []).map(function(t){
      var st = SHIFT[t.status] || ["", t.status];
      var why = t.question ? "asks: " + t.question : t.error ? t.error : t.headline || "";
      var bits = [];
      if (t.files && t.files.length) bits.push(t.files.length + " file" + (t.files.length === 1 ? "" : "s"));
      if (t.loops) bits.push("went in circles " + t.loops + "\u00d7");
      if (t.costUsd) bits.push(money(t.costUsd));
      return '<li class="sh-' + esc(t.status) + '"><span class="shst ' + st[0] + '">' + st[1] + "</span>" +
        '<button type="button" class="shtask" data-gochat="' + esc(t.chat) + '" title="open its chat">' + esc(String(t.text).slice(0, 120)) + "</button>" +
        (why ? '<span class="shwhyl">' + esc(String(why).slice(0, 180)) + "</span>" : "") +
        (bits.length ? '<span class="shbits">' + esc(bits.join(" \u00b7 ")) + "</span>" : "") + "</li>";
    }).join("");
    var took = p.endedAt && p.startedAt ? Math.max(1, Math.round((p.endedAt - p.startedAt) / 60000)) : 0;
    return '<div class="shiftcard"><div class="shh">\ud83c\udf19 <b>Night shift report</b><span class="shsum">' + esc(String(p.summary || "")) + "</span>" +
      '<span class="shmeta">' + (took ? took + " min" : "") + (p.costUsd ? " \u00b7 " + money(p.costUsd) : "") + "</span></div>" +
      (p.stopped ? '<div class="shstop">Stopped early: ' + esc(String(p.stopped)) + "</div>" : "") +
      '<ul class="shl">' + rows + "</ul></div>";
  }

  // Review: several agents read the same change, read-only; their findings in one card to accept or reject (daemon/review.ts)
  var SEV_WORD = { high: "high", medium: "medium", low: "low" };
  function reviewCard(e){
    var p = e.payload || {}, t = p.target || {};
    var what = t.kind === "file" ? t.file : t.kind === "diff" ? "the uncommitted changes" : t.label || "your request";
    if (p.phase === "started") {
      return '<div class="sys reviewline">\ud83d\udd0d ' + esc((p.agents || []).map(labelOf).join(", ")) + " reviewing " + esc(what) +
        " \u2014 read-only, nobody takes the baton" + (p.checklist ? "<ul>" + p.checklist.map(function(c){ return "<li>☐ " + esc(c) + "</li>"; }).join("") + "</ul>" : "") + (p.focus ? " \u00b7 focus: " + esc(p.focus) : "") +
        ((p.unreliable || []).length ? ' <span class="rvwarn">\u26a0 ' + esc(p.unreliable.map(labelOf).join(", ")) + " hasn\u2019t finished a review here yet</span>" : "") + "</div>";
    }
    if (p.phase !== "done") return "";
    var rows = (p.findings || []).map(function(f){
      var loc = f.file ? '<code class="rvloc">' + esc(f.file + (f.line ? ":" + f.line : "")) + "</code>" : "";
      return '<li class="rvf" data-finding="' + esc(f.id) + '"><span class="rvsev sev-' + esc(f.severity || "note") + '">' + esc(SEV_WORD[f.severity] || "note") + "</span>" +
        avatarFor(f.agent) + (f.agreed || []).map(function(a){ return avatarFor(a.agent); }).join("") +
        (f.agreed && f.agreed.length ? '<span class="rvagree" title="' + esc((f.agreed || []).map(function(a){ return labelOf(a.agent) + ": " + a.text; }).join("\n")) + '">' + (f.agreed.length + 1) + " agree</span>" : "") +
        loc + '<span class="rvtext">' + esc(f.text) + "</span>" +
        '<span class="rvact"><button type="button" class="btn xs outline" data-finding-decide="' + esc(f.id) + '" data-decision="accepted" title="accept: it becomes a project decision every agent is briefed with">Accept</button>' +
        '<button type="button" class="btn xs ghost" data-finding-decide="' + esc(f.id) + '" data-decision="rejected">Reject</button></span>' +
        '<span class="rvdone"></span></li>';
    }).join("");
    var quiet = (p.results || []).map(function(r){
      var wrote = r.edited && r.edited.length ? '<div class="rvquiet err">\u26a0 ' + esc(labelOf(r.agent)) + " changed files in a read-only review: " + esc(r.edited.slice(0, 6).join(", ")) + (r.edited.length > 6 ? ", \u2026" : "") + "</div>" : "";
      return wrote + reviewQuiet(r);
    }).join("");
    function reviewQuiet(r){
      if (r.status === "failed") return '<div class="rvquiet err">' + esc(labelOf(r.agent)) + " didn\u2019t finish: " + esc(String(r.error || "").slice(0, 200)) + "</div>";
      if ((p.findings || []).some(function(f){ return f.agent === r.agent || (f.agreed || []).some(function(a){ return a.agent === r.agent; }); })) return "";
      var first = String(r.reply || "").split("\n").filter(function(l){ return l.trim(); })[0] || "(no reply)";
      return '<div class="rvquiet">' + esc(labelOf(r.agent)) + ": " + esc(first.slice(0, 220)) + "</div>";
    }
    return '<div class="reviewcard" data-review="' + esc(p.reviewId) + '"><div class="rvh">\ud83d\udd0d <b>Review</b><span class="rvsum">' + esc(p.summary || "") + "</span>" +
      '<span class="rvwhat">' + esc(what) + "</span></div>" + (rows ? '<ul class="rvl">' + rows + "</ul>" : "") + quiet + "</div>";
  }
  // Council: one planner, several reviewers, seven stages in one card that fills in as they go (daemon/council.ts)
  var CSTAGE_MARK = { waiting: "\u00b7", running: "\u25d0", done: "\u2713", skipped: "\u2013", failed: "\u2717", unverified: "?" };
  function councilCard(e){
    var p = e.payload || {};
    if (p.phase !== "started") return "";
    var rows = (p.stages || []).map(function(st){
      return '<li class="cst cs-waiting" data-cstage="' + esc(st.key) + '"><span class="csm">' + CSTAGE_MARK.waiting + "</span>" +
        '<span class="csn">' + esc(st.name) + '</span><span class="csd" title="' + esc(st.what || "") + '">' + esc(st.what || "") + "</span></li>";
    }).join("");
    return '<div class="councilcard cc-running" data-council="' + esc(p.councilId) + '"><div class="cch">\ud83c\udfdb <b>Council</b>' +
      '<span class="ccgoal">' + esc(p.goal || "") + "</span>" +
      '<button type="button" class="btn xs outline" data-council-stop="' + esc(p.councilId) + '">Stop</button></div>' +
      '<div class="ccwho">' + avatarFor(p.planner) + " " + esc(labelOf(p.planner)) + " plans and builds \u00b7 " +
      (p.reviewers || []).map(function(r){ return avatarFor(r) + " " + esc(labelOf(r)); }).join(" ") + " review</div>" +
      '<ol class="ccl">' + rows + '</ol><div class="ccsum"></div></div>';
  }
  /** A council moved on: its card's stage row, or its ending. */
  function settleCouncil(root, p){
    var cards = (root || document).querySelectorAll('.councilcard[data-council="' + String(p.councilId).replace(/"/g, "") + '"]');
    Array.prototype.forEach.call(cards, function(card){
      if (p.phase === "stage") {
        var row = card.querySelector('[data-cstage="' + String(p.stage).replace(/"/g, "") + '"]'); if (!row) return;
        row.className = "cst cs-" + p.status;
        row.querySelector(".csm").textContent = CSTAGE_MARK[p.status] || "\u00b7";
        if (p.detail || p.status !== "running") { var d = row.querySelector(".csd"); d.textContent = p.detail || (p.status === "running" ? d.textContent : ""); }
      } else if (p.phase === "done") {
        card.classList.remove("cc-running"); card.classList.add("cc-" + p.status);
        var btn = card.querySelector("[data-council-stop]"); if (btn) btn.remove();
        card.querySelector(".ccsum").textContent = p.summary || "";
        // ended early: carry on from the stage it stopped at (#304)
        if (p.status !== "done" && !card.querySelector("[data-council-resume]")) {
          card.querySelector(".cch").insertAdjacentHTML("beforeend", '<button type="button" class="btn xs outline" data-council-resume="' + esc(p.councilId) + '">Resume</button>');
        }
      } else if (p.phase === "resumed") {
        card.classList.remove("cc-failed", "cc-stopped"); card.classList.add("cc-running");
        var rb = card.querySelector("[data-council-resume]"); if (rb) rb.remove();
        card.querySelector(".ccsum").textContent = "";
      }
    });
    return cards.length > 0;
  }

  /** A finding someone accepted or rejected: say so on its row, keep the other way open. */
  function settleFinding(root, findingId, decision){
    var done = false;
    Array.prototype.forEach.call((root || document).querySelectorAll('.rvf[data-finding="' + String(findingId).replace(/"/g, "") + '"]'), function(row){
      row.classList.remove("fd-accepted", "fd-rejected");
      row.classList.add("fd-" + decision);
      var lbl = row.querySelector(".rvdone"); if (lbl) lbl.textContent = decision === "accepted" ? "\u2713 accepted \u2014 recorded as a decision" : "\u2715 rejected";
      Array.prototype.forEach.call(row.querySelectorAll("[data-finding-decide]"), function(b){ b.disabled = false; b.hidden = b.getAttribute("data-decision") === decision; });
      done = true;
    });
    return done;
  }

  function avatarFor(id){
    var s = String(id || "?"), k = kindOf(s) || (AGENT_LABELS[s] ? s : null);
    // a picture you gave this agent wins over its brand mark
    var mine = state.project && (state.project.agents || []).filter(function(a){ return a.id === s && a.avatar; })[0];
    if (mine && avatarSrc(mine.avatar)) return '<span class="av pic"><img src="' + esc(avatarSrc(mine.avatar)) + '" alt=""></span>';
    if (s.indexOf("ask:") === 0) k = "model";
    if (hasBrand(k)) return '<span class="av">' + brandMark(k) + "</span>";
    var h = hue(s);
    return '<span class="av mono" style="background:color-mix(in srgb, hsl(' + h + ',60%,50%) 22%, transparent);color:hsl(' + h + ',60%,var(--agent-l))">' +
      esc(labelOf(s).replace(/[^A-Za-z0-9]/g, "").slice(0, 1).toUpperCase() || "?") + "</span>";
  }
  function whoHtml(e, extra){
    var p = e.payload || {};
    return '<div class="who">' + avatarFor(e.agentId) + '<span class="wn">' + esc(labelOf(e.agentId)) + "</span>" +
      (p.model ? '<span class="wm">' + esc(shortModel(p.model)) + "</span>" : "") + (extra || "") +
      '<span class="wt"' + (e.id ? ' data-rel="' + Number(e.ts || 0) + '"' : "") + ' title="' + esc(new Date(Number(e.ts) || Date.now()).toLocaleString()) + '">' + (e.id ? relClock(e.ts) : clock(e.ts)) + "</span>" +
      (e.id && state.starSet && state.starSet[e.id] ? '<span class="wstar" title="starred">' + ICONS.star + "</span>" : "") +
      (e.id ? (function(){
        var rv = state.rateMap && state.rateMap[e.id] ? state.rateMap[e.id].v : 0;
        return '<button type="button" class="msgrate' + (rv === 1 ? " on" : "") + '" data-rate="1" title="Good reply — counts on the Insights leaderboard" aria-label="good reply" aria-pressed="' + (rv === 1) + '">' + ICONS.thumbsUp + "</button>" +
          '<button type="button" class="msgrate' + (rv === -1 ? " on down" : "") + '" data-rate="-1" title="Bad reply" aria-label="bad reply" aria-pressed="' + (rv === -1) + '">' + ICONS.thumbsDown + "</button>";
      })() : "") +
      '<button type="button" class="msgcopy" title="copy this reply" aria-label="copy this reply">' + ICONS.copy + "</button>" +
      (e.id ? '<button type="button" class="msgmore" title="More: retry, star, quote, make a card, link" aria-label="more actions">' + ICONS.dots + "</button>" : "") +
      "</div>";
  }
  /** Which icon a tool call gets, and which bucket it counts in. */
  function toolKind(p){
    var t = String(p.tool || p.name || "").toLowerCase(), s = String(p.summary || "").toLowerCase();
    if (p.kind === "mcp_tool_call" || p.server) return "mcp";
    if (/todo/.test(t)) return "plan";
    if (/web_?search|websearch|webfetch|web_fetch/.test(t)) return "web";
    if (/image_view|view_image/.test(t)) return "image";
    if (/bash|shell|exec|command|terminal|run_|^run/.test(t) || /^(shell|bash|\$)[: ]/.test(s)) return "run";
    if (/edit|write|patch|apply|notebook|create_file|str_replace/.test(t)) return "edit";
    if (/grep|glob|search|find|ls$|list/.test(t)) return "search";
    if (/web|fetch|browse|url/.test(t)) return "web";
    if (/read|view|open|cat/.test(t)) return "read";
    if (/task|agent/.test(t)) return "agent";
    return "tool";
  }
  var TOOL_ICON = { run: "terminal", edit: "pencil", search: "search", web: "globe", read: "file", agent: "agents", tool: "gear", mcp: "plug", plan: "tasks", image: "image" };
  /** "Ran 2 commands, read 3 files" — what a folded stretch of tool use did. */
  function actSummary(rows){
    var n = { run: 0, edit: 0, search: 0, web: 0, read: 0, agent: 0, tool: 0, mcp: 0, plan: 0, image: 0 };
    rows.forEach(function(r){ var k = r.getAttribute("data-tk") || "tool"; n[k] = (n[k] || 0) + 1; });
    var out = [];
    function one(k, verb, noun){ if (n[k]) out.push(verb + " " + n[k] + " " + noun + (n[k] === 1 ? "" : "s")); }
    one("run", "ran", "command"); one("read", "read", "file"); one("edit", "edited", "file");
    one("search", "searched", "time"); one("web", "fetched", "page"); one("agent", "started", "sub-agent"); one("tool", "used", "tool");
    one("mcp", "called", "MCP tool"); one("image", "viewed", "image");
    if (n.plan) out.push("updated the plan");
    var s = out.join(", ");
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : rows.length + " actions";
  }

  /**
   * An orchestrator's plan block as a plan, not a page of JSON.
   *
   * The engine reads the "loom" fence; people shouldn't have to. Parsed here
   * from the already-escaped text (so it's unescaped first, then every field
   * is escaped again on the way out). A fence that doesn't parse — a reply cut
   * off mid-block — keeps its raw form, folded, rather than vanishing.
   */
  function unesc(s){
    return String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  }
  /** A message as one line of plain words: no heading marks, fences or runs of space. */
  function plainPreview(s, max){
    var t = String(s || "").replace(/\x60{3}[\s\S]*?(\x60{3}|$)/g, " ").replace(/^\s*#{1,6}\s*/gm, "").replace(/[*_\x60]+/g, "").replace(/\s+/g, " ").trim();
    return t.length > max ? t.slice(0, max - 1) + "…" : t;
  }
  function planCardHtml(escapedCode){
    var raw = unesc(escapedCode), data = null;
    try { data = JSON.parse(raw); } catch (e) { data = null; }
    var acts = data && (Array.isArray(data) ? data : data.actions);
    var rawFold = '<details class="pcraw"><summary>Raw plan</summary><div class="mdcodewrap"><button class="mdcopy" type="button" title="copy">' + ICONS.copy +
      '</button><pre class="mdcode"><code>' + escapedCode + "</code></pre></div></details>";
    if (!Array.isArray(acts)) {
      return '<div class="plancard bad"><div class="pch">' + ICONS.orchestra + "<span>Plan block that didn\u2019t parse</span></div>" + rawFold + "</div>";
    }
    // A round with nothing in it is legal — the orchestrator is still reading.
    if (!acts.length) return '<div class="planquiet">' + ICONS.orchestra + "<span>No tasks this round \u2014 still looking</span></div>";
    var spawns = [], rows = [];
    acts.forEach(function(a){ if (a && a.type === "spawn") spawns.push(a); });
    acts.forEach(function(a){
      if (!a || typeof a !== "object") return;
      if (a.type === "spawn") {
        var meta = [];
        if (a.dependsOn && a.dependsOn.length) meta.push("after " + a.dependsOn.map(esc).join(", "));
        if (a.touches && a.touches.length) meta.push('<span class="pctouch">' + a.touches.slice(0, 4).map(esc).join(" \u00b7 ") + (a.touches.length > 4 ? " \u2026" : "") + "</span>");
        rows.push('<li class="pcrow"><span class="pcid">' + esc(a.id || "task") + '</span><div class="pcbody"><div class="pct">' + esc(a.title || "untitled task") + "</div>" +
          (meta.length ? '<div class="pcmeta">' + meta.join(" \u00b7 ") + "</div>" : "") + "</div>" +
          '<span class="pcag">' + agentGlyph(kindOf(a.agent) || (AGENT_LABELS[a.agent] ? a.agent : null), a.agent) + esc(labelOf(a.agent)) + "</span></li>");
      } else if (a.type === "send") {
        rows.push('<li class="pcrow note"><span class="pcid">' + esc(a.task || "") + '</span><div class="pcbody"><div class="pct">Follow-up</div><div class="pcmeta">' +
          esc(plainPreview(a.message, 220)) + "</div></div></li>");
      } else if (a.type === "cancel") {
        rows.push('<li class="pcrow note"><span class="pcid">' + esc(a.task || "") + '</span><div class="pcbody"><div class="pct">Cancelled</div></div></li>');
      } else if (a.type === "ask") {
        rows.push('<li class="pcask">' + ICONS.help + "<span>" + esc(a.question || "") + "</span></li>");
      } else if (a.type === "done") {
        rows.push('<li class="pcdone">' + ICONS.check + "<span>" + esc(a.summary || "Done") + "</span></li>");
      }
    });
    var head = spawns.length ? spawns.length + " task" + (spawns.length === 1 ? "" : "s") :
      acts.some(function(a){ return a && a.type === "done"; }) ? "Wrapping up" :
      acts.some(function(a){ return a && a.type === "ask"; }) ? "A question for you" : "Next steps";
    return '<div class="plancard"><div class="pch">' + ICONS.orchestra + '<span>Plan</span><span class="pcn">' + esc(head) + "</span></div>" +
      '<ol class="pclist">' + rows.join("") + "</ol>" + rawFold + "</div>";
  }

  /**
   * How long a provider says to wait, from its own words: "try again in 23s",
   * "retry after 2 minutes", "Retry-After: 60", "resets in 1h 5m". 0 when it
   * doesn't say — no guessing a countdown.
   */
  function retryUntil(text, at){
    var ms = retryAfterMs(text);
    if (ms) return at + ms;
    // OpenRouter and friends say when, not how long: X-RateLimit-Reset (epoch s or ms)
    var m = String(text || "").match(/ratelimit-reset["':\s]+(\d{10,13})/i);
    if (!m) return 0;
    var n = Number(m[1]); if (n < 1e12) n *= 1000;
    return n > at && n - at < 48 * 3600000 ? n : 0;
  }
  function retryAfterMs(text){
    var t = String(text || "");
    var m = t.match(/retry-after["':\s]+(\d{1,6})/i);
    if (m) return Number(m[1]) * 1000;
    m = t.match(/(?:try again|retry|resets?|available again)[^0-9]{0,24}(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?)\b(?:\s*(\d+)\s*(m|mins?|minutes?|s|secs?|seconds?)\b)?/i);
    if (!m) return 0;
    function unit(n, u){
      u = u.toLowerCase();
      if (/^ms|^milli/.test(u)) return n;
      if (/^s/.test(u)) return n * 1000;
      if (/^m/.test(u)) return n * 60000;
      return n * 3600000;
    }
    var ms = unit(Number(m[1]), m[2]) + (m[3] ? unit(Number(m[3]), m[4]) : 0);
    return ms > 0 && ms < 48 * 3600000 ? ms : 0;
  }
  function untilText(until){
    var s = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    if (s <= 0) return "Retry now";
    var h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return "Retry in " + (h ? h + ":" + String(mm).padStart(2, "0") : mm) + ":" + String(ss).padStart(2, "0");
  }
  /**
   * The empty-state mark: threads on a loom, warp and weft, with one bright
   * thread for the thing that isn't there yet. Drawn, not an image, so it
   * follows the theme.
   */
  function emptyArt(tone){
    var c = tone === "brain" ? "var(--shuttle)" : "var(--thread)";
    var warp = "", weft = "";
    for (var i = 0; i < 7; i++) warp += '<line x1="' + (20 + i * 16) + '" y1="14" x2="' + (20 + i * 16) + '" y2="86" stroke="currentColor" stroke-opacity=".22" stroke-width="2" stroke-linecap="round"/>';
    for (var j = 0; j < 4; j++) {
      var y = 26 + j * 16, d = "M12 " + y;
      for (var k = 0; k < 7; k++) d += " Q" + (20 + k * 16) + " " + (y + (k % 2 === j % 2 ? -5 : 5)) + " " + (28 + k * 16) + " " + y;
      weft += '<path d="' + d + '" fill="none" stroke="' + (j === 2 ? c : "currentColor") + '" stroke-opacity="' + (j === 2 ? "1" : ".32") + '" stroke-width="' + (j === 2 ? "2.6" : "2") + '" stroke-linecap="round"' + (j === 2 ? ' class="eaglow"' : "") + "/>";
    }
    return '<svg class="emptyart" viewBox="0 0 136 100" aria-hidden="true">' + warp + weft + "</svg>";
  }
  function lineFor(e){
    var p = e.payload || {};
    if (e.kind === "message") {
      if (!e.agentId) {
        // Loom briefing an orchestrator is a page of instructions, not a line:
        // fold it, headed by its first line, so the plan it produced stays in view.
        if (p.author === "loom" && p.orchestra) {
          return '<details class="orchbrief"><summary>\u25b8 Loom \u2192 orchestrator: ' + esc(String(p.text || "").split("\n")[0].slice(0, 120)) + "</summary>" +
            '<div class="md">' + mdToHtml(p.text) + "</div></details>";
        }
        if (p.author === "loom") return '<div class="sys">\u25b8 ' + esc(String(p.text).split("\n")[0]) + "</div>";
        // The orchestrator's brief to a worker opens every task thread. It is
        // not yours, so it must not wear your bubble.
        if (p.author === "orchestrator") {
          return '<div class="msg agent orchbriefmsg"><div class="who"><span class="av orch">' + ICONS.orchestra + '</span><span class="wn">Orchestrator</span>' +
            (p.orchestra && p.orchestra.taskId ? '<span class="thinktag">brief \u00b7 ' + esc(p.orchestra.taskId) + "</span>" : "") +
            '<span class="wt">' + clock(e.ts) + "</span></div>" +
            '<div class="bubble md" style="border-left-color:var(--thread)">' + mdToHtml(p.text) +
            (tview() === "verbose" ? rawBlock(p) : "") + "</div></div>";
        }
        // Your own messages: markdown too, so a pasted snippet or list reads right.
        // Attachments lead the text as "[image] path" lines: pictures, not paths.
        var att = splitAttachments(String(p.text || ""));
        return '<div class="msg user" data-id="' + Number(e.id || 0) + '" data-ts="' + Number(e.ts || 0) + '" data-raw="' + esc(encodeURIComponent(String(p.text || ""))) + '">' +
          // a teammate in a shared chat (Share live) is named; your own messages aren't
          (p.by ? '<div class="uby">' + ICONS.team + esc(String(p.by)) + "</div>" : "") +
          (att.html ? '<div class="uatts">' + att.html + "</div>" : "") +
          (att.text.trim() || !att.html ? '<div class="bubble md">' + mdToHtml(att.text) + "</div>" : "") +
          '<div class="mt"><button type="button" class="uact uedit" title="Edit and send again" aria-label="edit and send again">' + ICONS.pencil + "</button>" +
          '<button type="button" class="uact ucopy" title="Copy" aria-label="copy your message">' + ICONS.copy + "</button>" +
          (e.id && state.starSet && state.starSet[e.id] ? '<span class="wstar" title="starred">' + ICONS.star + "</span>" : "") +
          '<button type="button" class="uact ustar" title="Bookmark" aria-label="bookmark your message">' + ICONS.star + "</button>" +
          '<button type="button" class="uact msgmore" title="Message actions" aria-label="more actions">' + ICONS.dots + "</button>" +
          // a steer went into a turn that was already running, not a new one (#373)
          (p.steer ? '<span class="usteer" title="sent into the turn that was running">steered</span>' : "") +
          '<span class="wt" data-rel="' + Number(e.ts || 0) + '" title="' + esc(new Date(Number(e.ts) || Date.now()).toLocaleString()) + '">' + relClock(e.ts) + "</span></div></div>";
      }
      var h = hue(e.agentId);
      // Reasoning / thinking (codex, grok, and now claude) renders as a distinct
      // collapsible block above the reply — dimmed, folded by default, so it's
      // there when you want it and out of the way when you don't.
      if (p.reasoning) {
        // At Normal the reasoning isn't the transcript — it's the working out.
        // Thinking folds it in; Verbose opens it.
        var tv = tview();
        if (tv === "normal") return "";
        return '<div class="msg agent thinking" data-agent="' + esc(e.agentId) + '">' +
          '<details class="thinkbox"' + (tv === "verbose" ? " open" : "") + "><summary>" + ICONS.spark + "Thought for a moment</summary><div class=\"md\">" +
          mdToHtml(p.text) + "</div></details></div>";
      }
      return '<div class="msg agent' + (p.partial ? " partial" : "") + '" data-agent="' + esc(e.agentId) + '" data-id="' + Number(e.id || 0) + '" data-ts="' + Number(e.ts || 0) + '">' +
        whoHtml(e, p.partial ? '<span class="thinktag stopped">stopped</span>' : "") +
        '<div class="bubble md" style="border-left-color:hsl(' + h + ',50%,var(--selvage-l))">' + mdToHtml(p.text) + "</div>" +
        (p.partial ? '<div class="msgfoot"><button type="button" class="btn xs outline" data-continue="' + esc(e.agentId) + '">' + ICONS.play + "Continue</button>" +
          '<span class="mfh">ask ' + esc(labelOf(e.agentId)) + " to pick up where it stopped</span></div>" : "") +
        // A plan the agent proposed in plan mode: the next step is yours — build it, or change it.
        (p.proposedPlan ? '<div class="msgfoot planfoot"><span class="pftag">' + ICONS.spark + "Proposed plan</span>" +
          '<button type="button" class="btn xs primary" data-planimpl="' + esc(e.agentId) + '">' + ICONS.play + "Implement the plan</button>" +
          '<button type="button" class="btn xs outline" data-planrevise="' + esc(e.agentId) + '">' + ICONS.pencil + "Revise</button></div>" : "") +
        "</div>";
    }
    if (e.kind === "tool_call") {
      var tk = toolKind(p);
      var det = toolDetail(p, tk);
      var failed = p.ok === false || !!p.error || (typeof p.exitCode === "number" && p.exitCode !== 0);
      // images a tool returned sit on their own line, outside the folded activity group, so they're seen
      var imgs = (p.images || []).length ? '<div class="toolimgs" data-agent="' + esc(e.agentId || "") + '">' + p.images.map(function(im){
        var att = /^\.loom\/attachments\//.test(im.path);
        return '<button type="button" class="toolimg"' + (att ? "" : ' data-artifact="' + esc(im.path) + '"') + ' title="' + esc(im.path) + '"><img ' + (att ? 'data-att="' : 'data-projimg="') + esc(im.path) + '" alt=""></button>';
      }).join("") + "</div>" : "";
      return '<div class="tool' + (det ? " hasdet" : "") + (failed ? " tfail" : "") + '" data-event-id="' + Number(e.id || 0) + '" data-tk="' + tk + '" data-agent="' + esc(e.agentId || "") + '"' + (p.parent ? ' data-parent="' + esc(p.parent) + '"' : "") + ">" +
        '<span class="ti">' + (ICONS[TOOL_ICON[tk]] || ICONS.gear) + "</span>" +
        (p.server ? '<span class="tsrv">' + esc(p.server) + "</span>" : "") +
        '<span class="tx">' + esc(p.server ? String(p.summary || "").replace(/^[^·]*·\s*/, "") : (p.summary || p.tool || p.name)) + "</span>" +
        (typeof p.exitCode === "number" && p.exitCode !== 0 ? '<span class="tbad">exit ' + p.exitCode + "</span>" : failed ? '<span class="tbad">failed</span>' : "") +
        (det ? '<span class="tchev">' + ICONS.chevron + "</span>" + '<div class="tooldet">' + det + "</div>" : "") +
        (tview() === "verbose" ? rawBlock(p) : "") + "</div>" + imgs;
    }
    // a model agent moving to its next model (a busy or app-only free model), and a CLI stopping early: say so
    if (e.kind === "status" && p.state === "model_cap_warning") return '<div class="sys">' + esc(p.text || "") + "</div>";
    if (e.kind === "status" && p.state === "git_failed") return '<div class="sys warnline">Git: ' + esc(p.text || "commit failed") + "</div>";
    if (e.kind === "status" && p.state === "chat_branch") return '<div class="sys">Branch: ' + esc(p.branch || "") + "</div>";
    if (e.kind === "status" && p.state === "model_fallback") {
      return '<div class="sys">\u21aa ' + esc(String(p.from || "")) + " \u2192 " + esc(String(p.to || "")) + (p.reason ? ' <span style="opacity:.7">\u2014 ' + esc(String(p.reason).slice(0, 160)) + "</span>" : "") + "</div>";
    }
    if (e.kind === "status" && p.state === "loop_detected") return loopCard(e);
    // Blast-Radius Shield (core/shield.ts): a command that can't be taken back
    if (e.kind === "status" && p.state === "shield_tripped") {
      return '<div class="shieldcard" data-agent="' + esc(e.agentId || "") + '"><div class="sdh">\u26d4 <b>' + esc(labelOf(e.agentId)) + " ran " + esc(String(p.what || "a dangerous command")) + "</b></div>" +
        '<code class="sdc">' + esc(String(p.command || "").slice(0, 300)) + "</code>" +
        '<div class="sdw">' + esc(String(p.why || "")) + (p.stopped ? ". Loom stopped the turn." : ".") + " Rewind on the turn\u2019s card puts the files back." + "</div>" +
        (p.stopped ? "" : '<div class="sdb"><button type="button" class="btn xs" data-shield-stop="' + esc(e.chat || "") + '">' + ICONS.stop + "Stop the turn</button></div>") + "</div>";
    }
    // Quota Relay: an agent ran out of quota and the work changed hands (or waits for the reset)
    if (e.kind === "status" && (p.state === "quota_relay" || p.state === "quota_redirect" || p.state === "quota_limit" || p.state === "quota_reset")) {
      var qcls = p.state === "quota_reset" ? "ok" : p.state === "quota_relay" && p.to ? "warn" : "warn";
      return '<div class="sys ' + qcls + ' quota" data-quota="' + esc(p.state) + '" title="' + esc(String(p.reason || "")) + '">\u21c4 ' + esc(String(p.text || "")) + "</div>";
    }
    if (e.kind === "status" && p.state === "stopped_early") return '<div class="sys">\u25a0 ' + esc(labelOf(e.agentId)) + " stopped early" + (p.reason ? " (" + esc(String(p.reason)) + ")" : "") + "</div>";
    // the agent's todo list, as a checklist (the thread keeps the newest one per turn in place)
    if (e.kind === "status" && p.state === "plan_updated" && Array.isArray(p.plan) && p.plan.length) {
      var doneN = p.plan.filter(function(x){ return x.status === "completed"; }).length;
      return '<div class="plancheck" data-agent="' + esc(e.agentId || "") + '"><div class="pch">' + ICONS.tasks + "<span>Plan</span>" +
        '<span class="pcn">' + doneN + "/" + p.plan.length + "</span>" + (p.explanation ? '<span class="pce">' + esc(String(p.explanation).slice(0, 140)) + "</span>" : "") + "</div>" +
        '<ul class="pcl">' + p.plan.map(function(x){
          return '<li class="pc-' + esc(x.status || "pending") + '"><span class="pcb"></span><span>' + esc(x.step) + "</span></li>";
        }).join("") + "</ul></div>";
    }
    if (e.kind === "file_edit") {
      var fdiff = p.diff ? '<span class="tchev">' + ICONS.chevron + '</span><div class="tooldet md">' + mdToHtml("```diff\n" + String(p.diff) + "\n```") + "</div>" : "";
      return '<div class="tool' + (p.diff ? " hasdet" : "") + '" data-event-id="' + Number(e.id || 0) + '" data-tk="edit" data-agent="' + esc(e.agentId || "") + '"><span class="ti">' + ICONS.pencil + '</span><span class="tx">' + esc(p.path) + "</span>" + fdiff +
        (ARTIFACT_EXT.test(String(p.path || "")) ? '<button type="button" class="artchip mini" data-artifact="' + esc(p.path) + '" title="preview ' + esc(p.path) + '">' + ICONS.play + "Preview</button>" : "") + "</div>";
    }
    if (e.kind === "turn_diff") {
      var fl = (p.files || []).map(function(f){ return f.path; });
      var enc = p.patch ? encodeURIComponent(String(p.patch)) : "";
      var lbl = "Edited " + fl.length + " file" + (fl.length === 1 ? "" : "s");
      // Review Triage: the files worth a careful look, first (core/review-triage.ts)
      var tri = Array.isArray(p.triage) ? p.triage : [];
      var look = tri.filter(function(t){ return t.level === "high" || t.level === "medium"; }).slice(0, 3);
      var triRow = look.length ? '<div class="tctri"><span class="tctl">Review first</span>' + look.map(function(t){
          var base = String(t.path).split("/").pop();
          return '<button type="button" class="trchip lv-' + esc(t.level) + '" data-triage-file="' + esc(t.path) + '" title="' + esc(t.path + " \u2014 " + (t.reasons || []).join(" \u00b7 ")) + '">' +
            "<b>" + esc(base) + "</b>" + ((t.reasons || [])[0] ? '<span class="trr">' + esc(t.reasons[0]) + "</span>" : "") + "</button>";
        }).join("") + (tri.filter(function(t){ return t.level !== "low"; }).length > look.length ? '<span class="trmore">+' + (tri.filter(function(t){ return t.level !== "low"; }).length - look.length) + " more</span>" : "") + "</div>" : "";
      return '<div class="turncard" data-patch="' + enc + '" data-label="' + esc(lbl) + '"' + (tri.length ? ' data-triage="' + encodeURIComponent(JSON.stringify(tri)) + '"' : "") + ">" +
        '<div class="tch"><span class="tci">' + ICONS.pencil + "</span><span>" + lbl + "</span>" +
        '<span class="tca">+' + Number(p.added || 0) + '</span><span class="tcd">\u2212' + Number(p.removed || 0) + "</span>" +
        (p.checkpoint ? '<button class="tcrw" type="button" data-rewind="' + esc(p.checkpoint) +
            '" title="put these files back the way they were before this turn">' + ICONS.rewind + "Rewind</button>" : "") +
        '<button class="tcrw tcproof" type="button" data-proof-at="' + esc(String(e.id)) +
            '" title="check this turn: what it claimed against what ran, and the tests again in a clean checkout">' + ICONS.shield + "Check it</button>" +
        '<span class="tchev">\u25b8</span></div>' +
        '<div class="tcf">' + esc(fl.slice(0, 4).join(", ")) + (fl.length > 4 ? " \u2026" : "") + "</div>" +
        triRow +
        artifactChips((p.files || []).filter(function(f){ return f.status !== "deleted" && f.status !== "D"; }).map(function(f){ return f.path; })) +
        '<div class="tcdiff" style="display:none"></div></div>';
    }
    // starting on someone else's unfinished edits: say so (#313)
    if (e.kind === "status" && p.state === "dirty_start") return '<div class="sys warnline">\u26a0 ' + esc(String(p.text || "")) + "</div>";
    if (e.kind === "proof") return proofCard(e);
    if (e.kind === "shift") return shiftCard(e);
    if (e.kind === "review") return reviewCard(e);
    if (e.kind === "council") return councilCard(e);
    if (e.kind === "checkpoint") {
      if (p.reason !== "rewound") return tview() === "verbose" ? '<div class="sys" style="opacity:.6">\u21ba checkpoint \u00b7 ' + esc(p.label || p.id) + "</div>" : "";
      return '<div class="sys ok">\u21ba Rewound to \u201c' + esc(String(p.label || p.id).slice(0, 80)) + '\u201d \u00b7 ' +
        Number(p.files || 0) + " file" + (Number(p.files || 0) === 1 ? "" : "s") +
        (p.undo ? ' <button class="btn xs outline" type="button" data-rewind="' + esc(p.undo) + '">Undo the rewind</button>' : "") + "</div>";
    }
    // The baton changing hands: a chip with both agents, not a bare glyph the font may not have.
    if (e.kind === "handoff") {
      var who = function(id, c){ return '<span class="' + c + '">' + (id ? agentGlyph(kindOf(id), id, "brand") : "") + esc(id ? labelOf(id) : "\u2014") + "</span>"; };
      // Simple mode drops the word "baton", and the opening hand-out from nobody (devonly)
      return '<div class="handoff' + (p.from ? "" : " devonly") + '" title="the baton passed ' + esc(new Date(Number(e.ts) || Date.now()).toLocaleString()) + '"><span class="hochip">' +
        '<span class="hok devonly">baton</span>' + who(p.from, "a") + '<span class="shuttle">' + ICONS.arrowRight + "</span>" + who(p.to, "b") + "</span></div>";
    }
    // Sub-agents: indent under the turn, marked as borrowed hands — the parent
    // kept the baton, and the thread should read that way.
    if (e.kind === "subtask_started") return '<div class="sys" style="padding-left:22px">\u21b3 ' + esc(e.agentId) + " picks up a subtask for " + esc(p.parent) + ": " + esc(String(p.task || "").slice(0, 90)) + "</div>";
    if (e.kind === "subtask_done") return '<div class="sys" style="padding-left:22px;color:var(--live)">\u21b3 ' + esc(e.agentId) + " finished its subtask</div>";
    if (e.kind === "subtask_failed") return '<div class="sys err" style="padding-left:22px">\u21b3 ' + esc(e.agentId) + " subtask failed: " + esc(String(p.message || "").slice(0, 90)) + "</div>";
    if (e.kind === "suggestion") return '<div class="sys warn">\u2726 ' + esc(p.reason || "handoff suggested") + "</div>";
    if (e.kind === "needs_input") {
      // The one moment Loom exists to surface — an agent blocked on a human —
      // used to be a line of text with nothing to click. Worse in an orchestra
      // thread, where the composer aims at the orchestrator, so typing the
      // answer sent it to the wrong agent entirely (#106).
      var q = String(p.question || "what next?");
      var who = String(e.agentId || "agent");
      // the live instance to answer (a crew seat, an orchestra worker), when it isn't the roster agent
      var askWho = String(p.askAgent || who);
      // A structured question the turn is waiting on: its own options, and the
      // answer goes back to that request rather than as a new message.
      if (p.requestId && p.responseMode !== "message" && Array.isArray(p.questions) && p.questions.length) {
        var multi = p.questions.some(function(qq){ return qq.multiSelect; });
        var custom = p.questions.some(function(qq){ return qq.allowCustomAnswer !== false || !(qq.options || []).length; });
        var secret = p.questions.some(function(qq){ return qq.secret; });
        return '<div class="nicard' + (multi ? " hasmulti" : "") + '" data-niask="' + esc(askWho) + '" data-niwho="' + esc(who) + '" data-nichat="' + esc(e.chat || "") + '" data-nireq="' + esc(p.requestId) + '"' + (secret ? " data-nisecret" : "") + ">" +
          '<div class="nih">' + brandMark(kindOf(who)) + '<span class="niwho">' + esc(labelOf(who)) + "</span>" +
          '<span class="nitag">needs you</span></div>' +
          p.questions.map(function(qq){
            return '<div class="niqb' + (qq.multiSelect ? " multi" : "") + '" data-niqid="' + esc(qq.id) + '">' +
              (qq.header ? '<div class="nitag">' + esc(qq.header) + (qq.multiSelect ? " \u00b7 pick any" : "") + "</div>" : qq.multiSelect ? '<div class="nitag">pick any</div>' : "") +
              '<div class="niq">' + esc(qq.question) + "</div>" +
              ((qq.options || []).length ? '<div class="niopts">' + qq.options.map(function(o){
                return '<button class="nio' + (o.description ? " hasd" : "") + '" type="button" data-nipick="' + esc(o.label) + '" data-niqid="' + esc(qq.id) + '"' +
                  (qq.multiSelect ? ' aria-pressed="false"' : "") + ">" +
                  (qq.multiSelect ? '<span class="nibox"></span>' : "") + '<span class="nil">' + esc(o.label) + "</span>" +
                  (o.description ? '<span class="niod">' + esc(o.description) + "</span>" : "") + "</button>";
              }).join("") + "</div>" : "") + "</div>";
          }).join("") +
          '<div class="nirow">' + (custom ? '<input class="nitext"' + (secret ? ' type="password" autocomplete="off"' : "") + ' placeholder="' + ((p.questions[0].options || []).length ? "or answer in your words\u2026" : "your answer\u2026") + '" spellcheck="false">' : '<span class="spacer"></span>') +
          '<button class="btn primary xs nisend" type="button">' + (multi ? "Submit" : "Send") + "</button></div>" +
          '<div class="nidone"></div></div>';
      }
      var opts = questionChoices(q);
      return '<div class="nicard" data-niask="' + esc(who) + '" data-nichat="' + esc(e.chat || "") + '">' +
        '<div class="nih">' + brandMark(kindOf(who)) + '<span class="niwho">' + esc(who) + "</span>" +
        '<span class="nitag">needs you</span></div>' +
        '<div class="niq">' + esc(q) + "</div>" +
        (opts.length ? '<div class="niopts">' + opts.map(function(o){
          return '<button class="nio" type="button" data-nipick="' + esc(o) + '">' + esc(o) + "</button>";
        }).join("") + "</div>" : "") +
        '<div class="nirow"><input class="nitext" placeholder="answer ' + esc(who) + '…" spellcheck="false">' +
        '<button class="btn primary xs nisend" type="button">Send</button></div>' +
        '<div class="nidone"></div></div>';
    }
    if (e.kind === "decision") return '<div class="sys">\u2605 ' + esc(p.text) + "</div>";
    if (e.kind === "memory_import") return '<div class="sys" style="color:var(--thread-ink)">\u25c8 imported ' + esc(p.file) + " into the shared brain</div>";
    if (e.kind === "error") {
      // An error is a card: what happened in words, who it happened to, and
      // the provider's raw payload folded underneath — not a red wall of JSON.
      var msg = String(p.message || "something went wrong");
      var cutAt = msg.search(/[\[{]/);
      var head = (cutAt > 12 ? msg.slice(0, cutAt) : msg).replace(/[\s:\-—(]+$/, "");
      var rest = cutAt > 12 ? msg.slice(cutAt) : "";
      if (head.length > 240) { rest = head.slice(240) + rest; head = head.slice(0, 240) + "\u2026"; }
      var detail = rest || (p.stderr ? String(p.stderr) : "");
      // A limit that says when it lifts gets a countdown and a retry that waits for it.
      var until = retryUntil(msg + " " + detail, Number(e.ts || Date.now()));
      var limited = /quota|rate.?limit|429|too many requests|credit|insufficient|billing|exceeded/i.test(msg);
      return '<div class="sys err errcard"' + (e.agentId ? ' data-agent="' + esc(e.agentId) + '"' : "") + ' data-ts="' + Number(e.ts || 0) + '">' +
        '<div class="errh">' + ICONS.alert + "<span>" + (e.agentId ? "<b>" + esc(labelOf(e.agentId)) + "</b> · " : "") + esc(head) + "</span></div>" +
        (detail ? '<details class="errd"><summary>Details</summary><pre>' + esc(detail.slice(0, 4000)) + "</pre></details>" : "") +
        '<div class="erra">' +
          (e.agentId ? '<button type="button" class="btn xs' + (limited ? " primary" : " outline") + '" data-errother="' + esc(e.agentId) + '">' + ICONS.agents + "Send to another agent</button>" : "") +
          (until && until > Date.now() ? '<button type="button" class="btn xs outline" data-errwait="' + esc(e.agentId || "") + '" data-until="' + until + '">' + ICONS.clock + '<span class="errcd" data-until="' + until + '">' + untilText(until) + "</span></button>" : "") +
          '<button type="button" class="btn xs ghost" data-errcopy="1">' + ICONS.copy + "Copy details</button>" +
        "</div></div>";
    }
    if (e.kind === "route_started") {
      if (p.mode === "dynamic") return '<div class="sys">\u25b8 route "auto" started \u2014 ' + esc(p.router) + " picks each hop</div>";
      return '<div class="sys">\u25b8 route started: ' + esc((p.steps || []).join(" \u2192 ")) + "</div>";
    }
    if (e.kind === "route_step") {
      var pos = p.of ? "step " + (Number(p.step) + 1) + "/" + Number(p.of) : "hop " + (Number(p.step) + 1);
      if (p.skipped) {
        return '<div class="sys" style="opacity:.65">\u2937 ' + pos + " \u2192 " + esc(p.agent) +
          " " + esc(p.reason || "skipped") + "</div>";
      }
      return '<div class="sys">\u25b8 ' + pos + " \u2192 " + esc(p.agent) +
        (p.reason ? ' <span style="opacity:.7">(' + esc(p.reason) + ")</span>" : "") + "</div>";
    }
    if (e.kind === "route_paused") return '<div class="sys warn">\u23f8 route paused \u2014 ' + esc(p.agent) + " asks: " + esc(p.question) + "</div>";
    if (e.kind === "route_resumed") return '<div class="sys">\u25b8 route resumed</div>';
    if (e.kind === "route_completed") return '<div class="sys ok">\u2713 route completed</div>';
    if (e.kind === "route_failed") return '<div class="sys ' + (p.aborted ? "warn" : "err") + '">\u2298 ' + esc(p.reason || "route ended") + "</div>";
    if (e.kind === "run_complete") {
      // The end of a turn: how long it took, what it ran on, what it cost —
      // the three things you'd otherwise go to the Observatory to find out.
      var bits = [esc(labelOf(e.agentId))];
      if (p.durationMs) bits.push(durfmt(p.durationMs));
      if (p.model) bits.push(esc(shortModel(p.model)));
      if (p.costUsd) bits.push(money(p.costUsd));
      var outTok = Number(p.outputTokens || 0);
      if (outTok) bits.push(outTok >= 1000 ? (outTok / 1000).toFixed(1) + "k tokens out" : outTok + " tokens out");
      return '<div class="turnend" data-agent="' + esc(e.agentId || "") + '">' + ICONS.check + "<span>" + bits.join(" \u00b7 ") + "</span></div>";
    }
    if (e.kind === "orchestra") return orchLine(p);
    // An agent in "always ask" waiting on you: a card with the two answers.
    // Its answer arrives as a second event, which folds the card (append()),
    // so this line only shows when the card itself is out of the window.
    // Native harness housekeeping. Compaction is shown while it runs (the
    // row folds when it ends, see thread.js) and once it is done; the rest of
    // the usage reports feed the agent's context meter, not the thread.
    if (e.kind === "status") {
      if (p.state === "memory_injection" && !(p.memories || []).length) return "";
      if (p.state === "memory_injection") return '<details class="sys memory-injection devonly"><summary>Why was this injected? · Turn ' + esc(p.turn) + '</summary>' +
        ((p.memories || []).length ? p.memories.map(function(m){ return '<p>' + esc(m.text) + ' · score ' + esc(Number(m.score).toFixed(3)) + ' · ' + esc(m.reason) + '</p>'; }).join('') : '<p>No memories injected.</p>') + '</details>';
      if (p.state === "compacting") return '<div class="sys live compacting" data-agent="' + esc(e.agentId || "") + '"><span class="busy"></span> ' +
        esc(labelOf(e.agentId)) + " is compacting its context\u2026</div>";
      if (p.state === "native_compacted") return '<div class="sys">\u21bb ' + esc(labelOf(e.agentId)) + " compacted its context" +
        (p.preTokens ? " \u00b7 " + tokens(p.preTokens) + (p.postTokens ? " \u2192 " + tokens(p.postTokens) : "") + " tokens" : "") + "</div>";
      if (p.state === "notice" && p.message) return '<div class="sys warn">! ' + esc(String(p.message).slice(0, 300)) + (p.retrying ? " \u2014 retrying" : "") + "</div>";
      return "";
    }
    if (e.kind === "approval") {
      if (p.phase === "requested") return approvalCard({ approvalId: p.approvalId, agent: e.agentId, tool: p.tool, input: p.input, expiresAt: p.expiresAt, sessionOption: p.sessionOption, ts: e.ts });
      if (p.phase === "decided") return '<div class="sys apl">' + (p.behavior === "allow" ? '<span class="ok">\u2713 allowed</span> ' : '<span class="no">\u2715 denied</span> ') +
        esc(p.tool || "tool") + " for " + esc(labelOf(e.agentId)) + (p.message ? " \u2014 " + esc(p.message) : "") + "</div>";
    }
    return "";
  }


  /**
   * One orchestra step as a thread line. Every phase gets words; an unknown
   * one still reads as a sentence, never as the payload it came in.
   */
  var ORCH_TASK_ST = { pending: ["pending", "off"], running: ["running", "live"], done: ["done", "ok"],
    conflict: ["conflict", "warn"], needs_input: ["needs input", "warn"], failed: ["failed", "err"], cancelled: ["cancelled", "off"] };

  var ORCH_RUN_ST = { starting: ["starting", "live"], planning: ["planning", "live"], running: ["running", "live"],
    reviewing: ["reviewing", "live"], waiting_human: ["needs you", "warn"], completed: ["completed", "ok"],
    failed: ["failed", "err"], aborted: ["aborted", "off"], moved: ["moved", "off"] };

  // Loom Teams, Phase 4: a goal PR's way to main (LandingState.state, D52\u2013D63)
  var LAND_ST = { open: ["PR open", "off"], pending: ["checks running", "live"], green: ["green", "ok"], failing: ["failing", "err"],
    fixing: ["fixing", "live"], needs_human: ["needs you", "warn"], queued: ["queued", "off"], landing: ["landing", "live"], merged: ["merged", "ok"], closed: ["closed", "off"] };

  function landPill(l){
    var s = LAND_ST[l && l.state] || [(l && l.state) || "\u2014", "off"];
    return '<span class="opill ' + s[1] + '" data-lstate="' + esc(l && l.state) + '"><span class="odot ' + s[1] + '"></span>' + esc(s[0]) + "</span>";
  }

  function orchLine(p){
    var ph = p.phase;
    var tone = { ok: " ok", warn: " warn", err: " err" };
    function row(cls, html, attrs){ return '<div class="sys orch' + (cls || "") + '"' + (attrs || "") + ">" + html + "</div>"; }
    function names(list){ return (list || []).map(function(id){ return esc(labelOf(id)); }).join(", "); }
    if (ph === "started") {
      var o = p.orchestrator || {};
      if (p.race) return row(" start", ICONS.play + "Race started \u2014 " + (names(p.workers) || "every agent") + " each take the same goal, side by side") +
        (p.note ? row(" warn", "\u26a0 " + esc(p.note)) : "");
      return row(" start", ICONS.orchestra + "Orchestra started \u2014 " + esc(agentLabel(o.kind, o.agent)) + " is orchestrating " +
        (names(p.workers) || "its workers") + (p.maxParallel ? " (" + Number(p.maxParallel) + " in parallel)" : "")) +
        (p.note ? row(" warn", "\u26a0 " + esc(p.note)) : "");
    }
    if (ph === "plan") {
      var acts = {};
      (p.actions || []).forEach(function(a){ acts[a] = (acts[a] || 0) + 1; });
      var said = [];
      if (acts.spawn) said.push(acts.spawn + " new task" + (acts.spawn === 1 ? "" : "s"));
      if (acts.send) said.push(acts.send + " follow-up" + (acts.send === 1 ? "" : "s"));
      if (acts.cancel) said.push(acts.cancel + " cancelled");
      if (acts.ask) said.push("a question for you");
      if (acts.done) said.push("done");
      return row("", "Round " + Number(p.round || 1) + ": orchestrator planned \u2014 " + (said.join(", ") || "no changes")) +
        (p.rejected && p.rejected.length ? row(" warn", "\u26a0 not applied: " + esc(p.rejected.join("; ").slice(0, 240))) : "");
    }
    if (ph === "task" && p.task) {
      var t = p.task, st = ORCH_TASK_ST[t.status] || [t.status || "", "off"];
      // Each task runs in its own thread. The row that announces it is the
      // way in — otherwise the orchestrator names threads you can only find
      // by hunting the sidebar for a title you half remember (#100).
      var inner = esc(t.id) + " \u00b7 " + esc(String(t.title || "").slice(0, 80)) + " \u2192 " +
        agentGlyph(t.kind, t.agent) + esc(agentLabel(t.kind, t.agent)) + " \u00b7 " + esc(st[0]);
      return row(tone[st[1]] || "", t.chat
        ? '<button class="tlink" type="button" data-gochat="' + esc(t.chat) + '" title="open ' + esc(t.id) + '\u2019s thread">' +
            inner + '<span class="tlinkgo">' + ICONS.thread + "</span></button>"
        : inner, ' data-otask="' + esc((p.runId || "") + "/" + t.id) + '"');
    }
    if (ph === "task_started") return row("", "\u25b8 " + esc(p.taskId) + " started \u2014 " + esc(String(p.title || "").slice(0, 90)) + (p.agent ? " \u00b7 " + esc(labelOf(p.agent)) : ""));
    if (ph === "task_finished") {
      var fs = ORCH_TASK_ST[p.status] || [p.status || "finished", "off"], nf = (p.files || []).length;
      return row(tone[fs[1]] || "", (fs[1] === "ok" ? "\u2713 " : "\u25a0 ") + esc(p.taskId) + " finished \u00b7 " + esc(fs[0]) +
        (nf ? " \u00b7 " + nf + " file" + (nf === 1 ? "" : "s") + " changed" : ""));
    }
    if (ph === "reviewing") return row("", "Round " + Number(p.round || 1) + ": orchestrator reviewing results");
    if (ph === "waiting") return row(" warn", "\u23f8 Orchestrator asks: " + esc(p.question || "what next?"));
    if (ph === "completed" && p.race) {
      var rn = (p.tasks || []).length;
      return '<div class="sys orch ok odone">' +
        '<div class="odh">' + ICONS.check + '<b>Race finished</b><span class="odm">' + rn + " entrant" + (rn === 1 ? "" : "s") + " · " + money(p.costUsd) + "</span></div>" +
        '<div class="oda"><button class="btn xs primary" type="button" data-orch-compare="' + esc(p.runId) + '">Compare &amp; pick</button></div></div>';
    }
    if (ph === "completed") {
      // The end of a run is a result, not a status line: what it did, what it
      // cost, where it is, and the one button that matters next.
      var n = (p.tasks || []).length;
      var meta = [n + " task" + (n === 1 ? "" : "s"), money(p.costUsd)];
      if (p.branch) meta.push('<code class="obr">' + esc(p.branch) + "</code>");
      return '<div class="sys orch ok odone">' +
        '<div class="odh">' + ICONS.check + '<b>Orchestra complete</b><span class="odm">' + meta.join(" \u00b7 ") + "</span></div>" +
        (p.summary ? '<div class="ods">' + esc(plainPreview(p.summary, 600)) + "</div>" : "") +
        (p.runId ? '<div class="oda"><button class="btn xs primary" type="button" data-orch-apply="' + esc(p.runId) + '">Apply to your branch</button></div>' : "") +
        "</div>";
    }
    if (ph === "failed") return row(" err", "\u2717 Orchestra failed \u2014 " + esc(p.error || "stopped") +
      (p.runId ? ' <button class="btn xs outline" type="button" data-orch-apply="' + esc(p.runId) + '">Apply what finished</button>' : ""));
    if (ph === "aborted") return row(" warn", "⊘ Orchestra aborted" + (p.reason ? " — " + esc(p.reason) : "") +
      (p.runId && /restart|shutdown/i.test(String(p.reason || "")) ? ' <button class="btn xs primary" type="button" data-orch-resume="' + esc(p.runId) + '">Resume</button>' : ""));
    if (ph === "resumed") return row(" start", ICONS.play + "Orchestra resumed" + (p.tasks ? " — " + Number(p.tasks) + " interrupted task" + (Number(p.tasks) === 1 ? "" : "s") + " picking up where " + (Number(p.tasks) === 1 ? "it" : "they") + " left off" : " — the orchestrator reviews where things stand"));
    if (ph === "applied") return row(" ok", "\u2713 " + (p.agent ? esc(labelOf(p.agent)) + "\u2019s take merged into " : "Orchestra merged into ") + esc(p.into || "your branch"));
    if (ph === "cleaned") return row("", "Orchestra worktrees cleaned up");
    // Plan mode: the orchestrator's plan, on the run's branch, as files.
    if (ph === "plan_written") {
      var specs = Math.max(0, Number(p.files || 0) - 1);
      return row(" ok", "\u270e " + (p.final ? "Plan updated with the results" : "Plan written") + " \u2014 " + esc(p.dir || "plans") + "/PLAN.md" +
        (specs ? " + " + specs + " task spec" + (specs === 1 ? "" : "s") : ""));
    }
    if (ph === "plan_failed") return row(" err", "\u2717 Couldn\u2019t write the plan \u2014 " + esc(p.error || "unknown error"));
    // Git delivery: what the project's policy did with the finished run.
    if (ph === "delivered") {
      if (p.mode === "pr") {
        var num = String(p.prUrl || "").match(/\/pull\/(\d+)/);
        return row(" ok", /^https?:\/\//.test(String(p.prUrl || ""))
          ? "\u2713 Opened " + '<a href="' + esc(p.prUrl) + '" target="_blank" rel="noopener noreferrer">' + (num ? "PR #" + esc(num[1]) : "a PR") + " \u2197</a>" + (p.pushed ? " from " + esc(p.pushed) : "")
          : "\u2713 Pushed " + esc(p.pushed || "the run\u2019s branch"));
      }
      return row(" ok", "\u2713 Merged into " + esc(p.into || "your branch") + (p.mode === "push" ? " and pushed" : ""));
    }
    // Loom Teams, Phase 2: what the team made a task wait for, and what it changed.
    if (ph === "task_held") {
      var hd = p.hold || {}, tid = esc(p.taskId || "a task");
      if (hd.kind === "wait") return row(" live", "\u23f8 " + tid + " waits for " + orchGoalName(hd.runId) + "\u2019s PR to merge before it starts");
      if (hd.kind === "zone") return row(" warn", "\u23f8 " + tid + " is queued behind " + esc(hd.holder || "a teammate") + "\u2019s hard zone <code>" + esc(hd.zone || "") + "</code>");
      if (hd.kind === "capacity") return row("", "\u23f8 " + tid + " is queued \u2014 " + esc(String(hd.reason || "the team is at its agent limit").slice(0, 200)));
      return row(" warn", "\u23f8 " + tid + " needs the orchestrator \u2014 " + esc(String(hd.reason || "a teammate overlaps it").slice(0, 240)));
    }
    // Phase 4: the PR's own state lives on the run card (every poll emits
    // one); an alert is the sentence worth keeping in the thread.
    if (ph === "landing") return "";
    if (ph === "alert") return row(" warn", "\u26a0 " + esc(String(p.text || "").slice(0, 240)));
    // Phase 5: the goal moving to a runner and back (D75, D76)
    if (ph === "moving") return row(" live", "\u21e2 Moving to " + esc(p.to || "a runner") + " \u2014 running turns finish first (up to 2 min)");
    if (ph === "moved") return row("", "\u21e2 Moved to " + esc(p.to || "a runner") + " \u2014 it carries on there; this copy is read-only");
    if (ph === "imported") return row(" ok", "\u21e0 Picked up from " + esc(p.from || "another machine") + (p.tasks ? " \u00b7 " + Number(p.tasks) + " task" + (p.tasks === 1 ? "" : "s") : ""));
    if (ph === "synced") return row("","\u21bb Brought the goal up to date with " + esc(p.with || "main") + " before a waiting task started");
    if (ph === "delivery_policy") return row(" warn", "\u26a0 " + esc(p.branch || "the base branch") + " is protected by team policy \u2014 delivering as a PR instead of " +
      (p.from === "push" ? "merging and pushing" : "merging"));
    if (ph === "delivery_failed") return row(" err", "\u2717 Delivery (" + esc(p.mode || "git") + ") failed \u2014 " + esc(String(p.error || "").slice(0, 200)) +
      (p.runId ? ' <button class="btn xs outline" type="button" data-orch-deliver="' + esc(p.runId) + '">Retry delivery</button>' : ""));
    return row("", ICONS.orchestra + "Orchestra \u00b7 " + esc(String(ph || "update").replace(/_/g, " ")));
  }


  /**
   * How much of a turn the thread shows.
   *
   *   normal   — what an agent said and did: prose, edits, one line per tool
   *   thinking — plus the reasoning it streamed, which Loom already receives
   *   verbose  — plus the raw material: the full payload behind each tool
   *              call, and nothing folded
   *
   * Per project, because "show me everything" is a thing you want while
   * reading one project's run and not while reading another's.
   */
  var TVIEWS = ["normal", "thinking", "verbose"];

  function tview(){
    try {
      var v = localStorage.getItem("loomTView:" + state.pid);
      return TVIEWS.indexOf(v) >= 0 ? v : "normal";
    } catch (e) { return "normal"; }
  }

  function setTView(v){
    if (TVIEWS.indexOf(v) < 0) return;
    try { localStorage.setItem("loomTView:" + state.pid, v); } catch (e) {}
    if (state.redrawFeed) state.redrawFeed();
    toast("transcript: " + v);
  }


  /**
   * The options an agent's question offers, when it plainly offers some.
   *
   * "Want me to dig into the DBC integration, or get the tree committable?"
   * is two choices and should be two buttons. This only fires when the split
   * is unambiguous — a question mark, an "or" joining clauses of a sensible
   * length — because a wrong guess puts words in your mouth and sends them to
   * an agent. When unsure it returns nothing and you get the text box, which
   * is never wrong.
   */
  function questionChoices(q){
    var text = String(q || "").trim();
    // The last SENTENCE, not the last question — splitting only on "?" left
    // "I found three failing tests." glued to the front of the first option.
    var ask = text.split(/(?<=[.?!])\s+/).filter(Boolean).pop() || text;
    if (ask.indexOf("?") < 0) return [];
    // "Pick one — A or B?" / "Which is it: A or B?": the lead-in before a
    // dash or colon is the question, not part of the first answer.
    ask = ask.replace(/^[^?]{0,60}?(?:\s[\u2014\u2013-]\s|:\s)(?=[^?]*\bor\b)/i, "");
    var parts = ask.replace(/\?+\s*$/, "").split(/,\s+or\s+|\s+or\s+/i);
    if (parts.length < 2 || parts.length > 3) return [];
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var c = parts[i]
        .replace(/^(?:so\s+)?(?:do you want me to|would you like me to|want me to|should i|shall i|do you want|i can)\s+/i, "")
        .replace(/^[\s,;:\-\u2014]+|[\s,;:.]+$/g, "")
        .trim();
      // "npm" is a real answer; two characters is where it stops being one.
      if (c.length < 2 || c.length > 70) return [];
      // The agent's own casing. Capitalising turned "npm" into "Npm".
      out.push(c);
    }
    return out;
  }


  /** Raw payload, for verbose — the thing the summary was made from. */
  function rawBlock(payload){
    var text = "";
    try { text = JSON.stringify(payload, null, 2); } catch (e) { text = String(payload); }
    if (!text || text === "{}") return "";
    return '<details class="rawbox"><summary>raw</summary><div class="mdcodewrap">' +
      '<button class="mdcopy" type="button" title="copy">' + ICONS.copy + '</button>' +
      '<pre class="mdcode"><code>' + esc(text) + "</code></pre></div></details>";
  }
/**
 * A sent message's leading "[image] path" / "[file] path" lines (composer.js
 * writes them so the agent reads the file first) as thumbnails and chips;
 * the rest is the message. Images load through the API with your token
 * (an <img src> can't send one), once each, when they appear.
 */
function splitAttachments(text){
  var lines = text.split("\n"), html = "", n = 0;
  while (n < lines.length) {
    var m = lines[n].match(/^\[(image|file)\] (\.loom\/attachments\/[\w.-]+)$/);
    if (!m) break;
    var name = m[2].split("/").pop();
    html += m[1] === "image"
      ? '<button type="button" class="uatt" title="' + esc(m[2]) + '" aria-label="attached image ' + esc(name) + '"><img data-att="' + esc(m[2]) + '" alt=""></button>'
      : '<span class="uattf">' + ICONS.file + "<span>" + esc(name) + "</span></span>";
    n++;
  }
  if (!html) return { html: "", text: text };
  while (n < lines.length && !lines[n].trim()) n++;
  return { html: html, text: lines.slice(n).join("\n") };
}

/**
 * Proof: is "done" true? One card per check — the verdict, each claim the
 * agent made and what decided it, and the clean re-run's output folded away.
 */
var PROOF = {
  verified: { icon: "check", label: "Verified" },
  contradicted: { icon: "alert", label: "Didn\u2019t hold" },
  unverified: { icon: "help", label: "Unverified" },
};
function proofCard(e){
  var p = e.payload || {};
  var v = PROOF[p.verdict] || PROOF.unverified;
  var r = p.rerun || null;
  var meta = r ? esc(String(r.command || "")) + " \u00b7 " + durfmt(Number(r.ms) || 0) + (r.clean === false ? " \u00b7 in place" : " \u00b7 clean checkout") : "";
  var claims = (p.claims || []).map(function(c){
    return '<li class="pf-' + esc(c.status || "unchecked") + '"><span class="pfq">\u201c' + esc(String(c.text || "").replace(/\*\*|__|`/g, "").slice(0, 140)) + '\u201d</span><span class="pfw">' + esc(String(c.why || "")) + "</span></li>";
  }).join("");
  var counts = r && r.counts ? '<span class="pfn">' + Number(r.counts.passed || 0) + " passed" + (r.counts.failed ? " \u00b7 " + Number(r.counts.failed) + " failed" : "") + "</span>" : "";
  return '<div class="proofcard v-' + esc(p.verdict || "unverified") + '" data-agent="' + esc(p.about || "") + '">' +
    '<div class="pfh"><span class="pfi">' + ICONS[v.icon] + "</span><b>" + v.label + "</b>" +
      '<span class="pfhl">' + esc(String(p.headline || "")) + "</span>" + counts + (p.auto ? '<span class="pfauto" title="checked automatically: the reply claimed it">auto</span>' : "") + "</div>" +
    (claims ? '<ul class="pfc">' + claims + "</ul>" : "") +
    (r ? '<details class="pfr"><summary>' + meta + (r.timedOut ? " \u00b7 timed out" : "") + "</summary><pre>" + esc(String(r.tail || "")) + "</pre></details>" : "") +
    "</div>";
}

/**
 * Recent images by "pid|path" → a promise of their blob URL. An LRU: past 64
 * the oldest is dropped and its blob URL revoked (an image already drawn
 * stays drawn; shown again, it is fetched again) — keeping every screenshot
 * of the session alive was megabytes each.
 */
var attCache = new Map();
var ATT_CACHE_MAX = 64;
function attRemember(key, promise){
  attCache.set(key, promise);
  while (attCache.size > ATT_CACHE_MAX) {
    var oldest = attCache.keys().next().value;
    var gone = attCache.get(oldest);
    attCache.delete(oldest);
    gone.then(function(url){ if (url) { try { URL.revokeObjectURL(url); } catch (e) {} } });
  }
}
/**
 * Images the thread can't load by URL, because the API wants your token:
 * attachments (data-att) and files in the project (data-projimg — a screenshot
 * an agent saved, an image in its markdown). Fetched once each, when they appear.
 */
function loadAttachment(img){
  img.setAttribute("data-loading", "1");
  var att = img.getAttribute("data-att"), proj = img.getAttribute("data-projimg");
  var rel = att || proj;
  var key = state.pid + "|" + rel;
  var done = function(url){
    if (url) { img.src = url; return; }
    // an image that isn't there says so, rather than leaving a hole
    if (proj) { var miss = document.createElement("span"); miss.className = "mdimgmiss"; miss.textContent = "\ud83d\uddbc " + rel + " (not found)"; img.replaceWith(miss); }
    else if (img.parentNode) img.parentNode.classList.add("gone");
  };
  var hit = attCache.get(key);
  if (hit) { attCache.delete(key); attCache.set(key, hit); hit.then(done); return; }
  var loading = fetch("/api/projects/" + state.pid + (att ? "/attachment" : "/image") + "?path=" + encodeURIComponent(rel), {
    headers: { Authorization: "Bearer " + state.token },
  }).then(function(r){ return r.ok ? r.blob() : null; }).then(function(b){ return b ? URL.createObjectURL(b) : null; }).catch(function(){ return null; });
  attRemember(key, loading);
  loading.then(done);
}
if (typeof document !== "undefined" && document.addEventListener && typeof MutationObserver !== "undefined") {
  var attScan = function(){
    Array.prototype.forEach.call(document.querySelectorAll("img[data-att]:not([data-loading]),img[data-projimg]:not([data-loading])"), loadAttachment);
  };
  var attQueued = false;
  new MutationObserver(function(){
    // a closing window empties its body; there's nothing left to load into
    if (attQueued || !document.defaultView || !document.body) return;
    attQueued = true;
    requestAnimationFrame(function(){ attQueued = false; if (document.defaultView) attScan(); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  // a tap makes a thumbnail big, and back
  document.addEventListener("click", function(ev){
    var b = ev.target && ev.target.closest && ev.target.closest(".uatt");
    if (b) b.classList.toggle("big");
  });
}

/**
 * What a tool did, for the row's expanded view: its arguments, the command
 * and exit code, its output (the tail of it), its error, and for a web search
 * the links it found. Empty when there's nothing beyond the summary.
 */
function toolDetail(p, tk){
  var parts = [];
  if (p.command && tk === "run") parts.push('<div class="tdk">command</div><pre class="tdpre">' + esc(p.command) + "</pre>");
  if (p.input && typeof p.input === "object") {
    var keys = Object.keys(p.input).filter(function(k){ return p.input[k] !== undefined && p.input[k] !== null && p.input[k] !== ""; });
    if (keys.length) parts.push('<div class="tdk">input</div><div class="tdargs">' + keys.slice(0, 14).map(function(k){
      var v = p.input[k], txt = typeof v === "string" ? v : JSON.stringify(v);
      return '<div class="tdarg"><span class="tdn">' + esc(k) + '</span><span class="tdv">' + esc(String(txt).slice(0, 400)) + "</span></div>";
    }).join("") + "</div>");
  }
  if (typeof p.exitCode === "number") parts.push('<div class="tdk">exit code <b class="' + (p.exitCode === 0 ? "ok" : "bad") + '">' + p.exitCode + "</b></div>");
  var out = p.preview || p.output;
  if (out) {
    var links = tk === "web" ? (String(out).match(/https?:\/\/[^\s)\]"'<>]+/g) || []).filter(function(u, i, all){ return all.indexOf(u) === i; }).slice(0, 8) : [];
    if (links.length) parts.push('<div class="tdk">sources</div><div class="tdlinks">' + links.map(function(u){
      return '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(u.replace(/^https?:\/\//, "").slice(0, 70)) + "</a>";
    }).join("") + "</div>");
    parts.push('<div class="tdk">output</div><pre class="tdpre">' + esc(String(out)) + "</pre>");
  }
  if (p.error) parts.push('<div class="tdk bad">error</div><pre class="tdpre bad">' + esc(String(p.error)) + "</pre>");
  return parts.join("");
}

/** Files worth seeing as themselves rather than as a diff: pages, pictures, documents. */
var ARTIFACT_EXT = /\.(html?|svg|png|jpe?g|gif|webp|avif|pdf|md|markdown)$/i;
function artifactChips(paths){
  var arts = paths.filter(function(x){ return ARTIFACT_EXT.test(String(x || "")); }).slice(0, 6);
  if (!arts.length) return "";
  return '<div class="artchips">' + arts.map(function(x){
    var ext = String(x).split(".").pop().toLowerCase();
    var icon = /png|jpe?g|gif|webp|avif|svg/.test(ext) ? ICONS.image || ICONS.file : /html?/.test(ext) ? ICONS.globe : ICONS.file;
    return '<button type="button" class="artchip" data-artifact="' + esc(x) + '" title="preview ' + esc(x) + '">' + icon + "<span>" + esc(String(x).split("/").pop()) + "</span></button>";
  }).join("") + "</div>";
}

/** Fold a question card: what was answered, or that it's closed. */
function settleQuestionCard(card, answers){
  if (!card || card.classList.contains("done")) return false;
  var vals = answers ? Object.keys(answers).map(function(k){ var v = answers[k]; return Array.isArray(v) ? v.join(", ") : String(v == null ? "" : v); }).filter(Boolean) : [];
  var done = card.querySelector(".nidone");
  if (card.hasAttribute("data-nisecret") && vals.length) vals = ["answered (hidden)"];
  if (done) done.textContent = vals.length ? "\u21b3 " + vals.join(" \u00b7 ") : answers ? "\u21b3 dismissed" : "\u21b3 closed \u2014 answered elsewhere, or the turn ended";
  card.classList.add("done");
  Array.prototype.forEach.call(card.querySelectorAll("button,input"), function(el){ el.disabled = true; });
  return true;
}

export { ARTIFACT_EXT,artifactChips,settleCouncil,settleFinding,settleQuestionCard,splitAttachments,actSummary,avatarFor,durfmt,emptyArt,LAND_ST,landPill,lineFor,ORCH_RUN_ST,ORCH_TASK_ST,orchLine,plainPreview,planCardHtml,questionChoices,rawBlock,relClock,setTView,tview,TVIEWS,unesc,untilText,whoHtml };