import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { logbook } from "../src/core/logbook.js";
import { writeFileAtomic } from "../src/core/atomic-write.js";
import { ensureDaemonConfig, readDaemonConfig, listProjects, readProjectConfig, registerProject, writeProjectConfig, writeProjectState } from "../src/core/registry.js";
import { setProvider, listProviders } from "../src/core/providers.js";
import { writeLimits, readLimits } from "../src/core/turn-gate.js";
import { writeUserDefaults, readUserDefaults } from "../src/core/user-defaults.js";
import { saveRecipe, listRecipes } from "../src/core/recipes.js";
import { createShare, listShares } from "../src/core/shares.js";
import { writeCloudSettings, readCloudSettings } from "../src/daemon/relay.js";
import { writeBridges, readBridges, ChatBridges, type BridgeConfig } from "../src/daemon/chat-bridge.js";
import { NightShift, type ShiftHost } from "../src/daemon/shift.js";
import { reserveProjectDirectory } from "../src/core/project-creation.js";
import type { ProjectRuntime } from "../src/daemon/runtime.js";
import { tmpDir } from "./helpers.js";

let home: string;
beforeEach(() => { home = fs.realpathSync(tmpDir("atomic-home")); vi.stubEnv("LOOM_HOME", home); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it("preserves truncated registry bytes before a mutator saves its fallback", () => {
  fs.writeFileSync(path.join(home, "registry.json"), '{"projects":[');
  registerProject(tmpDir("atomic-project"), "new");
  const backup = fs.readdirSync(home).find(f => f.startsWith("registry.json.corrupt-"));
  expect(backup).toBeDefined();
  expect(fs.readFileSync(path.join(home, backup!), "utf8")).toBe('{"projects":[');
});

it.each([
  ["registry.json", listProjects], ["providers.json", () => listProviders({})], ["limits.json", readLimits], ["defaults.json", readUserDefaults],
  ["recipes.json", listRecipes], ["shares.json", listShares], ["cloud.json", readCloudSettings], ["bridges.json", readBridges],
] as const)("preserves corrupt %s before falling back", (name, read) => {
  fs.writeFileSync(path.join(home, name), '{"unfinished":');
  for (let i = 0; i < 5; i++) read();
  expect(fs.readdirSync(home).filter(f => f.startsWith(`${name}.corrupt-`))).toHaveLength(1);
  const backup = fs.readdirSync(home).find(f => f.startsWith(`${name}.corrupt-`));
  expect(backup).toBeDefined();
  expect(fs.readFileSync(path.join(home, backup!), "utf8")).toBe('{"unfinished":');
});

it.each([
  ["registry.json", () => registerProject(tmpDir("atomic-project"), "new")],
  ["daemon.json", () => ensureDaemonConfig({ host: "127.0.0.1", port: 0 })],
  ["providers.json", () => setProvider("openrouter", { key: "test-only" })],
  ["limits.json", () => writeLimits({ maxTurns: 2 })],
  ["defaults.json", () => writeUserDefaults({ agents: ["echo"] })],
  ["recipes.json", () => saveRecipe({ name: "test", steps: [{ text: "hi", to: "auto" }] })],
  ["shares.json", () => createShare({ projectId: "p", chat: "main", title: "test" })],
  ["cloud.json", () => writeCloudSettings({ enabled: false })],
  ["bridges.json", () => writeBridges({})],
] as const)("fsyncs and renames %s", (name, write) => {
  const sync = vi.spyOn(fs, "fsyncSync"), rename = vi.spyOn(fs, "renameSync");
  write();
  const call = rename.mock.calls.find(c => c[1] === path.join(home, name));
  expect(call).toBeDefined();
  expect(sync).toHaveBeenCalled();
  expect(sync.mock.invocationCallOrder[0]).toBeLessThan(rename.mock.invocationCallOrder[0]!);
});

it("renames project config, state and shift stores", () => {
  const dir = tmpDir("atomic-project"), rename = vi.spyOn(fs, "renameSync");
  writeProjectConfig(dir, { name: "test", agents: [] });
  writeProjectState(dir, {});
  const shift = new NightShift({ dir } as ShiftHost);
  (shift as unknown as { save(): void }).save();
  for (const name of ["config.json", "state.json", "shift.json"]) expect(rename.mock.calls.some(c => c[1] === path.join(dir, ".loom", name))).toBe(true);
});

it("preserves corrupt shift and bridge-thread stores and renames bridge-thread updates", async () => {
  const dir = tmpDir("atomic-project");
  fs.mkdirSync(path.join(dir, ".loom"));
  fs.writeFileSync(path.join(dir, ".loom", "shift.json"), "{");
  new NightShift({ dir } as ShiftHost);
  expect(fs.readdirSync(path.join(dir, ".loom")).some(f => f.startsWith("shift.json.corrupt-"))).toBe(true);
  registerProject(dir, "bridge");
  fs.writeFileSync(path.join(home, "bridges-state.json"), "{");
  const rt = { createChat: () => ({ id: "chat" }), baton: { holder: () => undefined }, config: { agents: [] } } as unknown as ProjectRuntime;
  const bridge = new ChatBridges(async () => rt, () => false);
  const internals = bridge as unknown as { watch(): Promise<void>; incoming(cfg: BridgeConfig, message: unknown): Promise<void> };
  vi.spyOn(internals, "watch").mockResolvedValue();
  const rename = vi.spyOn(fs, "renameSync");
  await internals.incoming({ enabled: true, botToken: "", users: ["u"], channels: [] }, { platform: "slack", channel: "c", thread: "t", user: "u", text: "hello", mentioned: true });
  expect(rename.mock.calls.some(c => c[1] === path.join(home, "bridges-state.json"))).toBe(true);
  expect(fs.readdirSync(home).some(f => f.startsWith("bridges-state.json.corrupt-"))).toBe(true);
});

it("keeps the previous file and removes the temporary file when syncing fails", () => {
  const file = path.join(home, "state.txt");
  fs.writeFileSync(file, "old");
  vi.spyOn(fs, "fsyncSync").mockImplementation(() => { throw new Error("disk full"); });
  expect(() => writeFileAtomic(file, "new")).toThrow("disk full");
  expect(fs.readFileSync(file, "utf8")).toBe("old");
  expect(fs.readdirSync(home)).toEqual(["state.txt"]);
});

it("fills missing daemon credentials once and keeps configured settings", () => {
  fs.writeFileSync(path.join(home, "daemon.json"), JSON.stringify({ host: "localhost", port: 12345 }));
  const first = ensureDaemonConfig({ host: "127.0.0.1", port: 0 });
  expect(first).toMatchObject({ host: "localhost", port: 12345, clients: [] });
  expect(first.adminToken).toMatch(/^[a-f0-9]{64}$/);
  expect(ensureDaemonConfig({ host: "127.0.0.1", port: 0 }).adminToken).toBe(first.adminToken);
  expect(readDaemonConfig()).toEqual(first);
});

it("reserves new projects inside LOOM_HOME when no projects root is configured", () => {
  expect(reserveProjectDirectory("Sandbox Project")).toBe(path.join(home, "projects", "sandbox-project"));
});

it("keeps only three distinct corrupt versions, without overwriting a prior backup", () => {
  const file = path.join(home, "registry.json");
  for (let i = 0; i < 5; i++) {
    fs.writeFileSync(file, `{"version":${i},`);
    listProjects(); listProjects();
    expect(fs.readdirSync(home).filter(f => f.startsWith("registry.json.corrupt-"))).toHaveLength(Math.min(i + 1, 3));
  }
  const backups = fs.readdirSync(home).filter(f => f.startsWith("registry.json.corrupt-"));
  expect(backups.map(f => fs.readFileSync(path.join(home, f), "utf8"))).toContain('{"version":4,');
  const copy = vi.spyOn(fs, "copyFileSync");
  listProjects();
  expect(copy).toHaveBeenCalledWith(file, expect.any(String), fs.constants.COPYFILE_EXCL);
  expect(fs.readdirSync(home).filter(f => f.startsWith("registry.json.corrupt-"))).toEqual(backups);
});

it("preserves a hand-edited project config only once across repeated reads", () => {
  const dir = tmpDir("corrupt-project"), loom = path.join(dir, ".loom");
  fs.mkdirSync(loom);
  fs.writeFileSync(path.join(loom, "config.json"), '{"agents":[],}');
  for (let i = 0; i < 5; i++) readProjectConfig(dir);
  expect(fs.readdirSync(loom).filter(f => f.startsWith("config.json.corrupt-"))).toHaveLength(1);
});

it.each([
  ["registry.json", listProjects], ["providers.json", () => listProviders({})],
  ["limits.json", readLimits], ["cloud.json", readCloudSettings],
] as const)("returns defaults and logs once when %s cannot be backed up, but refuses to overwrite it", (name, read) => {
  const file = path.join(home, name), broken = '{"unfinished":';
  fs.writeFileSync(file, broken);
  const copy = vi.spyOn(fs, "copyFileSync").mockImplementation(() => { throw Object.assign(new Error("disk full"), { code: "ENOSPC" }); });
  const warn = vi.spyOn(logbook, "warn");
  for (let i = 0; i < 5; i++) expect(() => read()).not.toThrow();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(() => writeFileAtomic(file, "{}")).toThrow(/Could not preserve/);
  expect(fs.readFileSync(file, "utf8")).toBe(broken);
  copy.mockRestore();
  writeFileAtomic(file, "{}");
  const backup = fs.readdirSync(home).find(f => f.startsWith(`${name}.corrupt-`))!;
  expect(fs.readFileSync(path.join(home, backup), "utf8")).toBe(broken);
  expect(fs.readFileSync(file, "utf8")).toBe("{}");
});

it.each(["EPERM", "EBUSY", "EACCES"])("retries a transient %s rename failure", code => {
  const file = path.join(home, "state.txt"), rename = fs.renameSync;
  fs.writeFileSync(file, "old");
  let attempts = 0;
  const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (++attempts <= 2) throw Object.assign(new Error("file busy"), { code });
    rename(from, to);
  });
  writeFileAtomic(file, "new");
  expect(spy).toHaveBeenCalledTimes(3);
  expect(fs.readFileSync(file, "utf8")).toBe("new");
  expect(fs.readdirSync(home)).toEqual(["state.txt"]);
});

it("copies over the target only after exhausting the rename retries", () => {
  const file = path.join(home, "state.txt");
  fs.writeFileSync(file, "old");
  const rename = vi.spyOn(fs, "renameSync").mockImplementation(() => { throw Object.assign(new Error("file busy"), { code: "EPERM" }); });
  writeFileAtomic(file, "new");
  expect(rename).toHaveBeenCalledTimes(6);
  expect(fs.readFileSync(file, "utf8")).toBe("new");
  expect(fs.readdirSync(home)).toEqual(["state.txt"]);
});

it("retains a symlink and atomically replaces its target", () => {
  const file = path.join(home, "state.txt"), dest = path.join(home, "actual.txt");
  fs.writeFileSync(dest, "old", { mode: 0o600 });
  fs.symlinkSync(dest, file);
  writeFileAtomic(file, "new");
  expect(fs.lstatSync(file).isSymbolicLink()).toBe(true);
  expect(fs.readFileSync(dest, "utf8")).toBe("new");
  expect(fs.statSync(dest).mode & 0o777).toBe(0o600);
});

it("refuses a direct JSON setter when damaged contents cannot be preserved", () => {
  const file = path.join(home, "defaults.json");
  fs.writeFileSync(file, '{"agents":[');
  vi.spyOn(fs, "copyFileSync").mockImplementation(() => { throw Object.assign(new Error("disk full"), { code: "ENOSPC" }); });
  expect(() => writeUserDefaults({ agents: ["echo"] })).toThrow(/Could not preserve/);
  expect(fs.readFileSync(file, "utf8")).toBe('{"agents":[');
});

it("deduplicates legacy timestamp backups when preserving the same corrupt content", () => {
  const file = path.join(home, "registry.json");
  fs.writeFileSync(file, '{"projects":[');
  for (let i = 0; i < 5; i++) fs.copyFileSync(file, `${file}.corrupt-old-${i}`);
  listProjects();
  const backups = fs.readdirSync(home).filter(f => f.startsWith("registry.json.corrupt-"));
  expect(backups).toHaveLength(1);
  expect(backups[0]).toMatch(/corrupt-[a-f0-9]{8}$/);
});

it("protects corrupt JSON through a symlink whose target has another extension", () => {
  const file = path.join(home, "state.json"), dest = path.join(home, "actual.data");
  fs.writeFileSync(dest, '{"broken":');
  fs.symlinkSync(dest, file);
  vi.spyOn(fs, "copyFileSync").mockImplementation(() => { throw new Error("disk full"); });
  expect(() => writeFileAtomic(file, "{}")).toThrow(/Could not preserve/);
  expect(fs.lstatSync(file).isSymbolicLink()).toBe(true);
  expect(fs.readFileSync(dest, "utf8")).toBe('{"broken":');
});
