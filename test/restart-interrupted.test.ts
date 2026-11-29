import path from "node:path";
import { expect, it } from "vitest";
import { EventLog } from "../src/core/eventlog.js";
import { ProjectRuntime } from "../src/daemon/runtime.js";
import { makeProjectDir, tmpDir } from "./helpers.js";

it("records each dangling chat turn as interrupted once across repeated opens", async () => {
  process.env.LOOM_HOME = tmpDir("restart-home");
  const dir = makeProjectDir({ agents: [{ id: "echo", kind: "echo" }] });
  const log = await EventLog.open(path.join(dir, ".loom"));
  log.append({ kind: "status", agentId: "echo", payload: { state: "turn_started", requestId: "dangling" } });
  log.append({ kind: "status", chat: "finished", agentId: "echo", payload: { state: "turn_started", requestId: "finished" } });
  log.append({ kind: "run_complete", chat: "finished", agentId: "echo", payload: { requestId: "finished" } });
  log.append({ kind: "status", chat: "failed", agentId: "echo", payload: { state: "turn_started", requestId: "failed" } });
  log.append({ kind: "error", chat: "failed", agentId: "echo", payload: { requestId: "failed", message: "failed" } });
  log.close();
  for (let i = 0; i < 2; i++) {
    const rt = await ProjectRuntime.open({ id: "restart", name: "restart", dir });
    try {
      const interruptions = rt.log.list({ kinds: ["status"] }).filter(e => e.payload.state === "interrupted");
      expect(interruptions).toHaveLength(1);
      expect(interruptions[0]).toMatchObject({ chat: "main", agentId: "echo", payload: { reason: "daemon_restarted", requestId: "dangling" } });
    } finally { await rt.close(); }
  }
});

it("bounds recovery to the latest 2000 relevant events on a long-lived project", async () => {
  process.env.LOOM_HOME = tmpDir("restart-tail-home");
  const dir = makeProjectDir({ agents: [] });
  const log = await EventLog.open(path.join(dir, ".loom"));
  log.append({ kind: "status", chat: "old", payload: { state: "turn_started", requestId: "outside-tail" } });
  for (let i = 0; i < 2000; i++) log.append({ kind: "status", payload: { state: "idle" } });
  log.append({ kind: "status", chat: "recent", payload: { state: "turn_started", requestId: "inside-tail" } });
  log.close();
  const rt = await ProjectRuntime.open({ id: "tail", name: "tail", dir });
  try {
    const recovered = rt.log.list({ kinds: ["status"] }).filter(e => e.payload.reason === "daemon_restarted");
    expect(recovered.map(e => e.payload.requestId)).toEqual(["inside-tail"]);
  } finally { await rt.close(); }
});
