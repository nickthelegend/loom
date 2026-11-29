import { undoableDelete, deletionPending } from './delete.js';
/**
 * Triggers, in the app: schedules and webhooks that start an agent's turn on their own
 * (core/triggers.ts). Each one, when it runs next, how its last runs went, and Fire / Pause /
 * Remove; a form to add one. A webhook's secret is shown once, when it's made.
 * Approach credit: Nuphos (Apache-2.0, © Zeabur Inc.).
 */

import { mountAutomation } from "./auto-r4.js";
import { copyText } from "./clipboard.js";
import { api } from "./connection.js";
import { esc } from "./format.js";
import { ICONS, LOADER } from "./icons.js";
import { toast, askConfirm } from "./notifications.js";

export function openTriggers(pid, projectName) {
  if (!pid || document.querySelector(".scrim")) return;
  var scrim = document.createElement("div"); scrim.className = "scrim";
  scrim.innerHTML = '<div class="modal triggersmodal" role="dialog" aria-modal="true" aria-label="Triggers"><div class="modalhead">Triggers' + (projectName ? " · " + esc(projectName) : "") +
    '<button class="iconbtn" id="trx" aria-label="close">' + ICONS.x + '</button></div><div class="modalbody" id="trbody">' + LOADER + "</div></div>";
  var previousFocus = document.activeElement;
  document.body.appendChild(scrim); scrim.querySelector("#trx").focus();
  function close(){ scrim.remove(); previousFocus?.focus(); document.removeEventListener("keydown", onKey); }
  function onKey(e){ if (e.key === "Escape") { e.preventDefault(); close(); } }
  document.addEventListener("keydown", onKey);
  scrim.addEventListener("click", function(ev){ if (ev.target === scrim) close(); });
  document.getElementById("trx").onclick = close;
  var body = document.getElementById("trbody");
  var base = "/api/projects/" + encodeURIComponent(pid) + "/triggers";
  body.innerHTML = '<div data-trigger-list></div><div data-trigger-editor></div>';
  var listHost = body.querySelector('[data-trigger-list]');
  mountAutomation(body.querySelector('[data-trigger-editor]'), pid, load);

  function when(t) {
    if (t.kind === "webhook") return "webhook";
    if (t.kind === "file") return "changes in " + t.onChange;
    if (t.kind === "event") return t.on.replace(/_/g, ' ');
    if (t.kind === "branch") return "commits on " + t.onCommit;
    if (t.kind === "url") return "watch " + t.watchUrl;
    return t.when || (t.cron ? (t.nextAt ? 'Scheduled for ' + new Date(t.nextAt).toLocaleString() : 'Schedule: ' + t.cron + ' (local time)') : "every " + (t.everyMin % 1440 === 0 ? t.everyMin / 1440 + "d" : t.everyMin % 60 === 0 ? t.everyMin / 60 + "h" : t.everyMin + "m"));
  }

  function load() {
    api(base).then(draw).catch(function(e){ listHost.innerHTML = '<div class="phmsg">' + esc(e.message) + "</div>"; });
  }

  function draw(j) {
    var list = (j.triggers || []).filter(t => !deletionPending('trigger:' + pid + ':' + t.id)), runs = j.runs || [];
    var h = list.length ? "" : '<div class="trempty">No triggers yet. A schedule or a webhook starts the next turn on its own, each in its own thread.</div>';
    list.forEach(function(t){
      var mine = runs.filter(function(r){ return r.trigger === t.id; }).slice(0, 3);
      h += '<div class="trrow' + (t.enabled ? "" : " off") + '" data-t="' + esc(t.id) + '">' +
        '<div class="trhead"><b>' + esc(t.name) + '</b><span class="trwhen">' + esc(when(t)) + (t.agent ? " → " + esc(t.agent) : "") + "</span>" +
        (t.nextAt ? '<span class="trnext">next ' + esc(new Date(t.nextAt).toLocaleString()) + "</span>" : "") + "</div>" +
        '<div class="trprompt">' + esc(String(t.prompt).split("\n")[0].slice(0, 160)) + "</div>" +
        (mine.length ? '<div class="trruns">' + mine.map(function(r){ return '<span class="' + (r.ok ? "ok" : "skip") + '">' + (r.ok ? "✓" : "·") + " " + esc(new Date(r.at).toLocaleTimeString()) + " " + esc(r.note) + "</span>"; }).join("") + "</div>" : "") +
        '<div class="pillrow"><button class="btn ghost sm" data-fire>Run now</button><button class="btn ghost sm" data-toggle>' + (t.enabled ? "Pause" : "Resume") + '</button><button class="btn ghost sm" data-edit-trigger>Edit</button><button class="btn ghost sm" data-rm>Remove</button></div></div>';
    });
    h += '<button class="btn ghost sm" id="trcalendar">Export schedules (.ics)</button><button class="btn ghost sm" id="trsubscribe">Copy calendar feed URL</button><button class="btn ghost sm" id="trrevoke">Revoke feed URL</button><p class="hintx">Next 100 occurrences per schedule, up to one year. Calendar downloads require your Loom session.</p>';
    listHost.innerHTML = h;
    document.getElementById("trsubscribe").onclick = function(){ api(base + "/calendar-link", { method: "POST", body: "{}" }).then(function(r){ return copyText(location.origin + r.path); }).then(function(){ toast("Private calendar URL copied — anyone holding it can read schedule names"); }).catch(function(e){ toast(e.message); }); };
    document.getElementById("trrevoke").onclick = function(){ api(base + "/calendar-link", { method: "DELETE" }).then(function(){ toast("Calendar URL revoked"); }).catch(function(e){ toast(e.message); }); };
    document.getElementById("trcalendar").onclick = function(){
      api(base + "/calendar?format=json").then(function(r){
        var url = URL.createObjectURL(new Blob([r.calendar], { type: "text/calendar" })), a = document.createElement("a");
        a.href = url; a.download = "loom-schedules.ics"; a.click(); setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
      }).catch(function(e){ toast(e.message); });
    };
    Array.prototype.forEach.call(body.querySelectorAll("[data-t]"), function(row){
      var id = row.getAttribute("data-t"), t = list.find(function(x){ return x.id === id; });
      row.querySelector("[data-fire]").onclick = function(){
        api(base + "/" + id + "/fire", { method: "POST", body: "{}" }).then(function(r){ toast(r.run.ok ? "queued — it runs in its own thread" : r.run.note); load(); }).catch(function(e){ toast(e.message); });
      };
      row.querySelector("[data-toggle]").onclick = function(){
        api(base + "/" + id, { method: "PATCH", body: JSON.stringify({ enabled: !t.enabled }) }).then(load).catch(function(e){ toast(e.message); });
      };
      row.querySelector('[data-edit-trigger]').onclick = function(){ body.querySelector('[data-trigger-editor]').editTrigger?.(id); };
      row.querySelector("[data-rm]").onclick = function(){
        row.hidden = true;
        undoableDelete('trigger:' + pid + ':' + id, 'Trigger removed', () => api(base + '/' + encodeURIComponent(id), { method: 'DELETE', keepalive: true }), load);
      };
    });
  }
  load();
}
