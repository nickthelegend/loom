import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { LoomDaemon } from "../src/daemon/server.js";
import { readDaemonConfig, registerProject } from "../src/core/registry.js";
import { logbook } from "../src/core/logbook.js";
import { HubError } from "../src/core/team-hub.js";
import { HttpError, requestError } from "../src/daemon/http-error.js";
import { makeProjectDir, tmpDir } from "./helpers.js";

let daemon: LoomDaemon, base: string, headers: Record<string, string>, project: string;
beforeAll(async () => {
  process.env.LOOM_HOME = tmpDir("api-error-home");
  process.env.LOOM_NO_NOTIFY = "1";
  project = registerProject(makeProjectDir(), "errors").id;
  daemon = new LoomDaemon({ host: "127.0.0.1", port: 0 });
  await daemon.listen();
  const cfg = readDaemonConfig()!;
  base = `http://127.0.0.1:${cfg.port}`;
  headers = { authorization: `Bearer ${cfg.adminToken}`, "content-type": "application/json" };
});
afterAll(async () => { await daemon?.close(); });

it.each([
  ["GET", "/api/projects/nope", undefined, 404, 'unknown project "nope"'],
  ["POST", "/api/projects/nope/messages", { text: "hello", agentId: "plannerbot" }, 404, 'unknown project "nope"'],
  ["GET", "/api/projects/nope/chats", undefined, 404, 'unknown project "nope"'],
  ["POST", "messages", { text: "hello", agentId: "nope" }, 400, 'unknown agent "nope"'],
  ["POST", "messages", { text: "hello", chat: "nope" }, 400, 'unknown chat "nope"'],
  ["POST", "handoff", { to: "nope" }, 400, 'unknown agent "nope"'],
])("returns the expected status without a logbook error for %s %s", async (method, route, body, status, message) => {
  const error = vi.spyOn(logbook, "error");
  try {
    const response = await fetch(base + (route.startsWith("/") ? route : `/api/projects/${project}/${route}`), { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    expect(response.status).toBe(status);
    const payload = await response.json() as { error: string };
    expect(payload.error).toBe(message);
    expect(error).not.toHaveBeenCalled();
  } finally { error.mockRestore(); }
});

it("maps finishing to conflict, validation to bad request, and leaves internal failures alone", () => {
  expect(requestError(new HttpError(409, "this run is finishing; wait until it finishes"))?.status).toBe(409);
  expect(requestError(new HttpError(400, "Enter a message."))?.status).toBe(400);
  for (const error of [new Error("disk failure"), new Error("invalid internal state"), new Error("expected invariant"),
    new Error('unknown agent kind "x"'), new HubError("not signed in to this hub", 401), new HubError("forbidden", 403), Object.assign(new Error("upstream"), { status: 404 })]) {
    expect(requestError(error)).toBeNull();
  }
});

it.each([{ text: 42 }, { text: "hello", agentId: 42 }])("answers invalid message input with plain 400 text", async body => {
  const error = vi.spyOn(logbook, "error");
  try {
    const response = await fetch(`${base}/api/projects/${project}/messages`, { method: "POST", headers, body: JSON.stringify(body) });
    expect(response.status).toBe(400);
    expect((await response.json() as { error: string }).error).toMatch(/message|agent/);
    expect(error).not.toHaveBeenCalled();
  } finally { error.mockRestore(); }
});

it("returns 409 for a reply while Orchestra is finishing", async () => {
  const rt = await (daemon as unknown as { runtime(id: string): Promise<import("../src/daemon/runtime.js").ProjectRuntime> }).runtime(project);
  const reply = vi.spyOn(rt.orchestra, "reply").mockRejectedValue(new HttpError(409, "this run is finishing; wait until it finishes"));
  const error = vi.spyOn(logbook, "error");
  try {
    const response = await fetch(`${base}/api/projects/${project}/orchestra/finishing/reply`, { method: "POST", headers, body: JSON.stringify({ text: "one more thing" }) });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "this run is finishing; wait until it finishes" });
    const list = vi.spyOn(rt.orchestra, "list").mockReturnValue([{ id: "finishing", status: "running", chat: "main", tasks: [] } as ReturnType<typeof rt.orchestra.list>[number]]);
    try {
      const steer = await fetch(`${base}/api/projects/${project}/chats/main/workspace/steer`, { method: "POST", headers, body: JSON.stringify({ text: "one more thing" }) });
      expect(steer.status).toBe(409);
      expect(await steer.json()).toEqual({ error: "this run is finishing; wait until it finishes" });
    } finally { list.mockRestore(); }
    expect(error).not.toHaveBeenCalled();
  } finally { reply.mockRestore(); error.mockRestore(); }
});

it("returns 404 for an unknown Orchestra run without logging an internal error", async () => {
  const error = vi.spyOn(logbook, "error");
  try {
    const response = await fetch(`${base}/api/projects/${project}/orchestra/nope/reply`, { method: "POST", headers, body: JSON.stringify({ text: "hello" }) });
    expect(response.status).toBe(404);
    expect(error).not.toHaveBeenCalled();
  } finally { error.mockRestore(); }
});

it.each([new Error("finish the current turn before switching chat branches"), new HubError("not signed in to this hub", 401), new HubError("forbidden by the hub", 403)])("keeps domain failures in the logbook and returns their message with 500: %s", async failure => {
  const rt = await (daemon as unknown as { runtime(id: string): Promise<import("../src/daemon/runtime.js").ProjectRuntime> }).runtime(project);
  const list = vi.spyOn(rt.log, "list").mockImplementation(() => { throw failure; });
  const error = vi.spyOn(logbook, "error").mockImplementation(() => {});
  try {
    const response = await fetch(`${base}/api/projects/${project}/events`, { headers });
    expect(response.status).toBe(500);
    const payload = await response.json() as { error: string };
    expect(payload.error).toBe(failure.message);
    expect(error).toHaveBeenCalledWith("api", expect.any(String), failure, project);
  } finally { list.mockRestore(); error.mockRestore(); }
});

it("returns plain 400 text for malformed JSON", async () => {
  const error = vi.spyOn(logbook, "error");
  try {
    const response = await fetch(`${base}/api/projects/${project}/messages`, { method: "POST", headers, body: '{"text":' });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "that request body isn't valid JSON" });
    expect(error).not.toHaveBeenCalled();
  } finally { error.mockRestore(); }
});

it("keeps typed Orchestra conflicts on the R4 retry route", async () => {
  const rt = await (daemon as unknown as { runtime(id: string): Promise<import("../src/daemon/runtime.js").ProjectRuntime> }).runtime(project);
  const retry = vi.spyOn(rt.orchestra, "retryTask").mockRejectedValue(new HttpError(409, "this run is finishing; wait until it finishes"));
  try {
    const response = await fetch(`${base}/api/projects/${project}/r4/retry`, { method: "POST", headers, body: JSON.stringify({ run: "finishing", task: "t1", agent: "echo" }) });
    expect(response.status).toBe(409);
  } finally { retry.mockRestore(); }
});
