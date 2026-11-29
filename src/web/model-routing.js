import { renderCostSettings } from "./cost-r4.js";
import { esc } from './format.js';

/** Editable rows serialize to the existing request fields. */
function dictionary(pane, id, values, caps){
  var hidden = pane.querySelector('#' + id), host = pane.querySelector('[data-rows="' + id + '"]');
  function save(){
    var result = Object.create(null);
    host.querySelectorAll('.mrrow').forEach(function(row){
      var key = row.querySelector('[data-key]').value.trim(); if (!key) return;
      if (caps) {
        var cap = {}, usd = row.querySelector('[data-usd]').value, tokens = row.querySelector('[data-tokens]').value;
        if (usd !== '') cap.usd = Number(usd);
        if (tokens !== '') cap.tokens = Number(tokens);
        result[key] = cap;
      } else result[key] = row.querySelector('[data-value]').value.trim();
    });
    hidden.value = JSON.stringify(result);
  }
  function row(key, value){
    var el = document.createElement('div'); el.className = 'mrrow';
    el.innerHTML = '<input data-key aria-label="' + (caps ? 'Model or alias' : 'Alias') + '" placeholder="' + (caps ? 'Model or alias' : 'Alias') + '">' +
      (caps ? '<input data-usd type="number" min="0" step="any" aria-label="Daily dollar cap" placeholder="Dollars per day"><input data-tokens type="number" min="0" step="1" aria-label="Daily token cap" placeholder="Tokens per day">' : '<input data-value aria-label="Model" placeholder="Provider/model">') +
      '<button type="button" class="btn xs ghost" aria-label="Remove row">Remove</button>';
    el.querySelector('[data-key]').value = key;
    if (caps) { el.querySelector('[data-usd]').value = value.usd == null ? '' : value.usd; el.querySelector('[data-tokens]').value = value.tokens == null ? '' : value.tokens; }
    else el.querySelector('[data-value]').value = value;
    el.oninput = save;
    el.querySelector('button').onclick = function(){ el.remove(); save(); };
    host.appendChild(el);
    return el;
  }
  Object.keys(values || {}).forEach(function(key){ row(key, values[key]); });
  pane.querySelector('[data-add="' + id + '"]').onclick = function(){ row('', caps ? {} : '').querySelector('input').focus(); };
  save();
}
function listField(project, id, values){
  var hidden = project.querySelector('#' + id), input = project.querySelector('[data-list="' + id + '"]');
  hidden.value = JSON.stringify(values || []); input.value = (values || []).join('\n');
  input.oninput = function(){ hidden.value = JSON.stringify(input.value.split('\n').filter(function(v){ return v.trim(); })); };
}

/** Machine settings and project choices share a pane, but keep their own permissions. */
export async function renderModelRouting(pane, pid, api){
  pane.innerHTML = '<div class="setphead">Models</div><div id="mrproject"></div><div id="mrmachine"></div>';
  var project = pane.querySelector('#mrproject'), machine = pane.querySelector('#mrmachine');
  function error(el, e){ el.textContent = e instanceof SyntaxError ? "Couldn’t read these settings. Check the entries and try again." : e.message || "Couldn’t save these settings. Try again."; }
  if (pid) api('/api/projects/' + encodeURIComponent(pid) + '/config').then(function(cfg){
    project.innerHTML = '<div class="sgrouph">Project reasoning effort</div><select id="mreffort" aria-label="Project reasoning effort">' + ['', 'low', 'medium', 'high'].map(function(v){ return '<option value="' + esc(v) + '"' + (v === cfg.defaultEffort ? ' selected' : '') + '>' + esc(v || 'Agent default') + '</option>'; }).join('') + '</select><div class="pd">Used when the agent and chat have no effort override.</div>' +
      '<div class="sgrouph">Agent options</div><select id="mragent" aria-label="Agent options">' + cfg.agents.map(function(a){ return '<option value="' + esc(a.id) + '">' + esc(a.id) + '</option>'; }).join('') + '</select>' +
      '<input type="hidden" id="mrargs"><label class="mrlabel">Extra arguments · one per line<textarea data-list="mrargs" rows="3"></textarea></label><input type="hidden" id="mrfallbacks"><label class="mrlabel">Fallback models · one per line<textarea data-list="mrfallbacks" rows="3"></textarea></label><label class="mrlabel">Agent effort<input id="mragentEffort"></label><button class="btn" id="mrsaveagent">Save agent options</button><div class="snote" id="mrprojectstatus" role="status"></div>';
    var status = project.querySelector('#mrprojectstatus');
    project.querySelector('#mreffort').onchange = function(e){ api('/api/projects/' + pid + '/config', { method: 'PATCH', body: JSON.stringify({ defaultEffort: e.target.value }) }).then(function(){ status.textContent = 'Project effort saved'; }).catch(function(e){ error(status, e); }); };
    function agentPath(){ return '/api/projects/' + encodeURIComponent(pid) + '/agents/' + encodeURIComponent(project.querySelector('#mragent').value) + '/options'; }
    function loadAgent(){ api(agentPath()).then(function(o){ listField(project, 'mrargs', o.extraArgs); listField(project, 'mrfallbacks', o.fallbacks); project.querySelector('#mragentEffort').value = o.effort; }).catch(function(e){ error(status, e); }); }
    project.querySelector('#mragent').onchange = loadAgent;
    project.querySelector('#mrsaveagent').onclick = function(){
      try { api(agentPath(), { method: 'PUT', body: JSON.stringify({ extraArgs: JSON.parse(project.querySelector('#mrargs').value), fallbacks: JSON.parse(project.querySelector('#mrfallbacks').value), effort: project.querySelector('#mragentEffort').value }) }).then(function(){ status.textContent = 'Agent options saved'; }).catch(function(e){ error(status, e); }); }
      catch (e) { error(status, e); }
    };
    if (cfg.agents.length) loadAgent();
  }).catch(function(e){ error(project, e); });
  try {
    var settings = await api('/api/model-routing');
    machine.innerHTML = '<div class="sgrouph">Machine defaults · owner only</div><div class="sgrouph">Model aliases</div><input type="hidden" id="mraliases"><div data-rows="mraliases"></div><button class="btn xs outline" data-add="mraliases">Add alias</button><div class="pd">Use an alias name in any model field or fleet.</div>' +
      '<div class="sgrouph">Daily caps</div><input type="hidden" id="mrcaps"><div data-rows="mrcaps"></div><button class="btn xs outline" data-add="mrcaps">Add cap</button><div class="pd">Resets at midnight UTC. Warning at 80%; turns stop at 100%.</div>' +
      '<label class="mrlabel"><input type="checkbox" id="mrmonday"' + (settings.mondayDigest ? ' checked' : '') + '> Monday scoreboard notification (UTC)</label><button class="btn" id="mrsave">Save model settings</button><div class="snote" id="mrstatus" role="status"></div><button class="btn" id="mrprobe">Probe model health</button><div class="snote" id="mrprobestatus" role="status"></div><div id="mrhealth"></div><div id="mrusages"></div>';
    dictionary(machine, 'mraliases', settings.aliases, false);
    dictionary(machine, 'mrcaps', settings.caps, true);
    machine.querySelector('#mrusages').innerHTML = (settings.usage || []).map(function(u){ return '<div class="snote">' + esc(u.model) + ': ' + esc(u.tokens) + ' tokens · $' + esc(u.usd.toFixed(4)) + (u.stopped ? ' · Daily cap reached' : u.warning ? ' · 80% of daily cap used' : '') + '</div>'; }).join('');
    var status = machine.querySelector('#mrstatus');
    machine.querySelector('#mrhealth').innerHTML = (settings.health || []).map(function(h){ return '<div class="snote">' + esc(h.model) + ' · ' + esc(h.latencyMs) + ' ms · ' + esc(h.lastError || 'Available') + '</div>'; }).join('');
    machine.querySelector('#mrsave').onclick = function(){
      try { api('/api/model-routing', { method: 'PUT', body: JSON.stringify({ aliases: JSON.parse(machine.querySelector('#mraliases').value), caps: JSON.parse(machine.querySelector('#mrcaps').value), mondayDigest: machine.querySelector('#mrmonday').checked }) }).then(function(){ status.textContent = 'Model settings saved'; }).catch(function(e){ error(status, e); }); }
      catch (e) { error(status, e); }
    };
    machine.querySelector('#mrprobe').onclick = function(){
      var status = machine.querySelector('#mrprobestatus');
      status.textContent = 'Sending a one-token health probe…';
      api('/api/model-routing/health', { method: 'POST' }).then(function(r){
        status.textContent = 'Model health probe complete';
        machine.querySelector('#mrhealth').innerHTML = r.health.map(function(h){ return '<div class="snote">' + esc(h.model) + ' · ' + esc(h.latencyMs) + ' ms · ' + esc(h.lastError || 'Available') + '</div>'; }).join('') || '<div class="snote">No configured models</div>';
      }).catch(function(e){ error(status, e); });
    };
  } catch (e) { error(machine, e); }
  const costs = document.createElement("div"); pane.appendChild(costs); await renderCostSettings(costs, pid, api);
}
