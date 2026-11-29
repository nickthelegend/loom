import { api } from '../connection.js';
import { esc } from '../format.js';
import { state } from '../state.js';
import { helpDialog } from './panel.js';

export function mountReadiness(el, pid) {
  var card = document.createElement('section'); card.className = 'r4readiness'; card.innerHTML = '<h3>Project readiness</h3><div role="status">Checking…</div>';
  el.prepend(card);
  function draw(r) {
    card.innerHTML = '<h3>Project readiness · ' + r.checks.filter(function(c) { return c.ok; }).length + ' of ' + r.checks.length + ' ready</h3><ul>' + r.checks.map(function(c) { return '<li>' + '<strong>' + esc(c.label || ({ tests: 'Tests', instructions: 'Agent instructions', git: 'Git working tree', ignore: 'Loom files ignored', size: 'Repository size' })[c.id] || c.id) + '</strong> — ' + (c.ok ? 'Ready. ' : 'Needs attention. ') + esc(c.detail) + '</li>'; }).join('') + '</ul>' + (r.checks.some(function(c) { return c.fix && !c.ok; }) ? '<details><summary>Preview fixes · AGENTS.md</summary><pre class="r4guide">' + esc(r.draft) + '</pre><p>Add .loom/ to .gitignore when missing. Existing instruction files are kept.</p></details><button class="btn sm" data-ready-fix>Apply fixes</button>' : '') + '<p role="status">' + esc(r.applied.join(' ')) + '</p>';
    var fix = card.querySelector('[data-ready-fix]'); if (fix) fix.onclick = function() { fix.disabled = true; load(true); };
  }
  function load(fix) { api('/api/projects/' + encodeURIComponent(pid) + '/ready', fix ? { method: 'POST', body: '{"fix":true}' } : undefined).then(draw).catch(function(e) { card.querySelector('[role=status]').textContent = 'Readiness could not load. Reopen Project settings to try again.'; var b = card.querySelector('button'); if (b) b.disabled = false; }); }
  load(false);
}
export function registerProjectHelp(scrim, pid) {
  var observer = new MutationObserver(function() { var body = scrim.querySelector('#psbody'); if (!scrim.isConnected) { observer.disconnect(); return; } if (body && body.querySelector('input') && !body.querySelector('.r4readiness')) mountReadiness(body, pid); });
  observer.observe(scrim, { childList: true, subtree: true });
}
export function openProviderGuide(origin) {
  var dlg = helpDialog('Provider setup · four steps', origin);
  var provider = '', models = [], details = [], suggested = '', model = '', providers = [], allowCustomModel = false;
  function draw(step) {
    var noProjects = step === 4 && !(state.projects || []).length;
    dlg.body.innerHTML = '<p>Step ' + step + ' of 4 · ' + ['Add a key','Test credentials','Pick a default model','Add a model agent'][step - 1] + '</p>' +
      (step === 1 ? '<label>Provider<select id="r4provider">' + providers.map(function(p) { return '<option value="' + esc(p.id) + '"' + (p.id === 'openrouter' ? ' selected' : '') + '>' + esc(p.label) + '</option>'; }).join('') + '<option value="custom">Custom (OpenAI-compatible)</option></select></label><div data-custom-provider hidden><label>Connection name<input id="r4custom" value="custom" autocomplete="off"></label><label>Base URL<input id="r4url" type="url" placeholder="https://your-provider.example"></label></div><label>API key<input id="r4key" type="password" autocomplete="new-password"></label><p data-key-hint></p>' : '') +
      (step === 2 ? '<p>Test the saved key by fetching the provider’s model list.</p>' : '') +
      (step === 3 ? '<label>Search models<input type="search" id="r4model-search" placeholder="Filter by model name"></label><label>Default model<select size="7" id="r4model"></select></label><p data-model-count></p>' + (allowCustomModel ? '<button class="btn outline" data-manual-model>Use another model id</button><label data-manual-field hidden>Model id<input id="r4model-id" placeholder="Model id from your server"></label>' : '') : '') +
      (step === 4 ? '<p>' + esc(model) + '</p>' + (noProjects ? '<p>Saved. Add it to a project later with <code>loom agents:add model</code>.</p>' : '<label>Project<select id="r4project">' + (state.projects || []).map(function(p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') + '</select></label>') : '') +
      '<p role="status"></p>' + (noProjects ? '<button class="btn primary" data-provider-done>Done</button>' : '<button class="btn primary" data-provider-next>' + ['Save key','Test key','Use as default','Add agent'][step - 1] + '</button>');
    if (noProjects) { dlg.body.querySelector('[data-provider-done]').onclick = function() { dlg.close(); }; return; }
    if (step === 1) {
      var select = dlg.body.querySelector('#r4provider');
      select.onchange = function() {
        dlg.body.querySelector('[data-custom-provider]').hidden = select.value !== 'custom';
        var local = select.value === 'ollama'; dlg.body.querySelector('#r4key').disabled = local;
        dlg.body.querySelector('[data-key-hint]').textContent = local ? 'Local Ollama does not need an API key.' : select.value === 'custom' ? 'API key is optional for a server with a base URL.' : '';
      }; select.onchange();
    }
    if (step === 3) {
      var search = dlg.body.querySelector('#r4model-search'), list = dlg.body.querySelector('#r4model'), chosen = suggested || models[0];
      function filter() {
        var matches = models.filter(function(id) { return id.toLowerCase().includes(search.value.trim().toLowerCase()); });
        list.innerHTML = matches.map(function(id) {
          var info = details.find(function(m) { return m.id === id; }) || {};
          var price = info.free || (info.inputCost === 0 && info.outputCost === 0) ? 'Free' : info.inputCost > 0 || info.outputCost > 0 ? 'Priced' : 'Price unavailable';
          var context = info.context ? info.context.toLocaleString() + ' tokens' : 'Context unavailable';
          return '<option value="' + esc(id) + '">' + esc(id + ' · ' + price + ' · ' + context + (id === suggested ? ' · Suggested' : '')) + '</option>';
        }).join('');
        if (matches.includes(chosen)) list.value = chosen;
        else if (matches.length) list.value = matches[0];
        dlg.body.querySelector('[data-model-count]').textContent = matches.length ? matches.length + ' models match' : (allowCustomModel && !models.length ? 'No model list is available. Use another model id to continue.' : 'No models match. Try a shorter name.');
        dlg.body.querySelector('[data-provider-next]').disabled = !matches.length;
      }
      list.onchange = function() { chosen = list.value; }; search.oninput = filter; filter();
      var manual = dlg.body.querySelector('[data-manual-model]');
      if (manual) manual.onclick = function() {
        var field = dlg.body.querySelector('[data-manual-field]'); field.hidden = !field.hidden;
        list.disabled = !field.hidden; search.disabled = !field.hidden;
        manual.textContent = field.hidden ? 'Use another model id' : 'Choose a listed model';
        dlg.body.querySelector('[data-provider-next]').disabled = field.hidden && !list.value;
        if (!field.hidden) field.querySelector('input').focus();
      };
    }
    dlg.body.querySelector('[data-provider-next]').onclick = function() {
      var b = this, payload = { provider: provider }, action = ['key','test','default','agent'][step - 1];
      if (step === 1) {
        provider = dlg.body.querySelector('#r4provider').value;
        if (provider === 'custom') {
          provider = dlg.body.querySelector('#r4custom').value.trim();
          var url = dlg.body.querySelector('#r4url').value.trim();
          if (!url) { dlg.body.querySelector('[role=status]').textContent = 'Enter the provider’s base URL.'; return; }
          payload.baseUrl = url;
        }
        payload.provider = provider; payload.key = dlg.body.querySelector('#r4key').value;
        if (provider !== 'ollama' && !payload.baseUrl && !payload.key.trim()) { dlg.body.querySelector('[role=status]').textContent = 'An API key is required. Paste the key from your provider.'; return; }
      }
      if (step === 3) {
        var field = dlg.body.querySelector('[data-manual-field]');
        payload.model = field && !field.hidden ? dlg.body.querySelector('#r4model-id').value.trim() : dlg.body.querySelector('#r4model').value;
        if (!payload.model) { dlg.body.querySelector('[role=status]').textContent = 'Enter a model id.'; return; }
      }
      if (step === 4) payload.project = dlg.body.querySelector('#r4project').value;
      b.disabled = true;
      api('/api/help/provider/' + action, { method: 'POST', body: JSON.stringify(payload) }).then(function(r) {
        if (!dlg.scrim.isConnected) return;
        if (r.allowCustomModel !== undefined) allowCustomModel = r.allowCustomModel; if (r.models) models = r.models; if (r.modelDetails) details = r.modelDetails; if (r.suggestedModel) suggested = r.suggestedModel; if (r.model) model = r.model;
        if (step === 4) dlg.body.innerHTML = '<p role="status">Ready · ' + esc(r.agent.id) + ' is the project’s default agent.</p>';
        else draw(step + 1);
      }).catch(function() { if (dlg.scrim.isConnected) { dlg.body.querySelector('[role=status]').textContent = ['Could not save the key. Check the connection name, key and base URL.', 'The provider test failed. Check its saved credentials in Settings → Models, then retry.', 'Could not save this model. Test the provider again before choosing a default.', 'Could not add the agent. Check the project and try again.'][step - 1]; b.disabled = false; } });
    };
  }
  dlg.body.textContent = 'Loading providers…';
  api('/api/providers').then(function(r) { if (!dlg.scrim.isConnected) return; providers = r.providers.filter(function(p) { return !['linear','jira','gitlab'].includes(p.id); }); draw(1); })
    .catch(function() { if (dlg.scrim.isConnected) dlg.body.textContent = 'Providers could not load. Close the guide and try again.'; });
}
