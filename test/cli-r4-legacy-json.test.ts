import path from "node:path";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { execFile } from "../src/core/process.js";
import { LoomDaemon } from "../src/daemon/server.js";
import { DaemonClient } from "../src/daemon/client.js";
import { readDaemonConfig } from "../src/core/registry.js";
import { makeProjectDir, tmpDir } from "./helpers.js";
let daemon: LoomDaemon, dir: string;
beforeAll(async () => {
  vi.stubEnv("LOOM_HOME", tmpDir("r4-legacy-json")); vi.stubEnv("LOOM_NO_NOTIFY", "1");
  daemon = new LoomDaemon({ host: "127.0.0.1", port: 0 }); await daemon.listen();
  const client = new DaemonClient(readDaemonConfig()!); dir = makeProjectDir(); const id = (await client.addProject(dir)).project.id;
  await client.remember(id, "fact", "Run the local fixture tests.");
});
afterAll(async () => { await daemon?.close(); vi.unstubAllEnvs(); });
it.each([["stats"], ["queue"], ["brain:search", "fixture"], ["brain:list"], ["digest"], ["clients"], ["version"], ["budgets"]])("%s preserves text and adds one JSON object", async (...args) => {
  const text = await cli(args); expect(text.trim()).not.toMatch(/^[{[]/);
  const json = await cli([...args, "--json"]); expect(json.trim().split("\n")).toHaveLength(1);
  expect(JSON.parse(json)).toBeTypeOf("object"); expect(Array.isArray(JSON.parse(json))).toBe(false);
});
function cli(args: string[]) {
  return new Promise<string>((resolve, reject) => execFile(process.execPath, ["--import", import.meta.resolve("tsx"), path.resolve("src/cli/index.ts"), ...args], { cwd: dir, env: { ...process.env, NO_COLOR: "1" }, timeout: 20_000 }, (error, out, err) => error ? reject(new Error(String(err))) : resolve(String(out))));
}
