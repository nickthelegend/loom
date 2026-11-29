/**
 * Loom home (~/.loom) — project registry, daemon config, and per-project
 * .loom/ config/state files.
 *
 * LOOM_HOME env var overrides the home directory (used heavily by tests).
 */
import { validateAgentOptions } from "./model-routing-settings.js";


import { writeFileAtomic, preserveCorrupt } from "./atomic-write.js";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { logbook } from "./logbook.js";
import type {
  AgentConfig,
  AgentRole,
  ChatInfo,
  ProjectConfig,
  ProjectInfo,
  RouteState,
} from "../types.js";

export function loomHome(): string {
  return process.env.LOOM_HOME ?? path.join(os.homedir(), ".loom");
}

export function ensureLoomHome(): string {
  const home = loomHome();
  fs.mkdirSync(home, { recursive: true });
  return home;
}

/**
 * Read a JSON file, or fall back.
 *
 * The fallback is right for a file that isn't there — a project with no
 * state.json has no state, which is a fact rather than a fault. It is very
 * wrong for a file that IS there and is corrupt: `.loom/config.json` with a
 * trailing comma silently became an empty roster, which looks exactly like
 * "my agents disappeared" and gives you nothing to search for.
 *
 * So: missing is quiet, unreadable is loud. Both still return the fallback —
 * refusing to start because one file is damaged helps nobody — but the second
 * one says so in the Console.
 */
function readJson<T>(file: string, fallback: T): T {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return fallback; // not there: nothing to report
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    preserveCorrupt(file);
    return fallback;
  }
}

function writeJson(file: string, value: unknown, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(value, null, 2) + "\n", mode);
}

export function newId(bytes = 6): string {
  return crypto.randomBytes(bytes).toString("hex");
}

// ---------------------------------------------------------------------------
// Registry (~/.loom/registry.json)
// ---------------------------------------------------------------------------

interface RegistryFile {
  projects: ProjectInfo[];
}

function registryFile(): string {
  return path.join(loomHome(), "registry.json");
}

export function listProjects(): ProjectInfo[] {
  return readJson<RegistryFile>(registryFile(), { projects: [] }).projects;
}

/**
 * A directory as the filesystem knows it: absolute, with symlinks resolved.
 *
 * Comparing `path.resolve` strings registered one folder twice whenever it was
 * reached through a symlink — on macOS every temp dir is (/var → /private/var),
 * and a shell's cwd reports the resolved side. Two registry rows then meant two
 * runtimes over ONE .loom/: two engines appending to the same log, each blind
 * to the other's in-memory state. Found by an orchestra run whose reply landed
 * in the twin.
 */
export function canonicalDir(dir: string): string {
  const abs = path.resolve(dir);
  try {
    return fs.realpathSync(abs);
  } catch {
    return abs;
  }
}

export function findProject(idOrDirOrName: string): ProjectInfo | undefined {
  const projects = listProjects();
  const byKey = projects.find((p) => p.id === idOrDirOrName || p.name === idOrDirOrName);
  if (byKey) return byKey;
  const dir = canonicalDir(idOrDirOrName);
  return projects.find((p) => canonicalDir(p.dir) === dir);
}

export function registerProject(dir: string, name: string): ProjectInfo {
  ensureLoomHome();
  const reg = readJson<RegistryFile>(registryFile(), { projects: [] });
  const resolved = path.resolve(dir);
  const canonical = canonicalDir(dir);
  const existing = reg.projects.find((p) => canonicalDir(p.dir) === canonical);
  if (existing) return existing;
  // The signature says string and every caller is typed, but the name usually
  // originates in a JSON file read through an unchecked cast — so "required"
  // is a claim about the code, not about the bytes on disk. A registry row with
  // no name is unfixable from the UI (nothing to click) and leaks into every
  // surface that prints a project. Fall back to the directory, which is what
  // the caller would have chosen anyway.
  const label = String(name ?? "").trim() || path.basename(resolved);
  const info: ProjectInfo = { id: newId(), name: label, dir: resolved };
  reg.projects.push(info);
  writeJson(registryFile(), reg);
  return info;
}

/** Rename a project's label. The id — what tokens and state key on — never moves. */
export function renameProject(id: string, name: string): ProjectInfo | null {
  const reg = readJson<RegistryFile>(registryFile(), { projects: [] });
  const info = reg.projects.find((p) => p.id === id);
  if (!info) return null;
  info.name = name;
  writeJson(registryFile(), reg);
  return info;
}

export function unregisterProject(id: string): void {
  const reg = readJson<RegistryFile>(registryFile(), { projects: [] });
  reg.projects = reg.projects.filter((p) => p.id !== id);
  writeJson(registryFile(), reg);
}

// ---------------------------------------------------------------------------
// Per-project files (<dir>/.loom/…)
// ---------------------------------------------------------------------------

export function projectLoomDir(projectDir: string): string {
  return path.join(projectDir, ".loom");
}

export function readProjectConfig(projectDir: string, opts: { strict?: boolean } = {}): ProjectConfig | null {
  const file = path.join(projectLoomDir(projectDir), "config.json");
  if (!fs.existsSync(file)) return null;
  // A running project must keep its last good config when an edit is incomplete.
  const cfg = opts.strict
    ? JSON.parse(fs.readFileSync(file, "utf8")) as ProjectConfig
    : readJson<ProjectConfig>(file, { name: path.basename(projectDir), agents: [] });
  // An agent's mode lives in options.permissions; `"permissions": "bypass"` on the agent itself is
  // what a person writes by hand, and was silently ignored — codex stayed sandboxed in every
  // orchestra worker (field). Read it as the mode; an explicit options.permissions still wins.
  for (const a of cfg.agents ?? []) {
    const top = (a as { permissions?: unknown }).permissions;
    if ((top === "bypass" || top === "auto" || top === "ask") && !(a.options as { permissions?: unknown } | undefined)?.permissions) {
      a.options = { ...(a.options ?? {}), permissions: top };
    }
  }
  return cfg;
}

/**
 * An agent's picture, as anything may show it: a small PNG, JPEG or WebP data URL and nothing
 * else. The avatar API always checked this; a hand-edited .loom/config.json didn't, and its value
 * went into every client's HTML — `data:image/png;base64,x" onerror="…` ran in Loom's origin.
 */
export const AVATAR_MAX = 120_000;
export function isAvatarDataUrl(v: unknown): v is string {
  return typeof v === "string" && v.length <= AVATAR_MAX && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
}

const AGENT_KEYS = new Set(["id", "kind", "role", "account", "options", "memoryFiles", "enabled", "instructions", "avatar", "permissions"]);
/** Keys an adapter reads from options — someone writing one on the agent itself meant it there. */
const OPTION_KEYS = new Set(["model", "bin", "extraArgs", "baseUrl", "configDir", "env", "effort", "sandbox", "timeoutMs", "startTimeoutMs", "permissionMode", "mode", "args"]);

/**
 * Keys on an agent in .loom/config.json that Loom doesn't read — a typo or a misplaced option
 * otherwise fails silently (a top-level "permissions" did, on 1.2.6). One line per key.
 */
export function agentConfigWarnings(cfg: ProjectConfig): string[] {
  const out: string[] = [];
  for (const a of cfg.agents ?? []) {
    for (const key of Object.keys(a)) {
      if (AGENT_KEYS.has(key)) continue;
      const where = key === "mode" ? "options.permissions" : `options.${key}`;
      out.push(`"${a.id}" has "${key}", which Loom doesn't read` +
        (OPTION_KEYS.has(key) ? ` — put it in ${where}` : ` (known: ${[...AGENT_KEYS].join(", ")})`));
    }
  }
  return out;
}

export function writeProjectConfig(projectDir: string, cfg: ProjectConfig): void {
  for (const a of cfg.agents) if (a.options !== undefined) validateAgentOptions(a.kind, a.options);
  const dir = projectLoomDir(projectDir), file = path.join(dir, "config.json");
  fs.mkdirSync(dir, { recursive: true });
  const temporary = path.join(dir, `.config-${crypto.randomUUID()}.tmp`);
  const fd = fs.openSync(temporary, "wx", fs.existsSync(file) ? fs.statSync(file).mode & 0o777 : 0o600);
  try {
    try { fs.writeFileSync(fd, JSON.stringify(cfg, null, 2) + "\n"); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(temporary, file);
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}

/** Mutable per-project state: baton holder + adapter session state. */
export interface ProjectState {
  chatComposer?: Record<string, import("./chat-composer.js").ChatComposer>;
  holder: string | null;
  holderSince?: number;
  agents: Record<string, Record<string, unknown>>;
  /** Active (or last) multi-hop route. */
  route?: RouteState;
  /**
   * Named conversations. The main chat is implicit — every project has it and
   * it holds everything written before chats existed, so it isn't stored here.
   * Kept in state rather than derived from the log so a chat you just made,
   * and haven't said anything in yet, still exists.
   */
  chats?: ChatInfo[];
  /** Branch fork checkpoints and provider cursors, keyed by chat then branch. */
  branchSources?: Record<string, Record<string, import("./chat-branches.js").BranchSource>>;
  /** Standing guidance for one conversation (main included), sent with every turn in it. */
  chatInstructions?: Record<string, string>;
  /** One-shot history briefing, durable until the moved chat's first dispatch. */
  chatMoveBriefings?: Record<string, string>;
  /** Work-in-progress limits per board column; a column over its limit warns. */
  boardLimits?: Record<string, number>;
  /** Task cards you wrote yourself. See BoardTask. */
  tasks?: BoardTask[];
  /** Per-agent spend budgets in USD/day, set from the Observatory burn-rate panel. */
  budgets?: Record<string, number>;
  /**
   * Agents paused by a firing alert (self-heal). Keyed by agent id; the value
   * records why, when, and who to hand the baton back to once the alert
   * resolves — so the loop can retry the original agent, not just fail over.
   */
  quarantine?: Record<string, { reason: string; since: number; displaced: boolean }>;
  /** Chats brought in from an agent's own history: "<source>:<session id>" → the Loom chat it became. */
  imports?: Record<string, string>;
}

/**
 * A card you made, as opposed to the ones the board derives from live agents
 * and pull requests. Yours, so its column IS its state — dragging one really
 * moves it, unlike a PR card whose truth belongs to GitHub.
 */
export interface BoardTask {
  id: string;
  title: string;
  /** working | needs-you | in-review | ready — the column it lives in. */
  column: string;
  /** Optional agent this is meant for. */
  agent?: string;
  /**
   * Tasks this one cannot start before. A card with an unfinished blocker is
   * refused dispatch — an agent picking up work whose prerequisite isn't done
   * produces work that has to be thrown away, which is worse than waiting.
   */
  blockedBy?: string[];
  /** How much it matters, when you've said. */
  priority?: "high" | "medium" | "low";
  /** When it's due, as a local date: YYYY-MM-DD. */
  due?: string;
  /** A crew card (core/crew.ts): the crew, its goal, where it is, and which teammate holds it. */
  crew?: string;
  goal?: string;
  stage?: string;
  claimedBy?: string;
  createdAt: number;
}

export function readProjectState(projectDir: string): ProjectState {
  return readJson<ProjectState>(path.join(projectLoomDir(projectDir), "state.json"), {
    holder: null,
    agents: {},
  });
}

export function writeProjectState(projectDir: string, state: ProjectState): void {
  writeJson(path.join(projectLoomDir(projectDir), "state.json"), state);
}

/** Namespaced memory file Loom manages for an agent. Never a user file. */
export function memoryFile(projectDir: string, agentId: string): string {
  return path.join(projectLoomDir(projectDir), "memory", `${agentId}.md`);
}

export function writeMemoryFile(projectDir: string, agentId: string, content: string): string {
  const file = memoryFile(projectDir, agentId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

// ---------------------------------------------------------------------------
// Daemon config (~/.loom/daemon.json)
// ---------------------------------------------------------------------------

export interface GuestScope {
  project: string;
  chat: string;
  /** view: read along · reply: also send and stop · approve: also answer tool approvals. */
  role: "view" | "reply" | "approve";
  /** What they're called in the thread. */
  name: string;
  expiresAt: number;
}

export interface PairedClient {
  id: string;
  name: string;
  token: string;
  createdAt: number;
  /**
   * The owner's own window on this machine (Loom Desktop): as able as the
   * admin token — inviting teammates, joining a team, pairing a phone — because
   * only the admin token can mint one and only Desktop, which reads that token
   * from disk, asks for one.
   */
  owner?: boolean;
  /** When this device last made a request (written at most every 10 min). */
  lastSeen?: number;
  /**
   * This device's own Loom Cloud key (base64url), handed over in its pairing
   * link. Revoking the device drops it from the relay's keyring, so a phone
   * you've removed can't read replies meant for the ones you kept.
   */
  relayKey?: string;
  /**
   * A teammate let into one live chat (a "Share live" link) rather than a device of yours: the
   * token reaches that chat and nothing else, as far as its role allows, until it expires.
   * Approach credit: Nuphos's shared sessions (Apache-2.0, © Zeabur Inc.).
   */
  guest?: GuestScope;
  /** Expo push token, when the device registered for notifications. */
  pushToken?: string;
  /** The Android client can present grouped data notifications. */
  pushGroupByProject?: boolean;
  platform?: string;
  /** Which push categories this device wants (questions, approvals, done, goals); absent means all. */
  pushKinds?: string[];
  /**
   * Project ids this token may touch. Absent means all — which keeps every
   * client paired before scoping existed exactly as powerful as it was.
   * Pairing a phone for one project used to hand over the whole daemon.
   */
  projects?: string[];
}

export interface DaemonConfig {
  host: string;
  port: number;
  /** New projects and clones go here; defaults to ~/Loom Projects. */
  projectsRoot?: string;
  /** Refresh existing managed agent skills on daemon start; defaults to true. */
  agentSkills?: { autoUpdate?: boolean };
  /** Hiding the checklist never changes its derived progress. */
  onboarding?: { dismissed: boolean };
  adminToken: string;
  clients: PairedClient[];
  pid?: number;
}

export function daemonConfigFile(): string {
  return path.join(loomHome(), "daemon.json");
}

export function readDaemonConfig(): DaemonConfig | null {
  const file = daemonConfigFile();
  if (!fs.existsSync(file)) return null;
  return readJson<DaemonConfig | null>(file, null);
}

export function writeDaemonConfig(cfg: DaemonConfig): void {
  ensureLoomHome();
  writeJson(daemonConfigFile(), cfg, 0o600);
}

export function ensureDaemonConfig(defaults: { host: string; port: number }): DaemonConfig {
  const existing = readDaemonConfig();
  if (existing) {
    const cfg = { ...existing, host: existing.host ?? defaults.host, port: existing.port ?? defaults.port,
      adminToken: existing.adminToken || crypto.randomBytes(32).toString("hex"), clients: existing.clients ?? [] };
    if (JSON.stringify(cfg) !== JSON.stringify(existing)) writeDaemonConfig(cfg);
    return cfg;
  }
  const cfg: DaemonConfig = {
    host: defaults.host,
    port: defaults.port,
    adminToken: crypto.randomBytes(32).toString("hex"),
    clients: [],
  };
  writeDaemonConfig(cfg);
  return cfg;
}

// buildDefaultRoutes and defaultAgentConfigs live in core/ades.ts now: they are
// answers about ADEs, and asking them here meant registry → ades → an adapter →
// base → registry, a cycle whose module-init order is nobody's friend.
