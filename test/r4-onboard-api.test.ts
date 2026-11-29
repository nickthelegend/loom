import fs from "node:fs";
import path from "node:path";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { LoomDaemon } from "../src/daemon/server.js";
import { DaemonClient } from "../src/daemon/client.js";
import { readDaemonConfig, writeDaemonConfig, readProjectConfig } from "../src/core/registry.js";
import { readTriggers, writeTriggers } from "../src/core/triggers.js";
import { demoMemory } from "../src/core/help/scenarios.js";
import { readModelRouting } from "../src/core/model-routing-settings.js";
import { tmpDir, makeProjectDir, waitUntil } from "./helpers.js";
import { waitForLesson } from "../src/cli/r4-onboard.js";

// These release-transition fixtures deliberately exercise the fixed 2.1.0 baseline.
// The installed release and its highlights are checked separately in release.test.ts.
vi.mock("../src/version.js", () => ({ VERSION: "2.1.0" }));

let daemon: LoomDaemon, client: DaemonClient, pid: string, dir: string, owner: string, scoped: string;
let provider: Server, providerUrl: string;
let providerAuth = "";
const requestedModels: string[] = [];
const originalHome = process.env.LOOM_HOME;
beforeAll(async () => {
  process.env.LOOM_HOME = tmpDir("r4-api-home"); process.env.LOOM_NO_NOTIFY = "1"; process.env.LOOM_DEMO_DURATION_MS = "80";
  daemon = new LoomDaemon({ host: "127.0.0.1", port: 0, setup: { agents: async () => [] } }); await daemon.listen(); client = new DaemonClient(readDaemonConfig()!);
  const cfg = readDaemonConfig()!; cfg.projectsRoot = tmpDir("r4-api-projects"); writeDaemonConfig(cfg);
  dir = makeProjectDir(); pid = (await client.addProject(dir)).project.id;
  owner = await pair({}); scoped = await pair({ projects: [pid] });
  provider = createServer((req, res) => {
    providerAuth = req.headers.authorization ?? "";
    if (providerAuth !== "Bearer test-key") { res.writeHead(401, { "content-type": "application/json" }); res.end('{"error":"bad key"}'); return; }
    if (req.method === "GET") { res.setHeader("content-type", "application/json"); res.end('{"data":[{"id":"tiny"},{"id":"second"}]}'); return; }
    let raw = ""; req.on("data", b => { raw += b; }); req.on("end", () => {
      requestedModels.push(JSON.parse(raw).model);
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end('data: {"choices":[{"delta":{"content":"fake reply"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    });
  });
  await new Promise<void>(r => provider.listen(0, "127.0.0.1", r)); providerUrl = `http://127.0.0.1:${(provider.address() as { port: number }).port}`;
});
afterAll(async () => { await daemon.close(); if (provider) await new Promise<void>(r => provider.close(() => r())); if (originalHome === undefined) delete process.env.LOOM_HOME; else process.env.LOOM_HOME = originalHome; delete process.env.LOOM_DEMO_DURATION_MS; });
async function request(route: string, body?: object, token = readDaemonConfig()!.adminToken) {
  return fetch(client.baseUrl + route, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
}
async function pair(body: object) { const token = await (await request("/api/pair/new", body)).json(); return (await (await request("/api/pair/claim", { token: token.token, name: "r4-phone" })).json()).clientToken; }
it("serves bundled help, release notes, prompts and readiness to scoped devices within their project", async () => {
  const help = await request("/api/help?q=memory", undefined, scoped); expect(help.status).toBe(200); expect((await help.json()).guides.length).toBeGreaterThan(0);
  expect((await client.onboard.whatsnew()).version).toBe("2.1.0");
  expect((await client.onboard.starters(pid)).prompts).toHaveLength(5);
  const starters = await (await request("/api/init-templates", undefined, owner)).json();
  expect(starters.templates.map((t: { name: string }) => t.name)).toEqual(expect.arrayContaining(["web", "library", "api", "cli", "python"]));
  expect((await request(`/api/projects/${pid}/ready`, undefined, scoped)).status).toBe(200);
  const fixed = await request(`/api/projects/${pid}/ready`, { fix: true }, scoped); expect(fixed.status).toBe(200); expect((await fixed.json()).applied).toHaveLength(2);
  const other = (await client.addProject(makeProjectDir())).project.id;
  expect((await request(`/api/projects/${other}/ready`, undefined, scoped)).status).toBe(403);
  expect((await request(`/api/projects/${pid}/ready`, {}, scoped)).status).toBe(400);
});
it("accepts owner phones for machine-wide installs and rejects scoped trigger installs", async () => {
  for (const token of [readDaemonConfig()!.adminToken, owner]) expect((await request("/api/help/examples/explain-code/install", {}, token)).status).toBe(200);
  expect((await request("/api/help/examples/small-change/install", {}, scoped)).status).toBe(403);
  expect((await request(`/api/projects/${pid}/examples/daily-review/install`, {}, scoped)).status).toBe(403);
  expect((await request(`/api/projects/${pid}/examples/explain-code/install`, {}, owner)).status).toBe(400);
  expect((await request(`/api/projects/${pid}/demo-scenarios/fleet`, {}, scoped)).status).toBe(400);
  expect((await client.onboard.examples()).examples).toHaveLength(4);
});
it("refuses share-live guests on help and project readiness", async () => {
  const made = await (await request("/api/pair/new", { guest: { project: pid, chat: "main", role: "view", name: "guest" } })).json();
  const token = (await (await request("/api/pair/claim", { token: made.token, name: "guest" })).json()).clientToken;
  expect((await request("/api/help", undefined, token)).status).toBe(403);
  expect((await request(`/api/projects/${pid}/ready`, undefined, token)).status).toBe(403);
});
it("runs all four provider steps with real HTTP auth, invalidates changed keys and never returns a secret", async () => {
  expect((await request("/api/help/provider/key", { provider: "r4local", key: "test-key", baseUrl: providerUrl }, scoped)).status).toBe(403);
  const call = (step: string, body: object) => request(`/api/help/provider/${step}`, { provider: "r4local", ...body }, owner);
  expect((await call("default", { model: "tiny" })).status).toBe(400);
  const saved = await call("key", { key: "test-key", baseUrl: providerUrl }); expect(saved.status).toBe(200); expect(await saved.text()).not.toContain("test-key");
  const tested = await call("test", {}); expect(tested.status).toBe(200); expect(await tested.json()).toMatchObject({ step: "default", models: ["second", "tiny"] }); expect(providerAuth).toBe("Bearer test-key");
  expect((await call("default", { model: "" })).status).toBe(400);
  expect((await call("default", { model: "tiny" })).status).toBe(200); expect(readModelRouting().aliases.default).toBe("r4local/tiny");
  const agent = await (await call("agent", { project: pid })).json(); expect(agent.step).toBe("done");
  expect(readProjectConfig(dir)?.agents.find(a => a.id === agent.agent.id)).toMatchObject({ kind: "model", options: { model: "default" } });
  expect(readProjectConfig(dir)?.defaultAgent).toBe(agent.agent.id);
  expect((await (await call("agent", { project: pid })).json()).agent.id).toBe(agent.agent.id);
  expect(agent.model).toBe("r4local/tiny");
  await client.send(pid, "First default", agent.agent.id); await waitUntil(async () => requestedModels.length === 1 && !(await client.project(pid)).project.agents.some(a => a.busy));
  expect(requestedModels.at(-1)).toBe("tiny");
  expect((await call("default", { model: "second" })).status).toBe(200);
  await client.send(pid, "Changed default", agent.agent.id); await waitUntil(async () => requestedModels.length === 2 && !(await client.project(pid)).project.agents.some(a => a.busy));
  expect(requestedModels.at(-1)).toBe("second");
  const again = await (await call("agent", { project: pid })).json();
  expect(again.agent.id).toBe(agent.agent.id); expect(again.model).toBe("r4local/second");
  await call("key", { key: "wrong" }); expect((await call("default", { model: "tiny" })).status).toBe(400); expect((await call("test", {})).status).toBe(400);
});
it("creates a real offline Orchestra run, review findings and a memory reused through another agent's briefing", async () => {
  const { project } = await client.tryProject();
  expect((await request(`/api/projects/${project.id}/demo-scenarios/unknown`, {})).status).toBe(400);
  const fleet = await client.onboard.scenario(project.id, "fleet"); expect(fleet.run).toBeDefined();
  await waitForLesson(client, project.id, { run: fleet.run });
  const run = (await client.orchestraRun(project.id, fleet.run!.id)).run; expect(run.workers.length).toBeGreaterThanOrEqual(2); expect(run.tasks.filter(t => t.startedAt).length).toBeGreaterThanOrEqual(2);
  const review = await client.onboard.scenario(project.id, "review");
  await waitUntil(async () => (await client.review(project.id, review.review!.reviewId)).review.status === "done");
  const reviewed = (await client.review(project.id, review.review!.reviewId)).review;
  expect(reviewed.results).toHaveLength(2); expect(reviewed.findings?.length).toBeGreaterThan(0);
  const memory = await client.onboard.scenario(project.id, "memory");
  await waitForLesson(client, project.id, { chat: memory.chat });
  const events = (await client.events(project.id)).events;
  expect(events.some(e => e.chat === memory.chat && e.kind === "message" && String(e.payload.text).includes("The release codename is copper lantern"))).toBe(true);
  const repeated = await client.onboard.scenario(project.id, "memory");
  await waitForLesson(client, project.id, { chat: repeated.chat });
  expect((await client.events(project.id)).events.filter(e => e.kind === "decision" && e.payload.text === demoMemory)).toHaveLength(1);
  expect(fs.existsSync(path.join(project.dir, ".loom", "demo.json"))).toBe(true);
});
it("tutorial send and steer start Demo turns that actually finish", async () => {
  const { project } = await client.tryProject();
  for (const lesson of ["send", "steer"]) {
    const result = await client.onboard.lesson(project.id, lesson); await waitForLesson(client, project.id, result);
    if (lesson === "steer") expect(JSON.stringify(result.steer)).toContain("steered");
  }
});

it("allows owner trigger examples and enforces the existing 50-trigger limit", async () => {
  const project = (await client.addProject(makeProjectDir())).project;
  for (const token of [owner, readDaemonConfig()!.adminToken]) expect((await request(`/api/projects/${project.id}/examples/daily-review/install`, {}, token)).status).toBe(200);
  const data = readTriggers(project.dir), trigger = data.triggers[0]!;
  data.triggers = Array.from({ length: 50 }, (_, i) => ({ ...trigger, id: `limit-${i}`, name: `limit-${i}` }));
  writeTriggers(project.dir, data);
  const denied = await request(`/api/projects/${project.id}/examples/daily-review/install`, {}, owner);
  expect(denied.status).toBe(400); expect(await denied.json()).toEqual({ error: "50 triggers per project is the limit" });
  expect(readTriggers(project.dir).triggers).toHaveLength(50);
});

it('polish: reports installed examples from their stores, including the selected project', async () => {
  const { examples: before } = await client.onboard.examples(pid);
  expect(before.every(e => typeof e.installed === 'boolean')).toBe(true);
  await client.onboard.install('small-change');
  expect((await client.onboard.examples()).examples.find(e => e.name === 'small-change')?.installed).toBe(true);
  await client.onboard.install('daily-review', pid);
  expect((await client.onboard.examples(pid)).examples.find(e => e.name === 'daily-review')?.installed).toBe(true);
  const other = (await client.addProject(makeProjectDir())).project;
  await client.onboard.install('daily-review', other.id);
  const hidden = await (await request('/api/help/examples?project=' + other.id, undefined, scoped)).json();
  expect(hidden.examples.find((e: { name: string }) => e.name === 'daily-review').installed).toBe(false);
});

it('polish: ships ordered, searchable plain-language guides and curated release files', async () => {
  const { helpGuides, validHighlights, whatsNew } = await import('../src/core/help/catalog.js');
  const guides = helpGuides();
  expect(guides[0]!.id).toBe('getting-started');
  for (const word of ['phone', 'budget', 'approve', 'team', 'cost', 'restart', 'webhook']) expect(helpGuides(word).length, word).toBeGreaterThan(0);
  expect(helpGuides('phone')[0]!.id).toBe('phone');
  for (const guide of guides) {
    expect(guide.summary).not.toBe(''); expect(guide.keywords.length).toBeGreaterThan(0);
    expect(guide.body).not.toMatch(/\/api\/|unscoped|starter template/i);
    expect(guide.body.split(/\s+/).length).toBeLessThanOrEqual(250);
    expect(guide.body).not.toMatch(/^---/);
  }
  const dir = new URL('../docs/whatsnew/', import.meta.url);
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
    const raw = fs.readFileSync(new URL(file, dir), 'utf8'), entries = JSON.parse(raw);
    expect(validHighlights(entries), file).toBe(true); expect(entries.length).toBeLessThanOrEqual(6);
    expect(raw).not.toMatch(/#\d+|`/);
    for (const entry of entries) expect(guides.some(g => g.id === entry.guide)).toBe(true);
  }
  const missing = whatsNew('99.99.99');
  expect(missing.highlights).toHaveLength(1);
  expect(missing.highlights[0]!.title).toBe('Loom 99.99.99 — read the release notes');
  expect(missing.highlights[0]!.text).toContain(missing.releaseNotes);
  expect(missing.releaseNotes).toBe('https://github.com/nickthelegend/loom/releases/tag/v99.99.99');
  expect(validHighlights(Array(7).fill({ title: 'Too many' }))).toBe(false);
  expect(validHighlights([{ title: 'Invalid' }])).toBe(false);
  expect(whatsNew('2.2.0').highlights).toHaveLength(6);
  expect(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).files).toContain('docs/whatsnew/*.json');
});

it('polish: returns model prices and context while preserving the model id list', async () => {
  const modelServer = createServer((_req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: [
    { id: 'paid', context_length: 65536, pricing: { prompt: '0.000001', completion: '0.000002' } },
    { id: 'free:free', context_length: 32768, pricing: { prompt: '0', completion: '0' } },
  ] })); });
  await new Promise<void>(resolve => modelServer.listen(0, '127.0.0.1', resolve));
  try {
    const baseUrl = `http://127.0.0.1:${(modelServer.address() as { port: number }).port}`;
    expect((await request('/api/help/provider/key', { provider: 'catalog-test', key: 'fake-key', baseUrl })).status).toBe(200);
    const tested = await (await request('/api/help/provider/test', { provider: 'catalog-test' })).json();
    expect(tested.models).toEqual(['free:free', 'paid']);
    expect(tested.modelDetails).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'paid', context: 65536, inputCost: 0.000001 })]));
    expect(tested.suggestedModel).toBe('free:free');
    await request('/api/help/provider/default', { provider: 'catalog-test', model: 'paid' });
    expect((await (await request('/api/help/provider/test', { provider: 'catalog-test' })).json()).suggestedModel).toBe('paid');
  } finally { await new Promise<void>(resolve => modelServer.close(() => resolve())); }
});

it('serves plain action labels to CLI and phone callers and keeps web actions opt-in', async () => {
  const { helpGuides } = await import('../src/core/help/catalog.js');
  expect(helpGuides('automation')[0]!.body).toContain('Open Triggers');
  expect(helpGuides().some(g => g.body.includes('](loom:'))).toBe(false);
  const plain = await (await request('/api/help')).json();
  expect(JSON.stringify(plain.guides)).not.toContain('](loom:');
  const web = await (await request('/api/help?format=web')).json();
  expect(web.guides.find((g: { id: string }) => g.id === 'automation').body).toContain('[Open Triggers](loom:triggers)');
});

it.each(['empty', 'partial', 'missing'])('accepts keyless custom servers with a %s model list and a typed model id', async mode => {
  let auth: string | undefined;
  const server = createServer((req, res) => {
    auth = req.headers.authorization;
    res.setHeader('content-type', 'application/json');
    if (mode === 'missing') res.statusCode = 404;
    res.end(JSON.stringify({ data: mode === 'partial' ? [{ id: 'alphabetical-first' }] : [] }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const provider = 'local-' + mode, baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    expect((await request('/api/help/provider/key', { provider, baseUrl, key: '' })).status).toBe(200);
    const response = await request('/api/help/provider/test', { provider }); expect(response.status).toBe(200);
    const tested = await response.json();
    expect(tested.allowCustomModel).toBe(true); expect(tested.suggestedModel).toBeUndefined(); expect(auth).toBeUndefined();
    expect((await request('/api/help/provider/default', { provider, model: '' })).status).toBe(400);
    const chosen = await request('/api/help/provider/default', { provider, model: 'my-server/model-v2' });
    expect(chosen.status).toBe(200); expect((await chosen.json()).model).toBe(provider + '/my-server/model-v2');
    await request('/api/help/provider/key', { provider, baseUrl, key: 'changed' });
    expect((await request('/api/help/provider/default', { provider, model: 'my-server/model-v2' })).status).toBe(400);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

it('does not bypass rejected credentials or allow unlisted models for built-in providers', async () => {
  const rejected = createServer((_req, res) => { res.writeHead(401); res.end('missing model endpoint 404'); });
  await new Promise<void>(resolve => rejected.listen(0, '127.0.0.1', resolve));
  try {
    await request('/api/help/provider/key', { provider: 'rejected-local', key: '', baseUrl: `http://127.0.0.1:${(rejected.address() as { port: number }).port}` });
    expect((await request('/api/help/provider/test', { provider: 'rejected-local' })).status).toBe(400);
    expect((await request('/api/help/provider/default', { provider: 'rejected-local', model: 'typed' })).status).toBe(400);
    expect((await request('/api/help/provider/key', { provider: 'openai', key: '' })).status).toBe(400);
    await request('/api/help/provider/key', { provider: 'openai', key: 'test-key', baseUrl: providerUrl });
    expect((await request('/api/help/provider/test', { provider: 'openai' })).status).toBe(200);
    expect((await request('/api/help/provider/default', { provider: 'openai', model: 'unlisted' })).status).toBe(400);
  } finally { await new Promise<void>(resolve => rejected.close(() => resolve())); }
});

it('recognizes an example prompt by its own definition after a user renames it', async () => {
  const { examples, listExamples } = await import('../src/core/help/examples.js');
  const { savePrompt, deletePrompt, listPrompts } = await import('../src/core/prompts.js');
  for (const p of listPrompts().saved.filter(p => p.title === 'explain-code')) deletePrompt(p.id);
  const example = examples.find(e => e.kind === 'prompt')!;
  savePrompt({ title: 'Renamed explanation', text: example.text });
  expect(listExamples().find(e => e.name === example.name)?.installed).toBe(true);
});
