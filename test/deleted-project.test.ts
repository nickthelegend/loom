import fs from "node:fs";
import path from "node:path";
import express from "express";
import { once } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { registerProject } from "../src/core/registry.js";
import { EventLog } from "../src/core/eventlog.js";
import { modelUsage } from "../src/core/model-routing.js";
import { readScoreboard } from "../src/core/scoreboard.js";
import { searchSessions } from "../src/daemon/workspace-views.js";
import { registerOpsRoutes } from "../src/daemon/routes/ops.js";
import { makeProjectDir, tmpDir } from "./helpers.js";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
it("leaves a deleted project absent through all four read paths", async () => {
  vi.stubEnv("LOOM_HOME", tmpDir("deleted-home"));
  const dir = makeProjectDir(), project = registerProject(dir, "deleted");
  fs.rmSync(dir, { recursive: true, force: true });
  await modelUsage("a");
  expect(fs.existsSync(dir)).toBe(false);
  await readScoreboard([project]);
  expect(fs.existsSync(dir)).toBe(false);
  await searchSessions("anything", new Map(), null);
  expect(fs.existsSync(dir)).toBe(false);
  const app = express();
  registerOpsRoutes(app, { runtimes: new Map(), auth: { isRootAdmin: () => true } } as never, (() => (_req: unknown, _res: unknown) => {}) as never, {} as never);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address() as { port: number };
    const response = await fetch(`http://127.0.0.1:${address.port}/metrics`);
    expect(response.status).toBe(200);
    expect(fs.existsSync(dir)).toBe(false);
  } finally { await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
});

it("reuses live logs, caches daily usage, and invalidates on terminal events", async () => {
  vi.stubEnv("LOOM_HOME", tmpDir("usage-home"));
  const projects = [registerProject(makeProjectDir(), "a"), registerProject(makeProjectDir(), "b")];
  const logs = await Promise.all(projects.map(p => EventLog.open(path.join(p.dir, ".loom"))));
  const live = new Map(projects.map((p, i) => [p.id, { log: logs[i]! }]));
  const opened = vi.spyOn(EventLog, "open"), reads = logs.map(l => vi.spyOn(l, "list"));
  try {
    expect((await modelUsage("example-model", Date.now(), live)).tokens).toBe(0);
    await modelUsage("example-model", Date.now(), live);
    expect(reads.map(r => r.mock.calls.length)).toEqual([1, 1]);
    logs[0]!.append({ kind: "run_complete", payload: { model: "example-model", inputTokens: 7, outputTokens: 3 } });
    expect((await modelUsage("example-model", Date.now(), live)).tokens).toBe(10);
    expect(reads.map(r => r.mock.calls.length)).toEqual([2, 1]);
    logs[1]!.append({ kind: "error", payload: { model: "example-model", inputTokens: 2 } });
    expect((await modelUsage("example-model", Date.now(), live)).tokens).toBe(12);
    expect(opened).not.toHaveBeenCalled();
  } finally { logs.forEach(l => l.close()); }
});
