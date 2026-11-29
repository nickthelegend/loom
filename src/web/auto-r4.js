import { undoableDelete, deletionPending, deleteGone } from './delete.js';
import { copyText } from './clipboard.js';
import { api } from "./connection.js";
import { esc } from "./format.js";
import { toast, askConfirm } from "./notifications.js";

const kinds = { schedule: "Plain-language schedule", file: "File changes", event: "Project event", branch: "Branch commits", url: "URL changes", webhook: "Incoming webhook" };
const events = ["turn_failed", "pr_merged", "ci_failed", "run_completed", "approval_expired"];
const field = (id, label, value) => '<div class="field"><label for="a4-' + esc(id) + '">' + esc(label) + '</label><input id="a4-' + esc(id) + '" value="' + esc(value || "") + '"></div>';

export function mountAutomation(body, pid, reload) {
  const root = document.createElement("section"); root.className = "tradd"; root.setAttribute("aria-label", "Automation");
  body.prepend(root);
  const base = "/api/projects/" + encodeURIComponent(pid) + "/automation";
  let data, editing = null, preview = "", templates = [];
  const request = (route, method, value) => api(route, { method, ...(method === 'DELETE' ? { keepalive: true } : {}), ...(value ? { body: JSON.stringify(value) } : {}) });
  function load() { return Promise.all([api(base), api("/api/projects/" + encodeURIComponent(pid) + "/triggers/templates").catch(() => ({ templates: [] }))]).then(function([value, available]){ data = value; templates = available.templates || []; draw(); }).catch(function(e){ root.textContent = e.message; }); }
  function draw() {
    if (!root.isConnected) return;
    const control = data.control || {}, activePause = control.paused && (!control.resumeAt || control.resumeAt > Date.now());
    const oldForm = root.querySelector("#a4-form"), focused = document.activeElement;
    root.innerHTML = '<div class="trrow"><b>Automation</b><p id="a4-status" aria-live="polite">' + esc(data.hold || "Active") + " · " + esc(data.held) + ' held</p>' +
      (data.owner ? '<div class="cloudin">' + field("quiet", "Quiet hours (local time)", control.quiet && control.quiet.range || "22:00-07:00") + field("days", "Days quiet hours start", control.quiet ? control.quiet.days.map(d => ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][d]).join(",") : "mon-fri") +
      '<div class="pillrow"><button type="button" class="btn ghost sm" id="a4-quiet-save">Set quiet hours</button><button type="button" class="btn ghost sm" id="a4-quiet-off">Quiet hours off</button></div>' + field("duration", "Pause for (blank means until resumed)", "2h") +
      '<button type="button" class="btn ghost sm" id="a4-pause">' + (activePause ? "Resume all automation" : "Pause all automation") + '</button></div>' : '<p class="hintx">The owner controls quiet hours and the global pause.</p>') + '</div>' +
      '<details id="a4-form"><summary>New trigger</summary><form class="cloudin"><div class="field"><label for="a4-edit">Trigger</label><select id="a4-edit"><option value="">New trigger</option>' + data.triggers.filter(t => t.kind !== "intake").map(t => '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>').join("") + '</select></div>' +
      field("name", "Name") + field("agent", "Agent (optional)") + '<div class="field"><label for="a4-kind">Start when</label><select id="a4-kind">' + Object.keys(kinds).filter(k => data.owner || k !== "file").map(k => '<option value="' + esc(k) + '">' + esc(kinds[k]) + '</option>').join("") + '</select></div>' +
      field("when", "When", "every weekday at 9am") + '<div class="field"><label for="a4-event">Event</label><select id="a4-event">' + events.map(event => '<option value="' + event + '">' + esc(event.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())) + '</option>').join('') + '</select></div>' + '<p class="hintx" id="a4-help"></p>' + field("every", "URL polling interval", "15m") + field("select", "JSON path (optional)") +
      '<button type="button" class="btn ghost sm" id="a4-preview">Preview next five runs</button><pre id="a4-next" class="trprompt" aria-live="polite"></pre>' +
      '<details id="a4-incoming"><summary>Webhook template and preview</summary><label>Template<select id="a4-template"><option value="">Custom</option>' + templates.map(t => '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>').join('') + '</select></label><label><input id="a4-github" type="checkbox"> Accept /loom comments from trusted GitHub collaborators</label>' + field('sample-event', 'Sample event') + '<div id="a4-payload"></div><button class="btn sm" type="button" id="a4-payload-add">Add sample field</button><button class="btn sm" type="button" id="a4-webhook-preview">Preview prompt</button><p id="a4-webhook-result" role="status"></p></details><div class="field"><label for="a4-prompt">Prompt</label><textarea id="a4-prompt" rows="3"></textarea></div>' +
      '<div class="field"><label for="a4-condition">Only run when</label><select id="a4-condition">' + [['','Always'],['clean','Working tree is clean'],['dirty','Working tree has changes'],['file','A file matches'],['hours','Within these hours'],...(data.owner ? [['cmd','A command succeeds']] : [])].map(([key, label]) => '<option value="' + key + '">' + label + '</option>').join('') + '</select></div>' + field('condition-value', 'File pattern, hours or command') +
      '<div class="field"><label for="a4-action">Start</label><select id="a4-action"><option value="prompt">Prompt</option><option value="recipe">Orchestra recipe</option><option value="orchestrate">Orchestra goal</option><option value="route">Saved route</option></select></div>' +
      field("target", "Recipe or route name") + field("failures", "Pause after consecutive failures", "3") +
      '<div class="pillrow"><button type="button" class="btn primary sm" id="a4-save">Save trigger</button><button type="button" class="btn ghost sm" id="a4-delete" hidden>Remove trigger</button></div><div id="a4-result" class="trprompt" aria-live="polite"></div></form></details>' +
      '<details><summary>Outgoing webhooks and deliveries</summary><p class="hintx">Signed using the project webhook secret. Failed deliveries retry up to five times.</p><div class="cloudin">' + field("url", "Destination URL") + '<label>Events<select id="a4-events" multiple>' + [...events, 'turn_finished', 'needs_you', 'pr_opened'].map(event => '<option value="' + event + '"' + (['turn_finished','needs_you','pr_opened'].includes(event) ? ' selected' : '') + '>' + esc(event.replace(/_/g, ' ')) + '</option>').join('') + '</select></label>' + '<button type="button" class="btn primary sm" id="a4-hook-add">Add outgoing webhook</button></div>' +
      data.webhooks.map(w => '<div class="trrow">' + esc(w.url) + '<span class="hintx">' + esc(w.events.join(", ")) + '</span><button type="button" class="btn ghost sm" data-hook-remove="' + esc(w.id) + '">Remove webhook</button></div>').join("") +
      data.deliveries.slice(-30).reverse().map(d => '<div class="trrow">' + esc(d.event) + " · " + esc(d.status) + " · attempts " + esc(d.attempts) + '<span class="hintx">' + esc(d.error || "") + '</span><button type="button" class="btn ghost sm" data-resend="' + esc(d.id) + '">Send again</button></div>').join("") + '</details>';
    const el = id => root.querySelector("#a4-" + id), val = id => el(id).value.trim();
    const act = promise => promise.then(function(){ load(); reload(); }).catch(e => toast(e.message));
    if (data.owner) {
      el("quiet-save").onclick = () => act(request("/api/automation", "PUT", { quiet: val("quiet"), days: val("days") }));
      el("quiet-off").onclick = () => act(request("/api/automation", "PUT", { quiet: "off" }));
      el("pause").onclick = () => {
        const c = data.control || {}, paused = c.paused && (!c.resumeAt || c.resumeAt > Date.now());
        act(request("/api/automation", "PUT", { paused: !paused, ...(val("duration") ? { for: val("duration") } : {}) }));
      };
    }
    function kindChanged(reset) {
      const kind = val("kind"); preview = ""; el("next").textContent = "";
      el("preview").hidden = kind !== "schedule";
      el("every").parentElement.hidden = el("select").parentElement.hidden = kind !== "url";
      el("when").parentElement.hidden = kind === "webhook" || kind === "event";
      el("event").parentElement.hidden = kind !== "event";
      el("incoming").hidden = kind !== "webhook";
      el("help").textContent = { schedule: "Local time. Preview the next five runs before saving.", file: "Project-relative glob, e.g. docs/**. Use {{files}} in the prompt.", event: "Start a turn when this project event happens.", branch: "Branch name, including remote-tracking refs. Use {{commits}} and {{range}}.", url: "Public HTTP(S) only. Use {{old}} and {{new}}.", webhook: "The URL and secret appear once after saving." }[kind];
      if (reset) el("when").value = { schedule: "every weekday at 9am", file: "docs/**", event: "turn_failed", branch: "main", url: "https://example.com", webhook: "" }[kind];
    }
    function sampleField(path = '', value = '') {
      const row = document.createElement('div'); row.className = 'cloudin';
      row.innerHTML = '<label>Field path<input data-sample-key value="' + esc(path) + '" placeholder="issue.title"></label><label>Sample value<input data-sample-value value="' + esc(value) + '"></label>';
      row.dataset.type = typeof value; el('payload').appendChild(row);
    }
    el('payload-add').onclick = () => sampleField();
    el('template').onchange = () => {
      const template = templates.find(t => t.id === val('template')); if (!template) return;
      el('prompt').value = template.prompt; el('sample-event').value = template.event; el('payload').replaceChildren();
      function fields(value, path){ Object.entries(value).forEach(([key, value]) => { const full = path ? path + '.' + key : key; if (value && typeof value === 'object') fields(value, full); else sampleField(full, value); }); }
      fields(template.payload, '');
    };
    el('github').onchange = () => { if (el('github').checked) el('prompt').value = '{{body.comment.body}}'; };
    el('webhook-preview').onclick = async () => {
      const payload = Object.create(null);
      try {
        el('payload').querySelectorAll('.cloudin').forEach(row => {
          const keys = row.querySelector('[data-sample-key]').value.trim().split('.');
          if (keys.some(k => !k || ['__proto__', 'constructor', 'prototype'].includes(k))) throw new Error('Use a field path such as issue.title.');
          let target = payload; const last = keys.pop(); keys.forEach(key => { target = target[key] ||= Object.create(null); });
          const value = row.querySelector('[data-sample-value]').value;
          target[last] = row.dataset.type === 'number' && Number.isFinite(Number(value)) ? Number(value) : row.dataset.type === 'boolean' ? value === 'true' : value;
        });
        const result = await request('/api/projects/' + encodeURIComponent(pid) + '/triggers/preview', 'POST', { payload, event: val('sample-event'), prompt: val('prompt') });
        el('webhook-result').textContent = result.prompt;
      } catch(error) { el('webhook-result').textContent = error.message; }
    };
    function conditionChanged(){ const kind = val('condition'); el('condition-value').parentElement.hidden = !['file', 'hours', 'cmd'].includes(kind); el('condition-value').previousElementSibling.textContent = { file: 'File pattern', hours: 'Hours (for example 9-18)', cmd: 'Command' }[kind] || 'Condition value'; }
    el('condition').onchange = conditionChanged; conditionChanged();
    el("kind").onchange = () => kindChanged(true);
    el("when").oninput = () => { preview = ""; el("next").textContent = "Preview again after changing the schedule."; };
    el("preview").onclick = () => {
      const when = val("when");
      request(base + "/preview", "POST", { when }).then(p => { if (val("when") !== when) return; preview = when; el("next").textContent = "Next runs (local time):\n" + p.next.map(at => new Date(at).toLocaleString()).join("\n"); }).catch(e => { el("next").textContent = e.message; });
    };
    el("edit").onchange = () => {
      editing = data.triggers.find(t => t.id === val("edit")) || null;
      el("kind").disabled = Boolean(editing); el("delete").hidden = !editing;
      if (!editing) { el("kind").value = "schedule"; kindChanged(true); return; }
      el("kind").value = editing.kind; kindChanged(false);
      el("when").value = editing.when || editing.onChange || editing.on || editing.onCommit || editing.watchUrl || "";
      if (editing.kind === "schedule" && !editing.when) el("help").textContent = "Existing schedule: " + (editing.cron || "every " + editing.everyMin + " minutes") + ". Leave When blank to keep it.";
      ["name", "prompt", "select", "agent"].forEach(k => { el(k).value = editing[k] || ""; });
      const parts = (editing.condition || '').split(':'); el('condition').value = parts.shift(); el('condition-value').value = parts.join(':');
      el('event').value = editing.on || events[0]; el('github').checked = Boolean(editing.githubCommand); conditionChanged();
      el("action").value = editing.recipe ? "recipe" : editing.route ? "route" : editing.orchestrate ? "orchestrate" : "prompt";
      el("target").value = editing.recipe || editing.route || ""; el("failures").value = editing.failureLimit || 3;
      el("every").value = (editing.everyMin || 15) + "m";
    };
    el("save").onclick = () => {
      const kind = val("kind");
      if (['file', 'hours', 'cmd'].includes(val('condition')) && !val('condition-value')) {
        el('result').textContent = { file: 'Enter a file pattern, for example docs/**.', hours: 'Enter hours, for example 9-18.', cmd: 'Enter a command.' }[val('condition')]; el('condition-value').focus(); return;
      }
      const keepSchedule = editing && kind === "schedule" && !editing.when && !val("when");
      if (kind === "schedule" && !keepSchedule && preview !== val("when")) { el("next").textContent = "Preview the next five runs before saving."; return; }
      const input = { kind, name: val("name") || kind, prompt: val("prompt"), agent: val("agent"), ...(kind === "webhook" ? { githubCommand: el("github").checked } : {}), condition: val("condition") + (val("condition-value") && ["file", "hours", "cmd"].includes(val("condition")) ? ":" + val("condition-value") : ""), failureLimit: Number(val("failures")), recipe: "", route: "", orchestrate: false };
      const key = { schedule: "when", file: "onChange", event: "on", branch: "onCommit", url: "watchUrl" }[kind];
      if (key && !keepSchedule) input[key] = kind === "event" ? val("event") : val("when");
      if (kind === "url") { input.every = val("every"); input.select = val("select"); }
      const action = val("action"); if (action === "orchestrate") input.orchestrate = true; else if (action !== "prompt") input[action] = val("target");
      el("save").disabled = true;
      request(base + "/triggers" + (editing ? "/" + encodeURIComponent(editing.id) : ""), editing ? "PATCH" : "POST", input).then(r => {
        if (r.secret) {
          el("result").textContent = "URL: " + location.origin + r.path + "\nSecret (shown once): " + r.secret;
          const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'btn sm'; copy.textContent = 'Copy secret';
          copy.onclick = () => copyText(r.secret); el('result').appendChild(copy);
        } else el('result').textContent = 'Trigger saved';
        if (r.trigger) {
          editing = r.trigger; el('kind').disabled = true; el('delete').hidden = false;
          if (!Array.from(el('edit').options).some(option => option.value === r.trigger.id)) el('edit').add(new Option(r.trigger.name || input.name, r.trigger.id));
          el('edit').value = r.trigger.id;
        }
        reload(); void load();
      }).catch(e => { el("result").textContent = e.message; }).finally(() => { el("save").disabled = !data.canEditTriggers; });
    };
    el("delete").onclick = () => { if (!editing) return; const id = editing.id;
      el('delete').disabled = true;
      undoableDelete('trigger:' + pid + ':' + id, 'Trigger removed', () => request(base + '/triggers/' + encodeURIComponent(id), 'DELETE'), () => { if (!deletionPending('trigger:' + pid + ':' + id)) { editing = null; el('edit').value = ''; el('edit').onchange(); el('delete').disabled = !data.canEditTriggers; void load(); } reload(); });
    };
    el("hook-add").onclick = () => act(request(base + "/webhooks", "POST", { url: val("url"), events: Array.from(el("events").selectedOptions).map(option => option.value) }));
    root.querySelectorAll("[data-hook-remove]").forEach(button => { button.onclick = async () => { if (!await askConfirm("Remove this outgoing webhook? Future events will no longer be sent to it.", { danger: true, ok: "Remove webhook" })) return; act(deleteGone(request(base + "/webhooks/" + encodeURIComponent(button.dataset.hookRemove), "DELETE"))); }; });
    root.querySelectorAll("[data-resend]").forEach(button => { button.onclick = () => act(request(base + "/deliveries/" + encodeURIComponent(button.dataset.resend) + "/resend", "POST", {})); });
    el("save").disabled = el("delete").disabled = !data.canEditTriggers;
    el("hook-add").disabled = !data.owner;
    root.querySelectorAll("[data-hook-remove], [data-resend]").forEach(button => { button.disabled = !data.owner; });
    if (!oldForm) kindChanged(false);
    root.querySelector('form').onsubmit = event => { event.preventDefault(); el('save').click(); };
    if (oldForm) {
      root.querySelector('#a4-form').replaceWith(oldForm);
      const selected = el('edit').value;
      el('edit').innerHTML = '<option value="">New trigger</option>' + data.triggers.filter(t => t.kind !== 'intake').map(t => '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>').join('');
      el('edit').value = selected;
    }
    root.prepend(el('form'));
    if (!data.triggers.length) el('form').open = true;
    if (focused?.isConnected) focused.focus({ preventScroll: true });
  }
  body.editTrigger = id => {
    const select = root.querySelector('#a4-edit'); if (!select) return;
    if (!Array.from(select.options).some(option => option.value === id)) { const trigger = data.triggers.find(t => t.id === id); if (trigger) select.add(new Option(trigger.name, id)); }
    select.value = id; select.onchange(); root.querySelector('#a4-form').open = true; root.querySelector('#a4-name').focus();
  };
  load();
  const timer = setInterval(function(){
    if (!root.isConnected) { clearInterval(timer); return; }
    api(base).then(function(value){
      if (!root.isConnected) return;
      data.control = value.control;
      const button = root.querySelector("#a4-pause"), c = value.control || {};
      if (button) button.textContent = c.paused && (!c.resumeAt || c.resumeAt > Date.now()) ? "Resume all automation" : "Pause all automation";
      const status = root.querySelector("#a4-status");
      if (status) status.textContent = (value.hold || "Active") + " · " + value.held + " held";
    }).catch(function(){});
  }, 15000);
}
