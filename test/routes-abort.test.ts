import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { EventLog } from "../src/core/eventlog.js";
import { RouteEngine, type RouteHost } from "../src/core/routes.js";
import { tmpDir } from "./helpers.js";

let log: EventLog;
afterEach(() => { log?.close(); vi.restoreAllMocks(); });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
async function setup() {
  process.env.LOOM_HOME = tmpDir("route-abort-home");
  process.env.LOOM_NO_NOTIFY = "1";
  const dir = tmpDir("route-abort");
  log = await EventLog.open(path.join(dir, ".loom"));
  const host: RouteHost = { projectName: "abort", projectDir: dir, log,
    config: { name: "abort", agents: [{ id: "echo", kind: "echo", role: "executor" }] },
    handoff: vi.fn(async () => ({})), send: vi.fn(async () => {}), interrupt: async () => {},
    isAdapterId: () => true, costTotal: () => 0, turnFacts: async () => ({ files: 0, lines: 0 }) as never };
  const engine = new RouteEngine(host);
  return { engine, host };
}

it("does not start a dynamic step after aborting an in-flight router decision", async () => {
  const { engine, host } = await setup();
  const decision = deferred<{ next: string; reason: string }>();
  const internals = engine as unknown as { decide(): Promise<{ next: string; reason: string }> };
  vi.spyOn(internals, "decide").mockReturnValue(decision.promise);
  const starting = engine.startDynamic("work");
  await engine.abort();
  decision.resolve({ next: "echo", reason: "continue" });
  await starting;
  expect(engine.state()?.status).toBe("aborted");
  expect(log.list({ kinds: ["route_step"] })).toHaveLength(0);
  expect(host.send).not.toHaveBeenCalled();
});

it("does not advance after aborting the next router decision", async () => {
  const { engine, host } = await setup();
  const internals = engine as unknown as { decide(): Promise<{ next: string; reason: string }>; advance(r: NonNullable<ReturnType<RouteEngine["state"]>>): Promise<void> };
  const decide = vi.spyOn(internals, "decide").mockResolvedValue({ next: "echo", reason: "first" });
  await engine.startDynamic("work");
  const gate = deferred<{ next: string; reason: string }>();
  decide.mockReturnValue(gate.promise);
  const advancing = internals.advance(engine.state()!);
  await engine.abort();
  const count = log.list({ kinds: ["route_step"] }).length;
  gate.resolve({ next: "echo", reason: "next" });
  await advancing;
  expect(engine.state()?.status).toBe("aborted");
  expect(log.list({ kinds: ["route_step"] })).toHaveLength(count);
  expect(host.send).toHaveBeenCalledTimes(1);
});

it("does not dispatch after aborting a pending handoff", async () => {
  const { engine, host } = await setup();
  const gate = deferred<{}>();
  vi.mocked(host.handoff).mockReturnValue(gate.promise);
  const starting = engine.start(["echo"], "work");
  await engine.abort();
  gate.resolve({});
  await starting;
  expect(engine.state()?.status).toBe("aborted");
  expect(host.send).not.toHaveBeenCalled();
});

it("does not write a skipped step after aborting a pending condition check", async () => {
  const { engine, host } = await setup();
  await engine.start(["echo", "echo"], "work");
  const gate = deferred<string | null>();
  const internals = engine as unknown as {
    skipReason(): Promise<string | null>;
    advance(r: NonNullable<ReturnType<RouteEngine["state"]>>): Promise<void>;
  };
  vi.spyOn(internals, "skipReason").mockReturnValue(gate.promise);
  const advancing = internals.advance(engine.state()!);
  await engine.abort();
  gate.resolve("skip this step");
  await advancing;
  expect(engine.state()?.status).toBe("aborted");
  expect(log.list({ kinds: ["route_step"] })).toHaveLength(1);
  expect(host.send).toHaveBeenCalledTimes(1);
});
