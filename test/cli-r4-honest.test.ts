import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { execFile } from "../src/core/process.js";
import { LoomDaemon } from "../src/daemon/server.js";
import { DaemonClient } from "../src/daemon/client.js";
import { readDaemonConfig } from "../src/core/registry.js";
import { makeProjectDir, tmpDir } from "./helpers.js";
let daemon: LoomDaemon, dir: string, client: DaemonClient, id: string;
beforeAll(async () => {
  vi.stubEnv("LOOM_HOME", tmpDir("r4-honest")); vi.stubEnv("LOOM_NO_NOTIFY", "1");
  daemon = new LoomDaemon({ host: "127.0.0.1", port: 0 }); await daemon.listen();
  client = new DaemonClient(readDaemonConfig()!); dir = makeProjectDir(); id = (await client.addProject(dir)).project.id;
});
afterAll(async () => { await daemon?.close(); vi.unstubAllEnvs(); });
const cases = [
  { args: ["profiles", "rm", "missing"], route: "/api/profiles/missing", method: "DELETE", message: "no such profile" },
  { args: ["webhooks", "remove", "missing"], route: "/automation/webhooks/missing", method: "DELETE", message: "no such webhook" },
  { args: ["brain:pack", "rm", "missing"], route: "/brain/packs/missing", method: "DELETE", message: "no such memory pack" },
  { args: ["blame", "missing.js"], route: "/review/blame?path=missing.js", method: "GET", message: "no such file" },
];
it.each(cases)("$args returns 404 and exits 1", async row => {
  const response = await fetch(client.baseUrl + (row.route.startsWith("/api/") ? row.route : `/api/projects/${id}${row.route}`), { method: row.method, headers: { authorization: `Bearer ${readDaemonConfig()!.adminToken}` } });
  expect(response.status).toBe(404); expect(await response.json()).toMatchObject({ error: expect.stringContaining(row.message) });
  const result = await cli(row.args); expect(result.code).toBe(1); expect(result.err + result.out).toContain(row.message);
});
it("rejects an unknown agent before reporting a daily budget", async () => {
  const result = await cli(["budget", "missing", "5"]); expect(result.code).toBe(1); expect(result.err).toContain("no such agent"); expect(result.out).not.toContain("capped");
});
function cli(args: string[]) {
  return new Promise<{ code: number; out: string; err: string }>(resolve => {
    execFile(process.execPath, ["--import", import.meta.resolve("tsx"), path.resolve("src/cli/index.ts"), ...args], { cwd: dir, env: { ...process.env, NO_COLOR: "1" }, timeout: 20_000 }, (error, out, err) => resolve({ code: error ? Number(error.code) : 0, out: String(out), err: String(err) }));
  });
}
it("can remove an existing empty saved pack without claiming it is missing", async () => {
  await client.api("POST", `/api/projects/${id}/brain/packs`, { name: "empty-pack" });
  expect(await client.api("DELETE", `/api/projects/${id}/brain/packs/empty-pack`)).toEqual({ removed: 0 });
  await expect(client.api("DELETE", `/api/projects/${id}/brain/packs/empty-pack`)).rejects.toThrow("no such memory pack");
});
