/**
 * What a new machine still needs — one answer, for the CLI and the app both.
 *
 * `loom doctor` and the onboarding screen ask the same question, so they share
 * a source. The alternative is what this codebase already learned the hard way
 * with agent kinds: two lists that agree until they don't, and a UI confidently
 * telling you something the code stopped believing months ago.
 *
 * Everything here is per-platform because the answers genuinely differ — a
 * Windows firewall prompt and a macOS notification permission are not the same
 * item worded differently.
 */

import { execFile } from "./process.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { GuiChatDriver } from "../adapters/bridges/gui-chat.js";
import { agyBin } from "../adapters/antigravity-cli.js";
import { codexBin } from "../providers/codex/adapter.js";
import { profileFor } from "../adapters/bridges/profiles.js";
import { ADES, detectAdes } from "./ades.js";
import { listProviders } from "./providers.js";

export type Platform = "darwin" | "win32" | "linux";

export function platform(): Platform {
  return process.platform === "darwin" ? "darwin" : process.platform === "win32" ? "win32" : "linux";
}

export interface AgentStatus {
  kind: string;
  label: string;
  found: boolean;
  /** How to get it, when it's missing. */
  install: string;
  /**
   * Is it actually signed in?
   *
   * `null` when we couldn't tell in the time we were willing to wait — an
   * honest "don't know", not a cheerful yes.
   */
  authed: boolean | null;
  /** What the tool said, when it said no. */
  authDetail?: string;
  /** The command that fixes it. */
  auth: string;
}

export interface BridgeStatus {
  kind: string;
  label: string;
  port: number;
  /** Something is answering the debugger. */
  reachable: boolean;
  /** ...and it has a chat we could actually type into. */
  driveable: boolean;
  /** Why not, in words worth showing a person. */
  reason?: string;
  /** How to start it with a debugger, on this OS. */
  launch: string;
}

export interface PermissionItem {
  title: string;
  why: string;
  how: string;
  /** True when Loom deliberately does NOT want this, despite expectations. */
  refused?: boolean;
}

export interface SetupReport {
  platform: Platform;
  node: { version: string; ok: boolean; needed: string };
  agents: AgentStatus[];
  bridges: BridgeStatus[];
  permissions: PermissionItem[];
  /** Nothing to drive: the one state that makes Loom useless. */
  ready: boolean;
}

/** Fixed argv only; shared by the hints and the owner-only installer.
 * Package sources: developers.openai.com/codex/cli, code.claude.com/docs/en/setup,
 * opencode.ai/docs, docs.x.ai/build/enterprise. No request can supply argv.
 */
export const AGENT_INSTALLS = {
  "claude-code": { command: "npm", args: ["i", "-g", "@anthropic-ai/claude-code"], bin: "claude" },
  codex: { command: "npm", args: ["i", "-g", "@openai/codex"], bin: "codex" },
  opencode: { command: "npm", args: ["i", "-g", "opencode-ai"], bin: "opencode" },
  // Grok ships as a native binary with its own installer (docs.x.ai), not an npm package: no one-click install.
} as const;
export type InstallKind = keyof typeof AGENT_INSTALLS;

const INSTALL: Record<string, string> = {
  ...Object.fromEntries(Object.entries(AGENT_INSTALLS).map(([kind, spec]) => [kind, [spec.command, ...spec.args].join(" ")])),
  "antigravity-cli": "curl -fsSL https://antigravity.google/cli/install.sh | bash",
  "grok-code": "install the grok CLI from docs.x.ai",
  // Nothing to install for this one — what it needs is a provider with a key.
  model: "loom providers:set openrouter --key <your key>",
};

const AUTH: Record<string, string> = {
  "claude-code": "run `claude`, then /login",
  codex: "codex login",
  opencode: "opencode auth login",
  "grok-code": "run `grok` once and sign in",
  model: "loom providers:set <provider> --key <your key>",
  "antigravity-cli": "run `agy` once and sign in with Google",
};

/**
 * Ask each tool whether it's actually signed in.
 *
 * I claimed this was impossible earlier in the day — that installed and
 * authenticated look identical from out here — and then watched a whole
 * afternoon go into "claude is installed" while `claude` answered "Not logged
 * in · Please run /login" to anyone who asked. It isn't impossible. It just
 * needs asking the right question.
 *
 * Every probe here is free and offline-ish:
 *   codex     — `login status` reports without touching a model
 *   opencode  — `auth list` reads its own credentials file
 *   claude    — `auth status --json` reports without starting a model turn.
 *   grok      — no status command; its ~/.grok/auth.json session is read
 *               (shape only) instead.
 */
export async function probeAuth(kind: string, env: NodeJS.ProcessEnv = {}): Promise<{ authed: boolean | null; detail?: string }> {
  const run = (cmd: string, args: string[], ms: number): Promise<{ code: number | null; out: string }> =>
    new Promise((resolve) => {
      let done = false;
      const child = execFile(cmd, args, { timeout: ms, env: { ...process.env, ...env } }, (err, stdout, stderr) => {
        if (done) return;
        done = true;
        resolve({ code: err ? (typeof err.code === "number" ? err.code : null) : 0, out: `${stdout}${stderr}` });
      });
      child.stdin?.end();
      child.on("error", () => {
        if (!done) {
          done = true;
          resolve({ code: null, out: "" });
        }
      });
      setTimeout(() => {
        if (!done) {
          done = true;
          try {
            child.kill("SIGKILL");
          } catch {
            /* gone */
          }
          resolve({ code: null, out: "" });
        }
      }, ms + 200).unref?.();
    });

  try {
    if (kind === "codex") {
      const bin = codexBin();
      if (!bin) return { authed: null };
      const { out } = await run(bin, ["login", "status"], 6000);
      // "Not logged in" contains "logged in": the refusal is checked first
      if (/not logged in|no auth/i.test(out)) return { authed: false, detail: out.trim().slice(0, 60) };
      const how = /logged in using (chatgpt|an api key)/i.exec(out)?.[1];
      if (/logged in/i.test(out)) return { authed: true, ...(how ? { detail: /chatgpt/i.test(how) ? "ChatGPT account" : "API key" } : {}) };
      return { authed: null };
    }
    if (kind === "opencode") {
      const { out } = await run("opencode", ["auth", "list"], 8000);
      // its list marks each stored credential with a bullet
      return /●/.test(out) ? { authed: true } : { authed: null };
    }
    if (kind === "claude-code") {
      const { code, out } = await run("claude", ["auth", "status", "--json"], 6000);
      try {
        const status = JSON.parse(out) as { loggedIn?: boolean };
        if (typeof status.loggedIn === "boolean") return { authed: status.loggedIn };
      } catch { /* older CLIs may not support auth status */ }
      if (/not logged in|please run \/login|invalid api key/i.test(out)) return { authed: false };
      return { authed: code === 0 && /logged in/i.test(out) ? true : null };
    }

    if (kind === "grok-code") {
      // A custom home must not inherit the default account's credential-file verdict.
      if (env.GROK_HOME) return { authed: null };
      // grok has no status command, but it keeps its session in ~/.grok/auth.json:
      // an entry with a refresh token is a session it can renew on its own. Only
      // the shape is read — no token leaves the file.
      const file = path.join(os.homedir(), ".grok", "auth.json");
      if (!fs.existsSync(file)) return { authed: false, detail: "no grok session on this machine" };
      return grokAuth(JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, GrokEntry>);
    }
    if (kind === "demo") return { authed: true, detail: "scripted, offline, free" };
    if (kind === "model") {
      // There is nothing to log in to: a model agent is usable when some
      // provider on this machine has a key. Saying "couldn't confirm it's
      // signed in" about an HTTP endpoint — and then printing a blank command
      // to fix it — is two kinds of wrong in one row.
      const ready = listProviders().filter((p) => p.configured);
      if (!ready.length) return { authed: false, detail: "no provider has a key yet" };
      return { authed: true, detail: `${ready.map((p) => p.id).join(", ")} configured` };
    }
    if (kind === "antigravity-cli") {
      // agy has no status command. Listing models needs the account, so a signed-
      // out CLI can't and says so; a signed-in one prints the catalog cheaply.
      const bin = agyBin();
      if (!bin) return { authed: null };
      // `agy models` takes ~4s idle, so 6s was flaky on a busy machine (found by e2e).
      const { out } = await run(bin, ["models"], 15000);
      if (/sign in|log ?in|not authenticated|unauthenticated|please authenticate/i.test(out)) {
        return { authed: false, detail: "the CLI says: not signed in" };
      }
      if (/gemini-|claude-|gpt-/i.test(out)) return { authed: true };
      // No verdict in time: its stored OAuth token is the next best evidence.
      const tokenFile = path.join(os.homedir(), ".gemini", "antigravity-cli", "antigravity-oauth-token");
      if (fs.existsSync(tokenFile) && fs.statSync(tokenFile).size > 0) return { authed: true };
      return { authed: null };
    }
  } catch {
    /* fall through to unknown */
  }
  return { authed: null };
}

/**
 * The permissions Loom actually needs, and the ones it pointedly doesn't.
 *
 * The refusals are listed on purpose. People expect a tool that drives other
 * apps to demand Accessibility, and something that asks for it while claiming
 * to be Loom is worth being suspicious of. Loom talks to a debugging port; it
 * never pretends to be a mouse, so it never needs control of your machine.
 */
function permissionsFor(p: Platform): PermissionItem[] {
  const shared: PermissionItem[] = [
    {
      title: "Accessibility / Screen Recording / Automation",
      why: "Loom drives GUI agents through their debug port, not by faking clicks",
      how: "Not needed — don't grant it. If something asks for this in Loom's name, it isn't Loom.",
      refused: true,
    },
  ];

  if (p === "darwin") {
    return [
      {
        title: "Notifications",
        why: "so you hear when an agent needs you and you're in another window",
        how: "Allowed on first ask · System Settings → Notifications → Loom",
      },
      {
        title: "Opening an unsigned app",
        why: "Loom.app isn't notarized yet, so Gatekeeper blocks a double-click",
        how: "Right-click the app → Open, once. Double-clicking gives a dead end.",
      },
      {
        title: "Local Network",
        why: "your phone reaching the daemon over the LAN",
        how: "Prompted on first connection · System Settings → Privacy & Security → Local Network",
      },
      {
        title: "Run at login",
        why: "the daemon survives closing the window, but not a reboot",
        how: "System Settings → General → Login Items → + → Loom",
      },
      ...shared,
    ];
  }
  if (p === "win32") {
    return [
      {
        title: "Firewall — private networks",
        why: "your phone reaching the daemon; without it the tailnet can't connect",
        how: "Windows Defender prompts on first `loom up` — tick Private, leave Public off",
      },
      {
        title: "SmartScreen",
        why: "the installer isn't signed yet",
        how: "More info → Run anyway",
      },
      {
        title: "Notifications",
        why: "so you hear when an agent needs you",
        how: "Settings → System → Notifications → Loom",
      },
      {
        title: "Run at login",
        why: "the daemon survives closing the window, but not a reboot",
        how: "Win+R → shell:startup → put a shortcut to Loom in there",
      },
      ...shared,
    ];
  }
  return [
    {
      title: "Notifications",
      why: "so you hear when an agent needs you",
      how: "your desktop's notification settings — Loom uses libnotify",
    },
    {
      title: "Run at login",
      why: "the daemon survives closing the window, but not a reboot",
      how: "a user systemd unit running `loom up`",
    },
    ...shared,
  ];
}

/** Is this Node new enough for the event log to be real? */
type Auth = { authed: boolean | null; detail?: string };
const authCache = new Map<string, { at: number; value?: Auth; pending?: Promise<void> }>();
/**
 * One agent kind's sign-in, without waiting: the last answer (undefined until the first probe lands),
 * refreshed in the background once it's a minute old. A project's status is polled often, and a
 * probe spawns the CLI — it must never sit in that path (#251).
 */
export function knownAuth(kind: string, ttlMs = 60_000, env: NodeJS.ProcessEnv = {}): Auth | undefined {
  const key = JSON.stringify([kind, env]);
  const hit = authCache.get(key) ?? { at: 0 };
  if (!hit.pending && Date.now() - hit.at >= ttlMs) {
    hit.pending = probeAuth(kind, env).catch((): Auth => ({ authed: null }))
      .then((value) => { hit.value = value; hit.at = Date.now(); hit.pending = undefined; });
    authCache.set(key, hit);
  }
  return hit.value;
}

/** What to run to sign a kind in. */
export function signInCommand(kind: string): string { return AUTH[kind] ?? ""; }

export function nodeOk(version = process.versions.node): boolean {
  const [major, minor] = version.split(".").map(Number);
  return (major ?? 0) > 22 || ((major ?? 0) === 22 && (minor ?? 0) >= 5);
}

interface GrokEntry { refresh_token?: string; key?: string; expires_at?: string }

/** How long past its expiry a grok session can sit unrefreshed and still be one it renews (a used session is rewritten with a new expiry). */
const GROK_STALE_MS = 3 * 24 * 60 * 60_000;

/**
 * Is there a grok session it can use? A refresh token alone isn't enough: a
 * session expired weeks ago and never rewritten is one grok no longer renews —
 * it answers "Not signed in" while the file still holds a token (#274).
 */
export function grokAuth(entries: Record<string, GrokEntry>, now = Date.now()): { authed: boolean; detail?: string } {
  const all = Object.values(entries).filter((e) => e && typeof e === "object");
  const usable = all.filter((e) => (typeof e.refresh_token === "string" && e.refresh_token.length > 0) || (typeof e.key === "string" && e.key.length > 0));
  if (!usable.length) return { authed: false, detail: "grok's auth file has no session" };
  const fresh = usable.filter((e) => {
    const exp = e.expires_at ? Date.parse(e.expires_at) : NaN;
    return !Number.isFinite(exp) || exp + GROK_STALE_MS > now;
  });
  if (fresh.length) return { authed: true };
  const latest = Math.max(...usable.map((e) => Date.parse(e.expires_at!)));
  return { authed: false, detail: `grok's session expired ${new Date(latest).toISOString().slice(0, 10)} and hasn't renewed` };
}

export async function setupAgents(): Promise<AgentStatus[]> {
  const p = platform();
  const available = await detectAdes();

  const agents: AgentStatus[] = await Promise.all(
    ADES.filter((a) => a.tier === "adapter").map(async (a) => {
      const found = Boolean(available[a.kind]);
      const auth = found ? await probeAuth(a.kind) : { authed: null as boolean | null };
      return {
        kind: a.kind,
        label: a.label,
        found,
        install: p === "win32" && a.kind === "antigravity-cli" ? "irm https://antigravity.google/cli/install.ps1 | iex"
          : INSTALL[a.kind] ?? "",
        authed: auth.authed,
        ...(auth.detail ? { authDetail: auth.detail } : {}),
        auth: AUTH[a.kind] ?? "",
      };
    }),
  );

  return agents;
}

export async function setupReport(): Promise<SetupReport> {
  const p = platform();
  const agents = await setupAgents();

  // Bridges are probed live: "installed" says nothing useful about an app whose
  // debugger has to be asked for at launch.
  const bridges: BridgeStatus[] = await Promise.all(
    ADES.filter((a) => a.tier === "bridge").map(async (a) => {
      const profile = profileFor(a.kind);
      const driver = new GuiChatDriver(profile.name, {}, a.kind);
      const reachable = await driver.reachable().catch(() => false);
      const drive = reachable ? await driver.driveable() : { ok: false as const, reason: undefined };
      return {
        kind: a.kind,
        label: profile.name,
        port: profile.defaultPort,
        reachable,
        driveable: drive.ok,
        ...(drive.ok ? {} : { reason: drive.reason ?? "not running" }),
        launch: profile.launch[p],
      };
    }),
  );

  return {
    platform: p,
    node: { version: process.versions.node, ok: nodeOk(), needed: "22.5" },
    agents,
    bridges,
    permissions: permissionsFor(p),
    // Ready means a turn can actually happen. An installed-but-signed-out
    // roster is not ready, and saying it is was the exact shape of today's
    // wasted afternoon. Unknown counts as ready — don't cry wolf over a probe
    // that timed out.
    // The demo agent is always there and always "signed in"; it lets you try Loom, it doesn't make
    // this machine ready to do real work.
    ready: agents.some((a) => a.kind !== "demo" && a.found && a.authed !== false),
  };
}

/** For the "and this is your machine" line in onboarding. */
export function machineName(): string {
  return os.hostname().replace(/\.local$/, "");
}

export function unsupportedInstallMessage(kind: unknown): string {
  return "Loom can install codex, claude-code or opencode." + (kind === "grok" || kind === "grok-code" ? " Grok Code: install it from docs.x.ai, then run `grok` once to sign in." : "");
}
