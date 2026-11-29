import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { LoomDaemon } from "../src/daemon/server.js";
import { DaemonClient } from "../src/daemon/client.js";
import { readDaemonConfig } from "../src/core/registry.js";
import { makeProjectDir, tmpDir } from "./helpers.js";

let daemon: LoomDaemon, client: DaemonClient, project: string, other: string, admin: string, owner: string;
const request = (route: string, method = "GET", body?: unknown, token = owner) => fetch(client.baseUrl + route, {
  method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
async function pair(options: Record<string, unknown> = {}) {
  const { token } = await (await request("/api/pair/new", "POST", options, admin)).json();
  return (await (await request("/api/pair/claim", "POST", { token, name: "Trust phone" }, admin)).json()).clientToken as string;
}
beforeAll(async () => {
  vi.stubEnv("LOOM_HOME", tmpDir("phone-trust-home")); vi.stubEnv("LOOM_NO_NOTIFY", "1"); vi.stubEnv("LOOM_NO_PUSH", "1");
  daemon = new LoomDaemon({ host: "127.0.0.1", port: 0 }); await daemon.listen();
  client = new DaemonClient(readDaemonConfig()!); admin = readDaemonConfig()!.adminToken;
  project = (await client.addProject(makeProjectDir())).project.id;
  other = (await client.addProject(makeProjectDir())).project.id;
  owner = await pair();
});
afterAll(async () => { await daemon?.close(); vi.unstubAllEnvs(); });

it("returns permanent HTTP failures for removed projects and unknown agents", async () => {
  const missing = await request("/api/projects/phone-trust-missing/messages", "POST", { text: "hello" });
  expect(missing.status).toBe(404); expect(await missing.json()).toEqual({ error: 'unknown project "phone-trust-missing"' });
  for (const receipt of [false, true]) {
    const response = await request(`/api/projects/${project}/messages`, "POST", { text: "hello", agentId: "ghost", ...(receipt ? { handoff: true, deliveryId: "phone-trust-ghost" } : {}) });
    expect(response.status).toBe(400); expect((await response.json()).error).toMatch(/^unknown agent "ghost"/);
  }
});
it.each([false, true])("revokes only the calling device and its push registration (scoped=%s)", async scoped => {
  const token = await pair(scoped ? { projects: [project] } : {});
  const registered = await request("/api/push/register", "POST", { token: "ExponentPushToken[phone-trust]", platform: "android" }, token);
  expect(registered.status).toBe(200);
  const { clientId } = await registered.json();
  const before = await (await request("/api/pair/clients", "GET", undefined, admin)).json();
  expect(before.clients.find((c: { id: string }) => c.id === clientId).push).toBe(true);
  const revoked = await request("/api/pair/self", "DELETE", { clientId: "someone-else" }, token);
  expect(revoked.status).toBe(200); expect(await revoked.json()).toEqual({ revoked: true });
  expect((await request(`/api/projects/${project}`, "GET", undefined, token)).status).toBe(401);
  expect((await request(`/api/projects/${project}`)).status).toBe(200);
  const after = await (await request("/api/pair/clients", "GET", undefined, admin)).json();
  expect(after.clients.some((c: { id: string }) => c.id === clientId)).toBe(false);
});
it("keeps the owner, project-scoped and guest access boundaries", async () => {
  const scoped = await pair({ projects: [project] });
  expect((await request(`/api/projects/${other}/messages`, "POST", { text: "hello" }, scoped)).status).toBe(403);
  const guest = await pair({ guest: { project, chat: "main", role: "reply" } });
  expect((await request("/api/pair/self", "DELETE", undefined, guest)).status).toBe(403);
  expect((await request("/api/pair/self", "DELETE", undefined, admin)).status).toBe(403);
  expect((await request("/api/pair/clients/not-my-device", "DELETE", undefined, scoped)).status).toBe(403);
});
