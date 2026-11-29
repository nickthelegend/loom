import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFile } from '../src/core/process.js';
import { readDaemonConfig, readProjectState, writeProjectState } from '../src/core/registry.js';
import { readTriggers, writeTriggers } from '../src/core/triggers.js';
import { LoomDaemon } from '../src/daemon/server.js';
import { DaemonClient } from '../src/daemon/client.js';
import type { ProjectRuntime } from '../src/daemon/runtime.js';
import type { RouteContext } from '../src/daemon/routes/context.js';
import * as board from '../src/daemon/board.js';
import { makeProjectDir, tmpDir, waitUntil } from './helpers.js';

const exec = promisify(execFile);
let daemon: LoomDaemon, client: DaemonClient, base: string, admin: string, owner: string, scoped: string, guest: string;
let rt: ProjectRuntime, id: string, dir: string, dormant: string, dormantDir: string, legacy: string, legacyDir: string, empty: string, emptyDir: string;
const start = Date.now() - 3600_000, end = start + 3600_000;
const window = `?start=${start}&end=${end}`;
const internals = () => daemon as unknown as Pick<RouteContext, 'runtimes' | 'runtime' | 'approvals'>;
async function raw(route: string, method = 'GET', body?: unknown, token = admin) {
  return fetch(base + route, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function json(route: string, token = admin): Promise<any> {
  const response = await raw(route, 'GET', undefined, token);
  expect(response.status).toBe(200);
  return response.json();
}
async function pair(body: object) {
  const minted = await (await raw('/api/pair/new', 'POST', body)).json();
  const claimed = await (await raw('/api/pair/claim', 'POST', { token: minted.token, name: 'test phone' })).json();
  return claimed.clientToken as string;
}
async function project(name: string) {
  const dir = makeProjectDir({ name, agents: [{ id: 'echo', kind: 'echo', role: 'test' }] });
  await exec('git', ['init', '-q'], { cwd: dir });
  return { dir, id: (await client.addProject(dir)).project.id };
}
beforeAll(async () => {
  vi.stubEnv('LOOM_HOME', tmpDir('r5-cli-api'));
  vi.stubEnv('LOOM_NO_NOTIFY', '1');
  daemon = new LoomDaemon({ host: '127.0.0.1', port: 0 });
  const address = await daemon.listen(); base = `http://${address.host}:${address.port}`;
  admin = readDaemonConfig()!.adminToken; client = new DaemonClient(readDaemonConfig()!);
  ({ id, dir } = await project('Open project'));
  ({ id: dormant, dir: dormantDir } = await project('Dormant SQLite'));
  ({ id: legacy, dir: legacyDir } = await project('Dormant JSONL'));
  ({ id: empty, dir: emptyDir } = await project('Empty project'));
  // A 2.1-style schema: reading the phone must not migrate or initialize it.
  const db = new DatabaseSync(path.join(dormantDir, '.loom', 'log.db'));
  db.exec('CREATE TABLE events (id INTEGER PRIMARY KEY, ts INTEGER, kind TEXT, agent_id TEXT, payload TEXT)');
  const insert = db.prepare('INSERT INTO events VALUES (?, ?, ?, ?, ?)');
  insert.run(1, start + 1, 'needs_input', 'echo', JSON.stringify({ question: 'Continue SQLite?' }));
  insert.run(2, start + 2, 'run_complete', 'echo', '{}');
  insert.run(3, start + 3, 'status', 'echo', JSON.stringify({ state: 'turn_cost', costUsd: 1.25 }));
  db.close();
  fs.writeFileSync(path.join(legacyDir, '.loom', 'log.jsonl'), [
    { id: 1, ts: start + 1, kind: 'needs_input', agentId: 'echo', payload: { question: 'Continue JSONL?' } },
    { id: 2, ts: start + 2, kind: 'run_complete', payload: {} },
    { id: 3, ts: end, kind: 'run_complete', payload: {} },
  ].map(e => JSON.stringify(e)).join('\n') + '\n');
  rt = await internals().runtime(id);
  owner = await pair({}); scoped = await pair({ projects: [id, dormant] });
  guest = await pair({ guest: { project: id, chat: 'main', role: 'reply', name: 'guest', hours: 1 } });
}, 30000);
afterAll(async () => { await daemon?.close(); vi.unstubAllEnvs(); });

describe('R5 phone activity and briefs', () => {
  it('returns structured approval details, counts and ISO times alongside the legacy title', async () => {
    const createdAt = Date.now(), expiresAt = createdAt + 60_000;
    internals().approvals.set('r5-approval', { id: 'r5-approval', projectId: id, agent: 'echo', tool: 'Read', input: {}, createdAt, expiresAt, settle: () => {} });
    try {
      const data = await json('/api/phone/now');
      expect(data.rows.find((r: any) => r.id === 'r5-approval')).toMatchObject({ kind: 'approval', projectId: id, project: 'Open project', chat: 'main', agent: 'echo', tool: 'Read', held: false,
        at: new Date(createdAt).toISOString(), expiresAt, expiresAtIso: new Date(expiresAt).toISOString(), title: `echo: Read · answer by ${new Date(expiresAt).toISOString()}` });
      expect(new Date(data.at).toISOString()).toBe(data.at);
      expect(data.counts).toEqual({ running: 0, needsYou: 2, approvals: 1 });
    } finally { internals().approvals.delete('r5-approval'); }
  });

  it('polls dormant SQLite and JSONL history without opening runtimes or changing old storage', async () => {
    const runtime = vi.spyOn(internals(), 'runtime');
    const before = fs.readFileSync(path.join(dormantDir, '.loom', 'log.db'));
    try {
      for (let poll = 0; poll < 2; poll++) {
        const data = await json('/api/phone/now');
        expect(data.errors).toEqual([]);
        expect(data.rows).toEqual(expect.arrayContaining([
          expect.objectContaining({ projectId: dormant, kind: 'needs-you', question: 'Continue SQLite?', chat: 'main' }),
          expect.objectContaining({ projectId: legacy, kind: 'needs-you', question: 'Continue JSONL?', chat: 'main' }),
        ]));
      }
      expect(runtime).not.toHaveBeenCalled();
      expect([...internals().runtimes.keys()]).toEqual([id]);
      expect(fs.readFileSync(path.join(dormantDir, '.loom', 'log.db'))).toEqual(before);
      expect(fs.existsSync(path.join(legacyDir, '.loom', 'log.db'))).toBe(false);
      expect(fs.existsSync(path.join(emptyDir, '.loom', 'log.db'))).toBe(false);
    } finally { runtime.mockRestore(); }
  });

  it('refreshes dormant questions when history changes', async () => {
    fs.appendFileSync(path.join(legacyDir, '.loom', 'log.jsonl'), JSON.stringify({ id: 4, ts: Date.now(), kind: 'message', payload: { text: 'Continue' } }) + '\n');
    expect((await json('/api/phone/now')).rows.some((r: any) => r.projectId === legacy)).toBe(false);
  });

  it('reuses dormant history on the next 15-second poll', async () => {
    const read = vi.spyOn(fs, 'readFileSync'), clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 15_000);
    try {
      await json('/api/phone/now');
      expect(read.mock.calls.some(([file]) => String(file) === path.join(legacyDir, '.loom', 'log.jsonl'))).toBe(false);
    } finally { read.mockRestore(); clock.mockRestore(); }
  });

  it('respects dormant chat branches and refreshes after a branch switch', async () => {
    const state = readProjectState(legacyDir);
    state.chats = [{ id: 'main', title: 'Main', createdAt: start, activeBranch: 'current', branches: [
      { id: '0', parent: null, forkEventId: 0, createdAt: start },
      { id: 'current', parent: '0', forkEventId: 4, createdAt: start },
    ] }];
    writeProjectState(legacyDir, state);
    fs.appendFileSync(path.join(legacyDir, '.loom', 'log.jsonl'), JSON.stringify({ id: 5, ts: Date.now(), kind: 'needs_input', branch: '0', payload: { question: 'Abandoned branch?' } }) + '\n');
    expect((await json('/api/phone/now')).rows.some((r: any) => r.question === 'Abandoned branch?')).toBe(false);
    state.chats[0]!.activeBranch = '0'; writeProjectState(legacyDir, state);
    expect((await json('/api/phone/now')).rows).toContainEqual(expect.objectContaining({ projectId: legacy, question: 'Abandoned branch?' }));
  });

  it('exposes structured details for a timed-out approval', async () => {
    rt.log.append({ kind: 'approval', payload: { phase: 'push_held', approvalId: 'r5-missed' } });
    const event = rt.log.append({ kind: 'approval', agentId: 'echo', payload: { phase: 'decided', approvalId: 'r5-missed', behavior: 'deny', tool: 'Read', message: 'No answer within 10 minutes' } });
    expect((await json('/api/phone/now')).rows).toContainEqual(expect.objectContaining({ id: 'missed:r5-missed', kind: 'approval', agent: 'echo', tool: 'Read', timedOut: true, held: true, at: new Date(event.ts).toISOString() }));
  });

  it('uses live running state and refreshes questions after an answer', async () => {
    rt.log.append({ kind: 'needs_input', agentId: 'echo', payload: { question: 'Continue live?', requestId: 'r5-question' } });
    expect((await json('/api/phone/now')).rows).toContainEqual(expect.objectContaining({ projectId: id, question: 'Continue live?' }));
    rt.log.append({ kind: 'status', payload: { state: 'question_answered', requestId: 'r5-question' } });
    const activity = vi.spyOn(rt, 'activity').mockReturnValue({ agents: [{ id: 'echo', chat: 'main', busy: true, since: start }] });
    const status = vi.spyOn(rt, 'status');
    try {
      const data = await json('/api/phone/now');
      expect(data.rows).toContainEqual(expect.objectContaining({ projectId: id, kind: 'running', agent: 'echo', at: new Date(start).toISOString(), title: 'echo is running' }));
      expect(data.rows.some((r: any) => r.question === 'Continue live?')).toBe(false);
      expect(data.counts.running).toBe(1);
      expect(status).not.toHaveBeenCalled();
    } finally { activity.mockRestore(); status.mockRestore(); }
  });

  it('includes saved waiting goals without claiming dormant workers are running', async () => {
    const directory = path.join(dormantDir, '.loom', 'orchestra'); fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'saved.json'), JSON.stringify({ id: 'saved', goal: 'Build', status: 'waiting_human', chat: 'goal', question: 'Ship?', tasks: [{ id: 'worker', title: 'Build it', status: 'running', chat: 'worker' }] }));
    try {
      const data = await json('/api/phone/now');
      expect(data.rows).toContainEqual(expect.objectContaining({ projectId: dormant, id: 'orchestra:saved', kind: 'needs-you', title: 'Ship?' }));
      expect(data.rows.some((r: any) => r.projectId === dormant && r.kind === 'running')).toBe(false);
    } finally { fs.unlinkSync(path.join(directory, 'saved.json')); }
  });

  it('aggregates briefs, keeps the per-project shape, and treats local-only repositories as having no PRs', async () => {
    const runtime = vi.spyOn(internals(), 'runtime'), build = vi.spyOn(board, 'buildBoard');
    try {
      const all = await json('/api/phone/brief' + window);
      expect(all.errors).toEqual([]);
      expect(all.projects.map((p: any) => p.projectId).sort()).toEqual([id, dormant, legacy, empty].sort());
      for (const p of all.projects) {
        expect(p.brief.prs).toEqual([]);
        expect(p.brief).not.toHaveProperty('prError');
        expect(await json(`/api/projects/${p.projectId}/phone/brief${window}`)).toEqual(p.brief);
      }
      expect(all.projects.find((p: any) => p.projectId === dormant).brief).toEqual({ finishedTurns: 1, spend: 1.25, prs: [] });
      expect(all.projects.find((p: any) => p.projectId === legacy).brief.finishedTurns).toBe(1);
      expect(runtime).not.toHaveBeenCalled(); expect(build).not.toHaveBeenCalled();
      expect([...internals().runtimes.keys()]).toEqual([id]);
    } finally { runtime.mockRestore(); build.mockRestore(); }
  });

  it('shares in-flight brief work and retains genuine GitHub errors', async () => {
    await exec('git', ['remote', 'add', 'origin', 'https://example.invalid/test/repo.git'], { cwd: dormantDir });
    const build = vi.spyOn(board, 'buildBoard').mockResolvedValue({ available: true, repo: null, cards: [], ghError: { reason: 'no-auth', detail: 'Sign in to GitHub to read pull requests.' } });
    const query = `?start=${start - 1}&end=${end}`;
    try {
      const [all, one] = await Promise.all([json('/api/phone/brief' + query), json(`/api/projects/${dormant}/phone/brief${query}`)]);
      expect(one.prError).toBe('Sign in to GitHub to read pull requests.');
      expect(all.projects.find((p: any) => p.projectId === dormant).brief).toEqual(one);
      expect(build).toHaveBeenCalledTimes(1);
    } finally { build.mockRestore(); await exec('git', ['remote', 'remove', 'origin'], { cwd: dormantDir }); }
  });

  it('preserves project scoping and guest restrictions on the aggregate routes', async () => {
    for (const route of ['/api/phone/now', '/api/phone/brief' + window]) {
      const data = await json(route, scoped);
      const rows = data.rows ?? data.projects;
      expect(rows.every((p: any) => [id, dormant].includes(p.projectId))).toBe(true);
      expect((await raw(route, 'GET', undefined, guest)).status).toBe(403);
      expect((await raw(route, 'GET', undefined, 'invalid')).status).toBe(401);
      expect((await raw(route, 'GET', undefined, owner)).status).toBe(200);
    }
    expect((await raw(`/api/projects/${legacy}/phone/brief${window}`, 'GET', undefined, scoped)).status).toBe(403);
  });

  it('validates both brief windows and returns a plain 404 for a missing project', async () => {
    for (const route of ['/api/phone/brief', `/api/projects/${id}/phone/brief`]) {
      for (const query of ['', '?start=no&end=2', '?start=2&end=1', '?start=0&end=999999999']) expect((await raw(route + query)).status).toBe(400);
    }
    const missing = await raw('/api/projects/not-a-project/phone/brief' + window);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'Project not found. Choose an existing project.' });
  });

  it('keeps healthy projects visible when dormant history cannot be read', async () => {
    const file = path.join(emptyDir, '.loom', 'log.db'); fs.writeFileSync(file, 'broken SQLite history');
    try {
      const now = await json('/api/phone/now');
      expect(now.errors).toEqual([{ projectId: empty, error: 'Could not read project activity. Try again.' }]);
      expect(now.rows.some((r: any) => r.projectId === dormant)).toBe(true);
      const all = await json(`/api/phone/brief?start=${start - 2}&end=${end}`);
      expect(all.errors).toEqual([{ projectId: empty, error: 'Could not read the project brief. Try again.' }]);
      expect(all.projects.map((p: any) => p.projectId)).toContain(dormant);
      expect(internals().runtimes.has(empty)).toBe(false);
    } finally { fs.unlinkSync(file); }
  });
});

describe('R5 message and calendar contracts', () => {
  it('refuses an unknown chat without delivering, queueing or creating it', async () => {
    const before = rt.log.lastId(), queue = rt.queue.snapshot();
    const response = await raw(`/api/projects/${id}/messages`, 'POST', { text: 'Do not send', chat: 'nochat', deliveryId: 'r5-missing-chat' });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Chat not found. Choose an existing chat or create one before sending.' });
    expect(rt.chats().some(c => c.id === 'nochat')).toBe(false);
    expect(rt.log.lastId()).toBe(before); expect(rt.queue.snapshot()).toEqual(queue);
  });

  it('still sends to main by default, explicitly created chats and a guest’s assigned chat', async () => {
    const chat = (await client.createChat(id, 'Created first')).chat;
    for (const [body, token] of [[{ text: 'Default main' }, admin], [{ text: 'Named chat', chat: chat.id }, scoped], [{ text: 'Guest main', chat: 'nochat' }, guest]] as const) {
      const response = await raw(`/api/projects/${id}/messages`, 'POST', body, token);
      expect(response.status).toBe(200);
      await waitUntil(() => !rt.anyBusy());
    }
    expect(rt.log.list({ chat: 'main', kinds: ['message'] }).some(e => e.payload.text === 'Guest main')).toBe(true);
    expect(rt.log.list({ chat: chat.id, kinds: ['message'] }).some(e => e.payload.text === 'Named chat')).toBe(true);
  });

  it('omits the calendar secret from ordinary lists while existing feed-link callers keep working', async () => {
    const saved = readTriggers(dir); saved.calendarSecret = 'r5-private-calendar-secret'; writeTriggers(dir, saved);
    for (const token of [admin, owner, scoped]) {
      const data = await json(`/api/projects/${id}/automation`, token);
      expect(data).not.toHaveProperty('calendarSecret');
      expect(JSON.stringify(data)).not.toContain(saved.calendarSecret);
      expect(data).toHaveProperty('triggers'); expect(data).toHaveProperty('runs');
      // Both triggers-ui.js and app/src/integrations.tsx already call this endpoint.
      const response = await raw(`/api/projects/${id}/triggers/calendar-link`, 'POST', {}, token);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ path: `/api/webhooks/calendar/${id}/${saved.calendarSecret}` });
    }
    expect((await fetch(`${base}/api/webhooks/calendar/${id}/${saved.calendarSecret}`)).status).toBe(200);
    for (const [route, method] of [[`/api/projects/${id}/automation`, 'GET'], [`/api/projects/${id}/triggers/calendar-link`, 'POST']] as const)
      expect((await raw(route, method, undefined, guest)).status).toBe(403);
    expect(readTriggers(dir).calendarSecret).toBe(saved.calendarSecret);
  });
});
