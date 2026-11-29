import { registerPendingApprovals, wasApprovalHeld } from "../../core/phone-r4/held-approvals.js";
import type { Express, Request } from "express";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { bearerToken } from "../auth.js";
import { findProject, listProjects, readProjectConfig, readProjectState } from "../../core/registry.js";
import { execFile } from "../../core/process.js";
import { chatLineage } from "../../core/chat-branches.js";
import { redactValue } from "../../core/redact.js";
import { JsonlStore } from "../../core/events/jsonl-store.js";
import { dormantState, fileStamp } from "../../core/workspace-r4/paused.js";
import type { ListOpts } from "../../core/eventlog.js";
import type { LoomEvent, ProjectInfo } from "../../types.js";
import { preferences, setQuiet, setLevel, chatKey, quietNow } from "../../core/phone-r4/preferences.js";
import { briefTotals, goalRows, waitingQuestions, type NowRow } from "../../core/phone-r4/activity.js";
import { nextCron, parseCron, parseEvery } from "../../core/triggers.js";
import { buildBoard } from "../board.js";
import type { RouteContext } from "./context.js";

type PhoneRow = NowRow & { agent?: string; tool?: string; question?: string; at?: string; expiresAtIso?: string; timedOut?: boolean };
type PhoneEvents = ListOpts & { kinds: NonNullable<ListOpts["kinds"]> };
const exec = promisify(execFile);

/** Read dormant history without creating a runtime, migrating storage or starting agents. */
async function storedEvents(dir: string, opts: PhoneEvents): Promise<LoomEvent[]> {
  const base = path.join(dir, ".loom"), dbFile = path.join(base, "log.db");
  let events: LoomEvent[];
  if (process.env.LOOM_STORE !== "jsonl" && fs.existsSync(dbFile)) {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(dbFile, { readOnly: true });
    try {
      // SELECT * also reads pre-branch/pre-chat logs without changing their schema.
      const rows = db.prepare(`SELECT * FROM events WHERE ts >= ? AND kind IN (${opts.kinds.map(() => "?").join(",")}) ORDER BY id`)
        .all(opts.sinceTs ?? 0, ...opts.kinds) as Array<{ id: number; ts: number; kind: LoomEvent["kind"]; agent_id?: string; chat?: string; branch?: string; payload: string }>;
      events = rows.map(e => ({ id: e.id, ts: e.ts, kind: e.kind, ...(e.agent_id ? { agentId: e.agent_id } : {}),
        ...(e.chat ? { chat: e.chat } : {}), ...(e.branch ? { branch: e.branch } : {}), payload: JSON.parse(e.payload) }));
    } finally { db.close(); }
  } else {
    const store = new JsonlStore(path.join(base, "log.jsonl"));
    try { events = store.list(opts); } finally { store.close(); }
  }
  if (opts.activeLineages) {
    const lineages = new Map((readProjectState(dir).chats ?? []).filter(c => c.branches).map(c => [c.id, chatLineage(c)]));
    events = events.filter(e => lineages.get(e.chat ?? "main")?.(e) ?? true);
  }
  return events.map(redactValue);
}

type AuthRequest = Request & { isAdmin?: boolean; guest?: unknown; projectScope?: string[] | null };
export function registerPhoneRoutes(app: Express, ctx: RouteContext): void {
  const nowCache = new Map<string, { at: number; stamp: string; rows: PhoneRow[] }>();
  const briefCache = new Map<string, { at: number; response: Promise<unknown> }>();
  const events = (p: ProjectInfo, opts: PhoneEvents) => ctx.runtimes.get(p.id)?.log.list(opts) ?? storedEvents(p.dir, opts);
  const brief = (p: ProjectInfo, start: number, end: number) => {
    const key = JSON.stringify([p.dir, start, end]);
    for (const [k, v] of briefCache) if (Date.now() - v.at >= 10 * 60000) briefCache.delete(k);
    let cached = briefCache.get(key);
    if (!cached) {
      const response = (async () => {
        // A local repository has no PRs, regardless of whether gh is installed or signed in.
        const localOnly = await exec("git", ["remote"], { cwd: p.dir, timeout: 5000 }).then(r => !r.stdout.trim(), () => false);
        const board = localOnly ? { cards: [], ghError: undefined } : await buildBoard(p.dir, [], []);
        const prError = board.ghError && !/^no git remotes found$/i.test(board.ghError.detail.trim()) ? board.ghError.detail : undefined;
        return { ...briefTotals(await events(p, { kinds: ["run_complete", "status"], sinceTs: start }), start, end),
          prs: board.cards.filter(c => c.pr && c.pr.state === "open"), ...(prError ? { prError } : {}) };
      })();
      cached = { at: Date.now(), response }; briefCache.set(key, cached);
      void response.catch(() => { if (briefCache.get(key)?.response === response) briefCache.delete(key); });
    }
    return cached.response;
  };
  registerPendingApprovals((project, id) => { const a = ctx.approvals.get(id); return !!a && a.projectId === project && (!a.expiresAt || a.expiresAt > Date.now()); }, (project, id) => {
    void ctx.runtime(project).then(rt => { rt.log.append({ kind: "approval", payload: { phase: "push_held", approvalId: id } }); }).catch(() => {});
  });
  app.get("/api/phone/capabilities", (req, res) => { const r = req as AuthRequest; res.json({ owner: !r.guest && !r.projectScope }); });
  app.use(["/api/push/quiet", "/api/projects/:id/chats/:chat/notification-level"], (req, res, next) => {
    if (req.query.device === undefined) return void next();
    const own = ctx.auth.clientFor(bearerToken(req.headers.authorization))?.id;
    const r = req as AuthRequest;
    if (r.projectScope && req.query.device !== own) return void res.status(403).json({ error: "this device may change only its own notification preferences" });
    if (typeof req.query.device !== "string" || !ctx.auth.clients().some(c => c.id === req.query.device)) return void res.status(404).json({ error: "unknown paired device" });
    next();
  });
  const device = (req: Request) => typeof req.query.device === "string" ? req.query.device : ctx.auth.clientFor(bearerToken(req.headers.authorization))?.id ?? "owner";
  app.get("/api/push/quiet", (req, res) => { res.json({ quiet: preferences(device(req)).quiet }); });
  app.put("/api/push/quiet", (req, res) => {
    try { res.json({ quiet: setQuiet(device(req), req.body) }); }
    catch (e) { res.status(400).json({ error: (e as Error).message }); }
  });
  app.get("/api/projects/:id/chats/:chat/notification-level", async (req, res) => {
    const rt = await ctx.runtime(String(req.params.id));
    res.json({ level: preferences(device(req)).chats[chatKey(rt.info.id, String(req.params.chat))] ?? "all" });
  });
  app.put("/api/projects/:id/chats/:chat/notification-level", async (req, res) => {
    const rt = await ctx.runtime(String(req.params.id));
    if (!rt.chats().some(c => c.id === req.params.chat)) return void res.status(404).json({ error: "unknown chat" });
    try { res.json({ level: setLevel(device(req), rt.info.id, String(req.params.chat), req.body?.level) }); }
    catch (e) { res.status(400).json({ error: (e as Error).message }); }
  });
  app.get("/api/phone/now", async (req, res) => {
    const rows: PhoneRow[] = [], errors: Array<{ projectId: string; error: string }> = [];
    const scope = (req as AuthRequest).projectScope;
    const projects = listProjects();
    for (const id of nowCache.keys()) if (!projects.some(p => p.id === id)) nowCache.delete(id);
    for (const p of projects.filter(p => !scope || scope.includes(p.id))) {
      const base = { projectId: p.id, project: p.name };
      try {
        const rt = ctx.runtimes.get(p.id);
        const activity = rt?.activity() as { agents: Array<{ id: string; busy: boolean; chat: string | null; since: number | null }> } | undefined;
        for (const a of activity?.agents.filter(a => a.busy) ?? []) rows.push({ ...base, id: `running:${a.id}`, chat: a.chat ?? "main", kind: "running", agent: a.id,
          ...(a.since ? { at: new Date(a.since).toISOString() } : {}), title: `${a.id} is running` });
        // Dormant projects reuse their history until the files change. Live state stays fresh.
        const stamp = (rt ? `live:${rt.log.lastId()}` : ["log.db", "log.db-wal", "log.jsonl"].map(f => fileStamp(path.join(p.dir, ".loom", f))).join("|")) + fileStamp(path.join(p.dir, ".loom", "state.json"));
        let cached = nowCache.get(p.id);
        if (!cached || cached.stamp !== stamp || Date.now() - cached.at >= (rt ? 5000 : 5 * 60000)) {
          const recent: PhoneRow[] = [];
          for (const e of waitingQuestions(await events(p, { kinds: ["needs_input", "message", "status"], activeLineages: true, sinceTs: Date.now() - 7 * 24 * 3600000 }))) recent.push({ ...base, id: `question:${e.id}`, chat: e.chat ?? "main", kind: "needs-you", agent: e.agentId, question: String(e.payload.question ?? "Needs you"), at: new Date(e.ts).toISOString(), title: String(e.payload.question ?? "Needs you") });
          const approvals = await events(p, { kinds: ["approval"], sinceTs: Date.now() - 24 * 3600000 });
          const heldIds = new Set(approvals.filter(e => e.payload.phase === "push_held").map(e => e.payload.approvalId));
          for (const e of approvals) {
            const v = e.payload;
            if (v.phase === "decided" && v.behavior === "deny" && String(v.message ?? "").startsWith("No answer within")) {
              const held = heldIds.has(v.approvalId) || wasApprovalHeld(p.id, String(v.approvalId));
              recent.push({ ...base, id: `missed:${v.approvalId}`, kind: "approval", chat: e.chat ?? "main", agent: e.agentId, tool: String(v.tool ?? ""), timedOut: true, held, at: new Date(e.ts).toISOString(), title: `${e.agentId}: ${v.tool} timed out unanswered${held ? " · timed out while quiet" : ""}` });
            }
          }
          cached = { at: Date.now(), stamp, rows: recent }; nowCache.set(p.id, cached);
        }
        rows.push(...cached.rows.map(r => ({ ...r, ...base })));
        if (rt) rows.push(...goalRows(p.id, p.name, rt.orchestra.list(), rt.crews.list()));
        else {
          const stored = dormantState(p.dir);
          const crews = readProjectConfig(p.dir)?.crews ?? [];
          // Saved workers cannot still be running without their runtime.
          rows.push(...goalRows(p.id, p.name, stored.runs, stored.crews.map(state => ({ id: state.id, name: crews.find(c => c.id === state.id)?.name ?? state.id, state }))).filter(r => r.kind !== "running"));
        }
      } catch { errors.push({ projectId: p.id, error: "Could not read project activity. Try again." }); }
      const q = preferences(device(req)).quiet, held = quietNow(q) && !q.allowApprovals;
      for (const a of ctx.approvals.values()) if (a.projectId === p.id) rows.push({ ...base, id: a.id, chat: a.chat ?? "main", kind: "approval", agent: a.agent, tool: a.tool,
        at: new Date(a.createdAt).toISOString(), expiresAt: a.expiresAt, ...(a.expiresAt ? { expiresAtIso: new Date(a.expiresAt).toISOString() } : {}), held,
        title: `${a.agent}: ${a.tool}${held ? " · held during quiet hours" : ""}${a.expiresAt ? ` · answer by ${new Date(a.expiresAt).toISOString()}` : ""}` });
    }
    res.json({ machine: os.hostname(), rows, errors, at: new Date().toISOString(), counts: {
      running: rows.filter(r => r.kind === "running").length,
      needsYou: rows.filter(r => r.kind === "needs-you").length,
      approvals: rows.filter(r => r.kind === "approval").length,
    } });
  });
  app.get(["/api/phone/brief", "/api/projects/:id/phone/brief"], async (req, res) => {
    const start = Number(req.query.start), end = Number(req.query.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 26 * 3600000) return void res.status(400).json({ error: "start and end must bound yesterday" });
    if (req.params.id) {
      const p = findProject(String(req.params.id));
      if (!p) return void res.status(404).json({ error: "Project not found. Choose an existing project." });
      return void res.json(await brief(p, start, end));
    }
    const scope = (req as AuthRequest).projectScope;
    const projects = [], errors = [];
    for (const p of listProjects().filter(p => !scope || scope.includes(p.id))) {
      try { projects.push({ projectId: p.id, project: p.name, brief: await brief(p, start, end) }); }
      catch { errors.push({ projectId: p.id, error: "Could not read the project brief. Try again." }); }
    }
    res.json({ projects, errors });
  });
  app.post("/api/projects/:id/phone/trigger-preview", (req, res) => {
    try {
      const runs: number[] = []; let at = Date.now();
      const interval = req.body?.every ? parseEvery(String(req.body.every)) * 60000 : 0;
      const cron = interval ? null : parseCron(String(req.body?.cron ?? ""));
      for (let i = 0; i < 5; i++) { const next = interval ? at + interval : nextCron(cron!, new Date(at))?.getTime(); if (!next) break; runs.push(next); at = next; }
      res.json({ runs, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    } catch (e) { res.status(400).json({ error: (e as Error).message }); }
  });
  // Reuse the existing trigger validation and persistence. Only these two owner
  // operations opt into phone editing; legacy clients keep their contract,
  // and no other admin capability is elevated. The flag is not authorization.
  app.use((req, res, next) => {
    const r = req as AuthRequest;
    if (req.body?.phoneEditor === true && !r.guest && !r.projectScope && ((req.method === "POST" && /^\/api\/projects\/[^/]+\/triggers\/?$/.test(req.path)) || (req.method === "PATCH" && /^\/api\/projects\/[^/]+\/triggers\/[^/]+\/?$/.test(req.path)))) {
      const before = r.isAdmin; r.isAdmin = true;
      res.once("finish", () => { r.isAdmin = before; });
    }
    next();
  });
}
