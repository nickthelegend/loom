import { HttpError } from "../daemon/http-error.js";
import { captureTaskFiles } from "./orchestra-r4/results.js";
import { control } from "./orchestra-r4/control.js";
import { TaskChecks } from "./orchestra-r4/check.js";
import { skipDependents, validatePlan, type RunControls, type TaskControls, type PlanTask } from "./orchestra-r4/model.js";
import { predictMerge } from "./worktrees.js";
/**
 * Orchestra — one orchestrator agent, many worker agents, in parallel.
 *
 * A route passes one baton down a line; a subtask fans out but never reports
 * back. Orchestra is the missing shape: an orchestrator agent (any adapter —
 * Claude Code, Codex, Antigravity, Grok, OpenCode) turns a goal into a task
 * graph, Loom runs every ready task at once on whichever worker agents the
 * plan names, each in its own thread and its own git worktree, merges the
 * finished work into one integration branch, and hands the orchestrator the
 * results to review — accept, follow up, spawn more, or finish.
 *
 * Design lineage, credited: the orchestrator/worker split, the "coordinate,
 * never implement" orchestrator rules and the worktree-per-worker isolation
 * follow Agent Orchestrator (github.com/Untrivial-ai/agent-orchestrator,
 * Apache-2.0). Live worker reporting also follows its report coordinator.
 * What differs, on purpose:
 *
 *  - **The orchestrator never needs a shell tool.** AO's orchestrator drives a
 *    CLI (`ao spawn`, `ao send`) from its terminal, which fails for agents that
 *    run sandboxed or can't execute commands headless. Here it answers in a
 *    fenced ```loom block of JSON actions that Loom parses — so ANY agent can
 *    orchestrate, including ones with no tools at all.
 *  - **A real task graph.** Tasks declare `dependsOn`; a task starts only when
 *    its dependencies merged, and it branches from the integration tip so it
 *    sees their work.
 *  - **Mixed fleets.** Each task names its worker; three Codex tasks and two
 *    Antigravity tasks run side by side as separate CLI sessions.
 *
 * Everything is observable: every step is an `orchestra` event in the project
 * log (so the web app, the phone and the CLI all watch the same run), and each
 * task's agent output streams into that task's own chat.
 */

import { validateOrchestraOptions, sendCompletionWebhook, type OrchestraTimelineEvent } from "./orchestra-options.js";
import { writeLoomMcpSession } from "./loom-tools.js";
import type { McpServerConfig } from "../types.js";
import { intakePrBody, recordIntakeRun } from "./intake.js";
import { listAccounts, resolveAgentAccount, type Account } from "./accounts.js";
import { recordOpenedPr } from "./pr-feedback.js";
import { execFile } from "./process.js";
import { SecretScanError } from "./git-safety.js";
import type { SecretFinding } from "./secret-scan.js";
import fs from "node:fs";
import { randomBytes, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { createWorktree } from "./worktrees.js";
import type { TeamPolicy } from "./team-policy.js";

import { loomHome, findProject, readProjectConfig } from "./registry.js";
import { expandSavedFleets, parseAgentSpec } from "./fleets.js";
import { bestFleet, readScoreboard } from "./scoreboard.js";
import { blockedBy, type GoalScope } from "./goal-lanes.js";
import { cutStack, type MergedTask } from "./team-landing.js";
import type { Adapter, AgentConfig, ChatInfo, EventKind, GitDelivery, LoomEvent, SendInput } from "../types.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Names people (and orchestrators) use for an agent kind. */
export const AGENT_ALIASES: Record<string, string> = {
  claude: "claude-code",
  "claude code": "claude-code",
  chatgpt: "codex",
  gpt: "codex",
  openai: "codex",
  antigravity: "antigravity-cli",
  agy: "antigravity-cli",
  gemini: "antigravity-cli",
  grok: "grok-code",
};

/** Model selection is provider-specific; absent fields use the provider's default. */
export interface OrchestraModel {
  model?: string;
  effort?: string;
}

/** Public fleet metadata, keyed by the instance id in OrchestraRun.workers. */
export interface OrchestraWorker extends OrchestraModel {
  id: string;
  kind: string;
  /** Account id and resolved path pinned at expansion; absent on older runs. */
  account?: string;
  configDir?: string;
}

export { parseAgentSpec } from "./fleets.js";

function modelOf(cfg: AgentConfig): OrchestraModel {
  return {
    ...(typeof cfg.options?.model === "string" ? { model: cfg.options.model } : {}),
    ...(typeof cfg.options?.effort === "string" ? { effort: cfg.options.effort } : {}),
  };
}

function workerOf(cfg: AgentConfig): OrchestraWorker {
  return { id: cfg.id, kind: cfg.kind, ...modelOf(cfg), ...(cfg.account ? { account: cfg.account } : {}),
    ...(typeof cfg.options?.configDir === "string" ? { configDir: cfg.options.configDir } : {}) };
}

/** Keep the selection fixed even if the roster changes before a queued task starts. */
function pinModel(cfg: AgentConfig, selection: OrchestraModel): AgentConfig {
  return { ...cfg, options: { ...cfg.options, model: selection.model, effort: selection.effort } };
}

function pinWorker(cfg: AgentConfig, selection: OrchestraWorker): AgentConfig {
  const pinned = pinModel(cfg, selection);
  return { ...pinned, account: selection.account,
    options: { ...pinned.options, ...(selection.configDir ? { configDir: selection.configDir } : {}) } };
}

/** Expand fleet specs without changing the roster. Repeated specs are additional instances. */
export function expandWorkerSpecs(names: string[], resolve: (name: string) => AgentConfig | null, rosterIds: string[] = [], accounts: Account[] = listAccounts()): AgentConfig[] {
  const nextAccount = new Map<string, number>();
  const workers: AgentConfig[] = [];
  for (const name of expandSavedFleets(names)) {
    const spec = parseAgentSpec(name, rosterIds);
    const single = `${spec.agent}${spec.model ? `@${spec.model}` : ""}${spec.effort ? `:${spec.effort}` : ""}`;
    const cfg = resolve(single);
    if (!cfg) throw new Error(`unknown worker agent "${name}"`);
    for (let i = 0; i < spec.count; i++) {
      let id = cfg.id;
      let n = 1;
      while (workers.some((w) => w.id === id)) id = `${cfg.id}#${++n}`;
      const choices = isRemoteWorker(cfg.id) ? [] : accounts.filter(a => a.kind === cfg.kind);
      let worker = { ...cfg, id, options: { ...cfg.options } };
      if (choices.length) {
        const selected = choices.findIndex(a => a.id === cfg.account || a.label === cfg.account || a.configDir === cfg.options?.configDir);
        const offset = nextAccount.get(cfg.kind) ?? Math.max(0, selected);
        const account = choices[offset % choices.length]!;
        // An explicitly named single instance keeps its account; copies share the fleet rotation.
        if (spec.count > 1 || workers.some(w => w.id === cfg.id) || (!cfg.account && cfg.options?.configDir === undefined)) {
          worker = { ...worker, account: account.id, options: { ...worker.options, configDir: account.configDir } };
          nextAccount.set(cfg.kind, offset + 1);
        } else if (selected >= 0) nextAccount.set(cfg.kind, selected + 1);
      }
      workers.push(resolveAgentAccount(worker));
    }
  }
  return workers;
}

export type OrchestraStatus =
  | "starting"
  | "planning" // orchestrator's first turn
  | "running" // workers are running tasks
  | "reviewing" // orchestrator is reading results
  | "waiting_human" // orchestrator asked a question
  | "completed"
  | "failed"
  | "aborted"
  | "moved"; // Phase 5: the goal went to another machine (a runner, or back) — this copy is read-only

export type TaskStatus =
  | "pending" // waiting on dependencies or a free slot
  | "running"
  | "done" // finished and merged into the integration branch
  | "conflict" // finished, but its merge conflicted — needs a follow-up
  | "needs_input" // the worker ended its turn on a question
  | "failed"
  | "cancelled";

/**
 * Why a ready task isn't running yet (Loom Teams, Phase 2). "decide" needs the
 * orchestrator (an overlap without an `overlap` decision, missing `touches`, a
 * disallowed agent); the rest clear on their own and are re-checked.
 */
export interface TaskHold {
  kind: "decide" | "wait" | "zone" | "capacity";
  reason: string;
  /** wait: the teammate goal this task waits on. */
  runId?: string;
  /** zone: the hard zone and who holds it. */
  zone?: string;
  holder?: string;
  since: number;
  checkedAt?: number;
}

/**
 * Worker progress, independent of task status: even "done" waits for the turn and merge.
 * `at` is a server timestamp in milliseconds. GET runs and WS task summaries carry
 * the newest 20 reports in arrival order; lastReport is null until the first report.
 */
export interface OrchestraReport {
  at: number;
  kind: "checkpoint" | "needs_input" | "stuck" | "done";
  text: string;
}

const WORKER_REPORT_BLOCK = /```loom-report[^\S\r\n]*\r?\n(checkpoint|needs_input|stuck|done):([^]*?)\r?\n```/g;

export function parseWorkerReports(text: string): Omit<OrchestraReport, "at">[] {
  const reports: Omit<OrchestraReport, "at">[] = [];
  for (const match of text.matchAll(WORKER_REPORT_BLOCK)) {
    const kind = match[1] as OrchestraReport["kind"];
    const body = match[2]!.trim();
    if ((body || kind === "done") && body.length <= 4000) reports.push({ kind, text: body });
  }
  return reports;
}

export interface OrchestraTask extends OrchestraModel, TaskControls {
  id: string;
  /** Missing on 2.1/2.2 tasks, which were created by the orchestrator. */
  origin?: "human" | "orchestrator";
  title: string;
  prompt: string;
  /** Fleet instance id that runs it; model/effort are pinned when the task is planned. */
  agent: string;
  /** Adapter kind actually used. */
  kind: string;
  dependsOn: string[];
  /** File globs the orchestrator declared this task will touch (D9). */
  touches?: string[];
  /** The orchestrator's answer to a teammate overlap (D29): wait:<goal> | narrow | proceed:<reason>. */
  overlap?: string;
  /** The orchestrator's estimate for a long task, in minutes: each of its turns may run this long. */
  timeoutMin?: number;
  /** Set while the task waits on something other than its own dependencies. */
  hold?: TaskHold;
  status: TaskStatus;
  /** The chat (thread) this task's output streams into. */
  chat: string;
  branch?: string;
  dir?: string;
  attempts: number;
  /** Follow-up messages queued by the orchestrator, run after the current turn. */
  queued: string[];
  lastProgressAt?: number;
  stalledAt?: number;
  reports?: OrchestraReport[];
  lastReport?: OrchestraReport | null;
  result?: string;
  files?: string[];
  /** Counts already integrated, so retrying a conflict does not count the same edits twice. */
  mergedDiffStat?: { insertions: number; deletions: number };
  /** Changes by this task. Binary files count as files, with zero lines. */
  diffStat?: { files: number; insertions: number; deletions: number };
  /** A blocked commit/merge may leave the integration diff empty; retain its findings. */
  secrets?: SecretFinding[];
  error?: string;
  costUsd?: number;
  /** The integration branch's merge commit for this task, and the lines it changed (stacks, D59). */
  mergeCommit?: string;
  lines?: number;
  startedAt?: number;
  finishedAt?: number;
  /** Set once the orchestrator has been shown this outcome. */
  reported?: boolean;
}

export interface OrchestraRun extends RunControls {
  id: string;
  goal: string;
  orchestrator: { agent: string; kind: string } & OrchestraModel;
  /** Instance ids the orchestrator may assign work to; retained for older clients. */
  workers: string[];
  /**
   * Resolved model/effort per worker, in workers order. GET/list/start responses
   * and the started event include this. Missing only on runs saved before fleets.
   * A missing model/effort means the provider default, not an inferred model.
   */
  workerDetails?: OrchestraWorker[];
  status: OrchestraStatus;
  /** The thread the orchestrator answers in. */
  chat: string;
  /**
   * True when `chat` is a thread that already existed and will outlive the
   * run \u2014 you orchestrated from Main and the orchestrator answered there.
   * The difference matters after the run ends: a thread the run made belongs
   * to it forever, and Main goes back to being Main.
   */
  inPlace?: boolean;
  baseBranch: string | null;
  baseCommit: string;
  branch: string; // integration branch
  dir: string; // integration worktree
  tasks: OrchestraTask[];
  round: number;
  maxRounds: number;
  maxParallel: number;
  kindLimits?: Record<string, number>;
  stallMinutes?: number;
  planOnly?: boolean;
  planApprovedAt?: number;
  timeline?: OrchestraTimelineEvent[];
  webhookUrl?: string;
  webhookDelivery?: { at: number; state: "pending" | "sent" | "failed"; error?: string };
  summary?: string;
  question?: string;
  error?: string;
  /** Set when the integration branch was merged back into the project. */
  applied?: { at: number; into: string; task?: string };
  /**
   * Plan mode: the plan is written as markdown specs under plans/<run>/ on the
   * integration branch — PLAN.md plus one self-contained file per task — so
   * any agent (or teammate) can read, resume or re-run it. See writePlan.
   */
  plan?: boolean;
  /** What the project's git delivery policy did with the finished run. */
  delivered?: { mode: GitDelivery; into?: string; pushed?: string; prUrl?: string; at: number };
  deliveryError?: string;
  /** Team facts for the orchestrator's next review: predicted conflicts, drift (D33, D34). */
  notes?: string[];
  /** Phase 4: the goal's PR on its way to main — checks, fixes, review, landing. */
  landing?: LandingState;
  /** An adopted goal (D63): this run fixes a teammate's PR, starting from and pushing to its branch. */
  from?: { branch: string; pr: number; url: string; ownerRunId?: string; owner?: string };
  /** This goal's spending cap in USD (D64), raised each time a human says continue. */
  budgetUsd?: number;
  /** So the 80% word is said once, not once a turn. */
  budgetWarned?: boolean;
  budgetPaused?: boolean;
  /** Phase 5: set while the goal is being handed to another machine; nothing new starts. */
  moving?: boolean;
  /** Where the goal went (D75). */
  movedTo?: { where: string; at: number };
  /**
   * Set when Loom itself stopped the run (a restart or shutdown), not you:
   * which tasks were in flight, so Resume can pick exactly those back up in
   * the worktrees they left.
   */
  interrupted?: { at: number; tasks: string[]; phase: OrchestraStatus };
  /** A race (see OrchestraStartOptions.race); applied.task names the entrant you picked. */
  race?: boolean;
  /** An Ask several comparison, using race tasks and the same pick/apply lifecycle. */
  compare?: boolean;
  costUsd: number;
  createdAt: number;
  updatedAt: number;
}

/**
 * A goal PR's journey to main (Loom Teams, Phase 4 — D52–D63). Kept on the
 * run so it survives restarts and shows wherever the run does.
 */
export interface LandingState {
  pr: number;
  url: string;
  /** "queued": Land was clicked, and another goal holds a lane this one needs (Phase 6, D82). */
  state: "open" | "pending" | "green" | "failing" | "fixing" | "needs_human" | "queued" | "landing" | "merged" | "closed";
  headSha?: string;
  /** Fix attempts spent (D55: checks and high review findings share them). */
  fixAttempts: number;
  /** `${sha}:${check}` already rerun once (D53). */
  reruns: string[];
  /** Checks that failed, then passed on rerun. */
  flaky: string[];
  checks?: { failing: string[]; pending: string[]; passing: number };
  reviews: number;
  reviewedSha?: string;
  review?: { state: "success" | "failure" | "skipped"; reviewer: string | null; high: number; findings: number; at: number; overridden?: string; overriddenSha?: string };
  /** Why it waits on a human. */
  reason?: string;
  /** The owner clicked Land: keep going (pushrebase-lite, auto-merge) until merged (D56). */
  landRequested?: boolean;
  /** One agent attempt at a conflict with fresh main (D58). */
  conflictTried?: boolean;
  /** A teammate holds this goal right now (D63). */
  adoptedBy?: string;
  /** An adopted goal, handed back to its owner. */
  returned?: boolean;
  /** The PR head when it started waiting on a human: it keeps waiting until that changes. */
  needsHumanSha?: string;
  /** The commit the PR merged as (deploy alerts, D72). */
  mergeSha?: string;
  /** Actions minutes the goal's branch used, recorded when it lands (§10). */
  ciMinutes?: number;
  /** Stacked delivery (D59): the PRs bottom-up; the last is this goal's own branch. */
  stack?: Array<{ pr: number; url: string; branch: string; base: string; state?: string }>;
  // ── Phase 6: the landing train (D79–D82), when the repo has no merge queue ──
  /** Land goes through the train: Loom merges it when its lanes' turn comes. */
  train?: boolean;
  /** The lanes it needs (path scopes from `landing.lanes`; "main" when none match). */
  lanes?: string[];
  /** It holds its lanes' slots right now: its turn. */
  slot?: boolean;
  /** The PR head this turn pushed (fresh base merged in), and when. */
  turnSha?: string;
  turnAt?: number;
  updatedAt: number;
}

/** How much of a goal's budget may go before it says something. */
export const BUDGET_WARN_AT = 0.8;

export interface OrchestraStartOptions extends RunControls {
  savedTasks?: PlanTask[];
  savedBase?: string;
  remapTasks?: boolean;
  goal: string;
  /** agent[@model][:effort][x1]; exactly one orchestrator. Defaults to the host's pick. */
  orchestrator?: string;
  /** Fleet rows as agent[@model][:effort][xN] (also ×N), N = 1..100. Defaults to the roster. */
  workers?: string[];
  maxParallel?: number;
  kindLimits?: Record<string, number>;
  stallMinutes?: number;
  planOnly?: boolean;
  webhookUrl?: string;
  maxRounds?: number;
  /** Write the plan as markdown specs other agents can read (plans/<run>/). */
  plan?: boolean;
  /** Adopt (D63): start from a teammate's PR branch and push back to it. */
  from?: OrchestraRun["from"];
  /** Stop this goal when it has spent this much, and say so. */
  maxUsd?: number;
  /**
   * A race: every worker gets the same prompt in its own worktree, nobody
   * plans and nothing merges — you compare what came back and pick one.
   */
  race?: boolean;
  /** A comparison requires 2–8 local entrants from the project's roster and implies race. */
  compare?: boolean;
  /** The paths this goal expects to touch, when the caller already knows. */
  touches?: string[];
  /** false: keep every task on this machine, even with teammates' runners online. */
  team?: boolean;
  /**
   * The thread the goal was given in. The orchestrator answers there instead
   * of in a thread of its own, so orchestrating from Main leaves you in Main.
   * The caller proves the chat exists; an unknown one gets a new thread.
   */
  chat?: string;
}

/** POST /api/projects/:id/compare. Entrants expand using agent[@model][:effort][xN]. */
export interface CompareOptions {
  prompt: string;
  entrants?: string[];
  /** Opt in to the project's 30-day top N (at least five entries each); otherwise use entrants or the roster. */
  best?: number;
  /** Existing composer thread; omitted or unknown creates a run thread. */
  chat?: string;
}

/** What orchestra needs from the project that owns it. */
/**
 * Where a project's orchestra worktrees go: under ~/.loom — unless the project
 * lives on another volume (an external drive), where a sibling folder keeps
 * the gigabytes on the project's own disk rather than the one that's tight
 * (#295). `orchestra.worktreeDir` in .loom/config.json decides outright.
 */
export function orchestraWorktreeRoot(projectDir: string, projectId: string, override?: string): string {
  if (override?.trim()) return path.resolve(projectDir, override.trim(), projectId);
  const home = path.join(loomHome(), "orchestra", projectId);
  try {
    const sameDisk = fs.statSync(projectDir).dev === fs.statSync(loomHome()).dev;
    if (sameDisk) return home;
    return path.join(path.dirname(projectDir), ".loom-worktrees", `${path.basename(projectDir)}-${projectId}`);
  } catch {
    return home;
  }
}

/** Finished runs keep their worktrees this long, then they're removed (the branches stay). */
export const ORCHESTRA_KEEP_DAYS = 7;

export interface OrchestraHost {
  projectId: string;
  projectName: string;
  /** Reachable daemon origin for worker report commands. */
  apiUrl?(): string;
  mcps?(): McpServerConfig[];
  loomTools?(): boolean;
  projectDir: string;
  /** `orchestra.worktreeDir` from the project's config, if set. */
  worktreeDir?(): string | undefined;
  /** Adapter entries of the roster (enabled only). */
  roster(): AgentConfig[];
  /** Kinds installed on this machine but not on the roster, usable as workers. */
  installedKinds(): string[];
  /** Build a fresh adapter instance for `cfg`, working in `dir`. */
  makeAgent(cfg: AgentConfig, dir: string): Adapter;
  append(e: { kind: EventKind; agentId?: string; chat?: string; payload: Record<string, unknown> }): LoomEvent;
  /** agentId pins who answers there — a task thread is its worker's. */
  createChat(title: string, opts?: { agentId?: string }): ChatInfo;
  /** Does this thread exist? Asked before a run is told to answer in one. */
  chatExists?(id: string): boolean;
  assertChatWritable?(id: string): void;
  /** Skills + retrieved memories for a task, or "" — the project brain (and the team's, when shared). */
  /**
   * The memory brief for a task. May be async: with the dense channel on
   * (core/semantic.ts) the query has to be embedded first, which is a
   * millisecond of real work rather than a lookup.
   */
  briefingFor(query: string, agentId: string, files?: string[]): string | Promise<string>;
  memoryForTurn?(query: string, agent: string, chat: string, turn: number): Promise<import("./brain.js").MemoryBriefing>;
  /** Throws when the resolved kind is forbidden, or the agent is over budget or quarantined. */
  gate(agentId: string, kind?: string): void;
  /** Cost/metrics bookkeeping for a worker event. */
  observe(event: LoomEvent): void;
  /** A reply as it's written, for the live view (never logged — see StreamDelta). */
  stream?(f: { agentId: string; chat: string; text: string; reasoning?: boolean }): void;
  /** The project's git delivery policy, read when a run completes. */
  gitDelivery?(): GitDelivery;
  /** The project's own per-goal spend cap, when it sets one (.loom/config.json). */
  goalBudgetUsd?(): number | null;
  /** How many goals may run at once when their paths don't collide (default 1). */
  maxConcurrentGoals?(): number | null;
  /** The GitHub login of the member running this daemon, when on a team (commit trailers). */
  member?(): string | null;
  /** The team coordinator for this project, when it's shared with a team (Phase 2). */
  coordinator?(): OrchestraCoordinator | null;
}

/** What a task's admission decided. */
export type Admission = { go: true; rebase?: boolean; note?: string } | { go: false; hold: TaskHold };

/**
 * Loom Teams, Phase 2 — the team's say over when a task runs (leases, hard
 * zones, waits, capacity, policy) and what it hears back (drift, WIP, landing).
 * Implemented by the daemon's Team Link; absent for solo projects.
 */
export interface OrchestraCoordinator {
  teamPolicy?(): Promise<TeamPolicy | null>;
  release?(runId: string, reason: string): Promise<void>;
  admit(run: OrchestraRun, task: OrchestraTask): Promise<Admission>;
  onEdit?(run: OrchestraRun, task: OrchestraTask, path: string): void;
  onTaskDone?(run: OrchestraRun, task: OrchestraTask): void;
  onRunEnd?(run: OrchestraRun): void;
  /** Policy cap on tasks at once for this member (D38). */
  maxParallel?(): number | null;
  /** The project's own per-goal cap, when it has one (.loom/config.json). */
  goalBudgetUsd?(): number | null;
  /** Protected branches only receive PRs (D38). */
  isProtected?(branch: string): boolean;
  /** Why this member can't start a goal right now (D64: over the daily budget), or null. */
  canStart?(): string | null;
  /** The per-goal budget in USD (D64), or null for none. */
  goalBudgetUsd?(): number | null;
  /** Stacked delivery for big goals (D59). */
  stackMode?(): "auto" | "off";
  /**
   * Team auto-orchestration: the agent kinds teammates' shared runners offer
   * right now. Each becomes a `team:<kind>` worker the orchestrator can assign.
   */
  remoteWorkers?(): Promise<string[]>;
  /**
   * Run one task on a teammate's machine: `base` is the commit it starts from.
   * Resolves with the ref its work was pushed to (on origin), once it's done.
   */
  runRemote?(run: OrchestraRun, task: OrchestraTask, base: string, prompt?: string): Promise<RemoteTaskResult>;
}

/** What a teammate's machine hands back for one task. */
export interface RemoteTaskResult {
  /** A ref on origin holding the task's commits, on top of the base. */
  ref: string;
  summary: string;
  files: string[];
  costUsd?: number;
  /** Whose machine ran it, for the thread. */
  by?: string;
}

/** Why a task that never started was failed: one of its dependencies failed or was cancelled. */
const DEPENDENCY_FAILED = "a dependency failed or was cancelled";

/** A worker on a teammate's machine (team auto-orchestration). */
export const isRemoteWorker = (agent: string): boolean => agent.startsWith("team:");

// ---------------------------------------------------------------------------
// The orchestrator protocol
// ---------------------------------------------------------------------------

export type OrchestraAction =
  | {
      type: "spawn";
      id?: string;
      title: string;
      agent: string;
      /** Optional per-task overrides of the selected worker's model and effort. */
      model?: string;
      effort?: string;
      prompt: string;
      dependsOn?: string[];
      touches?: string[];
      overlap?: string;
      timeoutMin?: number;
    }
  | { type: "send"; task: string; message: string }
  | { type: "cancel"; task: string }
  | { type: "ask"; question: string }
  | { type: "done"; summary: string };

/**
 * Pull the actions out of an orchestrator reply.
 *
 * Accepts the last ```loom fence (the documented form), falling back to the
 * last ```json fence holding an `actions` array, then to a bare object — models
 * drift, and a plan lost to a fence label is a wasted round. Returns null when
 * nothing parses, so the caller can ask again rather than guess.
 */
/**
 * How much of an agent's turn is kept in memory, and why cutting it is delicate.
 *
 * The orchestrator's answer is parsed from this text, and the part that matters
 * — the ```loom block — sits at the END of a reply whose prose can be long. The
 * old cap kept the last 20,000 characters, which on any real plan threw away
 * the OPENING fence while keeping the closing one. The parser then saw an
 * unterminated block, reported that the reply had no actions, and the whole
 * plan was silently discarded (#104). Measured on one real run: seven
 * consecutive plans of 6, 5, 5, 5, 5, 8 and 8 tasks, every one of them parsed
 * perfectly from the logged event and every one destroyed by the cap. The
 * better the orchestrator planned, the more certainly its plan was binned.
 *
 * So two changes. The budget is large enough that no plausible reply reaches
 * it — a turn is bounded by the model's own output limit long before this.
 * And when it IS reached, the cut is made at the start of the last actions
 * block rather than blindly at a character offset, so the payload can never be
 * decapitated by the thing that is meant to be protecting memory.
 */
export const TURN_TEXT_LIMIT = 400_000;

export function capTurnText(text: string, limit = TURN_TEXT_LIMIT): string {
  if (text.length <= limit) return text;
  // Where the parseable payload begins. Keeping from here guarantees the
  // opening fence survives, whatever that costs us in preceding prose.
  const starts = [text.lastIndexOf("```loom"), text.lastIndexOf('{"actions"')].filter((i) => i >= 0);
  const keepFrom = starts.length ? Math.min(...starts) : -1;
  // Only honour it when it actually saves the block: a payload so large it
  // exceeds the budget on its own is already lost, and falling back to the
  // plain tail at least bounds memory rather than keeping everything.
  if (keepFrom >= 0 && text.length - keepFrom <= limit) return text.slice(keepFrom);
  return text.slice(-limit);
}

export function parseOrchestraActions(text: string): OrchestraAction[] | null {
  const fences = [...text.matchAll(/```([a-zA-Z-]*)\s*\n([\s\S]*?)```/g)];
  const candidates: string[] = [];
  for (const f of fences.reverse()) {
    if (f[1] === "loom") candidates.push(f[2]!);
  }
  for (const f of fences) {
    if (f[1] !== "loom" && f[2]!.includes('"actions"')) candidates.push(f[2]!);
  }
  const bare = text.lastIndexOf('{"actions"');
  if (bare >= 0) candidates.push(text.slice(bare));

  for (const raw of candidates) {
    const parsed = tryJson(raw.trim());
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { actions?: unknown }).actions)
        ? (parsed as { actions: unknown[] }).actions
        : null;
    if (!list) continue;
    const actions = list.map(normalizeAction).filter((a): a is OrchestraAction => a !== null);
    if (actions.length || list.length === 0) return actions;
  }
  return null;
}

function tryJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    // A bare object followed by prose: cut at the matching close brace.
    let depth = 0;
    let inStr = false;
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (inStr) {
        if (c === "\\") i++;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(raw.slice(0, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function normalizeAction(v: unknown): OrchestraAction | null {
  if (!v || typeof v !== "object") return null;
  const a = v as Record<string, unknown>;
  const type = str(a.type ?? a.action).toLowerCase();
  switch (type) {
    case "spawn":
    case "task":
    case "assign": {
      const prompt = str(a.prompt ?? a.instructions ?? a.task);
      const title = str(a.title ?? a.name) || prompt.slice(0, 60);
      const agent = str(a.agent ?? a.worker);
      if (!prompt || !agent) return null;
      const deps = Array.isArray(a.dependsOn ?? a.depends_on ?? a.after)
        ? ((a.dependsOn ?? a.depends_on ?? a.after) as unknown[]).map(str).filter(Boolean)
        : [];
      const id = str(a.id);
      const touches = Array.isArray(a.touches ?? a.files)
        ? ((a.touches ?? a.files) as unknown[]).map(str).filter(Boolean).slice(0, 50)
        : [];
      const overlapDecision = str(a.overlap);
      const mins = Number(a.timeoutMin ?? a.timeout_min ?? a.minutes);
      return {
        type: "spawn",
        ...(Number.isFinite(mins) && mins > 0 ? { timeoutMin: Math.min(240, Math.max(5, Math.round(mins))) } : {}),
        ...(id ? { id } : {}),
        title,
        agent,
        ...(str(a.model) ? { model: str(a.model) } : {}),
        ...(str(a.effort) ? { effort: str(a.effort) } : {}),
        prompt,
        dependsOn: deps,
        ...(touches.length ? { touches } : {}),
        ...(overlapDecision ? { overlap: overlapDecision } : {}),
      };
    }
    case "send":
    case "followup":
    case "follow_up": {
      const task = str(a.task ?? a.id);
      const message = str(a.message ?? a.prompt);
      return task && message ? { type: "send", task, message } : null;
    }
    case "cancel":
    case "kill": {
      const task = str(a.task ?? a.id);
      return task ? { type: "cancel", task } : null;
    }
    case "ask":
    case "question": {
      const question = str(a.question ?? a.message);
      return question ? { type: "ask", question } : null;
    }
    case "done":
    case "finish":
    case "complete": {
      return { type: "done", summary: str(a.summary ?? a.message) || "Done." };
    }
    default:
      return null;
  }
}

/** The orchestrator's standing instructions, sent with its first turn. */
export function orchestratorBriefing(opts: {
  project: string;
  goal: string;
  workers: Array<OrchestraWorker & { role?: string }>;
  maxParallel: number;
  branch: string;
  planDir?: string;
}): string {
  const roster = opts.workers
    .map((w) => `- "${w.id}" — ${KIND_BLURBS[w.kind] ?? w.kind} — model: ${w.model ?? "provider default"}${w.effort ? `, effort: ${w.effort}` : ""}${isRemoteWorker(w.id) ? " — on a teammate's machine" : w.role && w.role !== w.id ? ` (role: ${w.role})` : ""}`)
    .join("\n");
  const team = opts.workers.some((w) => isRemoteWorker(w.id));
  return [
    `[Loom Orchestra] You are the ORCHESTRATOR for project "${opts.project}".`,
    "Your job is to coordinate, not to implement. Break the goal into concrete, independently",
    "verifiable tasks and assign each to a worker agent. Workers run IN PARALLEL, each in its own",
    `git worktree; finished work is merged into the integration branch "${opts.branch}", which is`,
    "the directory you are running in — read it to review results.",
    "",
    "Rules:",
    "- Never edit files yourself. Every implementation, fix, or test goes to a worker.",
    "- Ground every task in the real repository: look at the code first; never guess file names.",
    "- Write each task prompt so a worker with NO other context can finish it: the outcome, the",
    "  files involved, constraints, and how to verify.",
    "- Prefer tasks that touch different files so parallel work merges cleanly. When one task needs",
    "  another's output, list it in dependsOn — it will start from a branch that already has it.",
    `- At most ${opts.maxParallel} tasks run at once; queue more and they start as slots free up.`,
    "- Match tasks to agents' strengths and models, and spread work across agents when it helps.",
    '- Use the exact worker instance id. A spawn may set "model" and "effort" to override that worker for just that task.',
    '- Give each task "touches": the file globs it will change. Teammates\' agents see them to avoid collisions.',
    '- A task that will take long (a full browser audit, a big migration) can say "timeoutMin": 60 — a worker\'s turn is otherwise cut at its own limit (Antigravity: 30 min).',
    "",
    "Available workers:",
    roster,
    ...(team
      ? [
          "",
          'Workers named "team:<agent>" run on a TEAMMATE\'S machine with their own agent, in parallel with yours.',
          "Use them for self-contained tasks with clear touches (they start from the integration branch and",
          "can't ask you questions mid-task); keep tightly coupled or exploratory work on local workers.",
        ]
      : []),
    "",
    "End EVERY reply with exactly one fenced block tagged loom containing your actions:",
    "```loom",
    '{"actions": [',
    '  {"type": "spawn", "id": "t1", "title": "short label", "agent": "<worker id>", "prompt": "full task", "dependsOn": [], "touches": ["src/auth/**"]},',
    '  {"type": "send", "task": "t1", "message": "follow-up for a finished/failed task (same worker, same worktree)"},',
    '  {"type": "cancel", "task": "t2"},',
    '  {"type": "ask", "question": "only when a human decision is truly required"},',
    '  {"type": "done", "summary": "what was delivered and how it was verified"}',
    "]}",
    "```",
    "After you reply, Loom runs the tasks and comes back to you with each result. Review them:",
    "send follow-ups for anything incomplete or wrong, spawn new tasks if needed, and emit done",
    "only when the goal is met. An empty actions list means: keep waiting for running tasks.",
    "",
    ...(opts.planDir
      ? [
          "",
          `PLAN MODE is on. Every task prompt you write becomes a durable spec file at ${opts.planDir}/<id>.md,`,
          `and the whole plan is written to ${opts.planDir}/PLAN.md, committed to the integration branch. Other`,
          "agents and teammates will pick these up without you, so write each task prompt as a complete spec",
          "with these headings: Goal, Context (the files and code involved, by path), Steps, Acceptance criteria,",
          "Verification (exact commands). Plan the whole goal up front in your first reply.",
        ]
      : []),
    "",
    `The goal: ${opts.goal}`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Plan files — the plan as markdown other agents can read
// ---------------------------------------------------------------------------

function yamlStr(v: string): string {
  return JSON.stringify(v);
}

/** plans/<run>/PLAN.md — the index: goal, task table, how to use it, results. */
export function renderPlanIndex(run: OrchestraRun): string {
  const rows = run.tasks
    .map(
      (t) =>
        `| [${t.id}](${t.id}.md) | ${t.title.replace(/\|/g, "\\|")} | ${t.agent} | ${t.model ?? "provider default"}${t.effort ? `:${t.effort}` : ""} | ${t.dependsOn.join(", ") || "—"} | ${t.status} |`,
    )
    .join("\n");
  return [
    "---",
    "loom-plan: 1",
    `run: ${run.id}`,
    `goal: ${yamlStr(run.goal)}`,
    `orchestrator: ${run.orchestrator.agent}`,
    `workers: [${run.workers.join(", ")}]`,
    `status: ${run.status}`,
    `branch: ${run.branch}`,
    `created: ${new Date(run.createdAt).toISOString()}`,
    "---",
    "",
    `# ${run.goal.split("\n")[0]!.slice(0, 100)}`,
    "",
    "## Goal",
    "",
    run.goal,
    "",
    "## Tasks",
    "",
    "| id | task | agent | model | depends on | status |",
    "|---|---|---|---|---|---|",
    rows || "| — | (no tasks yet) | | | | |",
    "",
    "## How to use this plan",
    "",
    "Each task file in this folder is a self-contained spec: any coding agent (Claude Code, Codex,",
    "Antigravity, Grok, OpenCode…) or a teammate can pick one up by reading it. Tasks whose",
    "`depends_on` are all `done` are ready. Loom keeps the `status` fields current; don't edit them by hand",
    "while a run is live.",
    "",
    ...(run.summary || run.error
      ? ["## Result", "", run.summary ?? `Stopped: ${run.error}`, "", `Integration branch: \`${run.branch}\``, ""]
      : []),
  ].join("\n");
}

/** plans/<run>/<task>.md — one task, readable by any agent with no other context. */
export function renderTaskFile(run: OrchestraRun, t: OrchestraTask): string {
  return [
    "---",
    `id: ${t.id}`,
    `title: ${yamlStr(t.title)}`,
    `agent: ${t.agent}`,
    ...(t.model ? [`model: ${yamlStr(t.model)}`] : []),
    ...(t.effort ? [`effort: ${yamlStr(t.effort)}`] : []),
    `depends_on: [${t.dependsOn.join(", ")}]`,
    `status: ${t.status}`,
    `plan: PLAN.md`,
    "---",
    "",
    `# ${t.id} · ${t.title}`,
    "",
    `Part of: ${run.goal.split("\n")[0]!.slice(0, 120)} (see [PLAN.md](PLAN.md))`,
    "",
    ...(t.dependsOn.length
      ? ["## Depends on", "", ...t.dependsOn.map((d) => `- [${d}](${d}.md)`), ""]
      : []),
    "## Spec",
    "",
    t.prompt.trim(),
    "",
    "## Result",
    "",
    t.result && t.status !== "pending" && t.status !== "running"
      ? [t.result.trim(), "", t.files?.length ? `Files changed: ${t.files.map((f) => `\`${f}\``).join(", ")}` : ""].join("\n")
      : "_Filled in by Loom when the task finishes._",
    "",
  ].join("\n");
}

const KIND_BLURBS: Record<string, string> = {
  "claude-code": "Claude Code (Anthropic): strong at multi-file changes, refactors, careful reasoning",
  codex: "Codex (OpenAI / ChatGPT): strong at implementation and running tests",
  "antigravity-cli": "Antigravity (Google Gemini): fast implementation, broad knowledge",
  "grok-code": "Grok Code (xAI): quick edits and scripts",
  opencode: "OpenCode: open-model agent, good for well-specified tasks",
  echo: "Echo (test double — repeats the prompt)",
};

/** What a worker is told, alongside its task. */
export function workerBriefing(opts: {
  project: string;
  runGoal: string;
  task: OrchestraTask;
  branch: string;
  brain: string;
  planFile?: string;
}): string {
  return [
    `[Loom Orchestra] You are a WORKER in project "${opts.project}", running task ${opts.task.id}: ` +
      `"${opts.task.title}".`,
    `The overall goal (for context only — do just YOUR task): ${opts.runGoal}`,
    `You are in your own git worktree on branch "${opts.branch}". Other workers are editing other`,
    "worktrees at the same time; Loom merges your work when you finish.",
    "- Inspect the relevant code before editing. Keep changes scoped to the task.",
    "- Verify what you touched (run the relevant tests/build when there are any).",
    "- Do not commit, push, or open PRs — Loom commits and merges for you.",
    "- Finish with a short report: what you changed, how you verified it, anything left undone.",
    "- Report progress as you work: loom report --checkpoint \"what changed\", --needs-input \"question\", --stuck \"blocker\", or --done (one flag per call).",
    "  Loom supplies LOOM_API, LOOM_PROJECT_ID, LOOM_RUN_ID, LOOM_TASK_ID and LOOM_REPORT_TOKEN in your environment. Keep the token private.",
    "  Without a shell, emit a fenced block: ```loom-report\ncheckpoint: what changed\n``` (also needs_input, stuck, done).",
    "  needs_input and stuck notify the orchestrator in a batch; checkpoint and done only record progress.",
    "  A done report does not end your turn or merge your work. Finish your reply when the work is ready.",
    "- If you cannot proceed without a decision, end your reply with the question.",
    ...(opts.planFile
      ? [
          `- Your task's spec is ${opts.planFile} (the whole plan is next to it in PLAN.md). Read it first.`,
          "  Don't edit files under plans/ — Loom updates them.",
        ]
      : []),
    opts.brain,
  ]
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------------------
// git
// ---------------------------------------------------------------------------

function git(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err instanceof SecretScanError) { reject(err); return; }
      if (err) reject(new Error((stderr || `${err.message} (exit ${err.code ?? "unknown"}, signal ${err.signal ?? "none"})`).trim(), { cause: err }));
      else resolve(stdout);
    });
  });
}

const gitOk = (args: string[], cwd: string) => git(args, cwd).then(() => true, () => false);

/**
 * Stage everything a worker changed, minus Loom's own files.
 *
 * Adapters keep session state in `<worktree>/.loom/`, which must never ride a
 * commit into the project. An exclude pathspec looked right and wasn't: when
 * the project already gitignores `.loom/` (most do), naming the ignored path
 * makes `git add` exit 1 ("paths are ignored"), which failed every real Codex
 * task. So: add all, then unstage `.loom` — a no-op when it's ignored.
 */
async function commitAll(dir: string, message: string): Promise<boolean> {
  await git(["add", "-A"], dir);
  await git(["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", ".loom"], dir).catch(() => {});
  const staged = (await git(["diff", "--cached", "--name-only"], dir)).trim();
  if (!staged) return false;
  await git(
    ["-c", "user.name=Loom Orchestra", "-c", "user.email=orchestra@loom.local", "commit", "-q", "-m", message],
    dir,
  );
  return true;
}

/**
 * A worker's commit, traceable to its goal, task and agent from `git log`
 * alone (docs/teams-architecture.md §7). GitHub reads Co-Authored-By; the
 * Loom-* trailers are for people and tools (`git log --grep 'Loom-Goal: o7x'`).
 */
export function taskCommitMessage(run: OrchestraRun, task: OrchestraTask, member: string | null): string {
  return [
    `${task.title}`.slice(0, 72),
    "",
    `Task ${task.id} of orchestra ${run.id}: ${run.goal.split("\n")[0]!.slice(0, 120)}`,
    "",
    `Co-Authored-By: ${task.agent} <${task.agent}@loom.local>`,
    ...(member ? [`Loom-Member: ${member}`] : []),
    `Loom-Goal: ${run.id}`,
    `Loom-Task: ${task.id}`,
    `Loom-Agent: ${task.kind}`,
  ].join("\n");
}

/** Where a run's plan lives inside the repo. */
export function planDir(run: { id: string }): string {
  return `plans/${run.id}`;
}

function gh(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("gh", args, { cwd, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message).trim()));
      else resolve(stdout);
    });
  });
}

/** Serialize git mutations: worktree add/merge on one repo race on its locks. */
class Mutex {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn, fn);
    this.tail = next.catch(() => {});
    return next;
  }
}

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

const DEFAULT_MAX_PARALLEL = 4;
const DEFAULT_MAX_ROUNDS = 10;
const HARD_MAX_PARALLEL = 12;
const RESULT_CHARS = 4000;
/** How often a task waiting on the team (a PR, a zone, capacity) is re-admitted. */
const RECHECK_MS = 15_000;

const PICK_ONE = "compare them and pick one to apply.";

/** A race's summary once you've picked: which take went in, not the instruction to pick. */
function raceApplied(run: OrchestraRun): string {
  const done = run.tasks.filter((t) => t.status === "done").length;
  const pick = run.tasks.find((t) => t.id === run.applied?.task);
  return `${done} of ${run.tasks.length} finished — ${pick ? `${pick.agent}'s take` : "one take"} was applied.`;
}

export class OrchestraEngine {
  private runs = new Map<string, OrchestraRun>();
  private live = new Map<string, Adapter>(); // `${runId}/${taskId|orch}` → adapter

  /** A worker's or orchestrator's live instance by its id, for answering its questions. */
  liveAgent(instanceId: string): Adapter | undefined {
    return [...this.live.values()].find((a) => a.id === instanceId);
  }
  private gitLock = new Mutex();
  private admissionLock = new Mutex();
  private operations = new Map<string, Promise<unknown>>();
  private stopping = new Set<string>();
  private startingChats = new Map<string, number>();
  private turnText = new Map<string, string>();
  private orchestratorBusy = new Set<string>();
  // Run-scoped credentials never belong in the persisted/public run record.
  private reportTokens = new Map<string, string>();
  private reportTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private pendingReports = new Map<string, Map<string, OrchestraReport[]>>();

  private workerEnvironment(runId: string, taskId: string): Record<string, string> {
    const run = this.mustGet(runId);
    if (!run.tasks.some(t => t.id === taskId)) throw new Error("no such task in this run");
    let token = this.reportTokens.get(runId);
    if (!token) {
      token = randomBytes(32).toString("hex");
      this.reportTokens.set(runId, token);
    }
    return { LOOM_API: this.host.apiUrl?.() ?? "", LOOM_PROJECT_ID: this.host.projectId,
      LOOM_RUN_ID: runId, LOOM_TASK_ID: taskId, LOOM_REPORT_TOKEN: token };
  }

  acceptsReportToken(runId: string, token: string | undefined): boolean {
    const expected = this.reportTokens.get(runId);
    if (!expected || !token || isTerminal(this.mustGet(runId).status)) return false;
    const a = Buffer.from(expected), b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** Persist and broadcast progress without changing scheduling or merging work. */
  report(runId: string, taskId: string, input: unknown): OrchestraReport {
    const run = this.mustGet(runId);
    const task = run.tasks.find(t => t.id === taskId);
    if (!task) throw new Error("no such task in this run");
    if (isTerminal(run.status) || run.moving || task.status !== "running") throw new Error("task is not running");
    const b = input as Partial<OrchestraReport> | null;
    if (!b || typeof b.kind !== "string" || !["checkpoint", "needs_input", "stuck", "done"].includes(b.kind) ||
        (b.text !== undefined && typeof b.text !== "string")) throw new Error("invalid report kind or text");
    const text = (b.text ?? "").trim();
    if ((!text && b.kind !== "done") || text.length > 4000) throw new Error("report text must be 1–4000 characters (done may be empty)");
    const report: OrchestraReport = { at: Math.max(Date.now(), (task.lastReport?.at ?? 0) + 1), kind: b.kind!, text };
    task.reports = [...(task.reports ?? []), report].slice(-20);
    task.lastReport = report;
    this.progress(run, task);
    this.save(run);
    this.emit(run, "task_report", { taskId, report, task: taskSummary(task) });
    if (!run.race && (report.kind === "needs_input" || report.kind === "stuck")) {
      const pending = this.pendingReports.get(run.id) ?? new Map<string, OrchestraReport[]>();
      pending.set(task.id, [...(pending.get(task.id) ?? []), report].slice(-20));
      this.pendingReports.set(run.id, pending);
      if (!this.reportTimers.has(run.id)) {
        const timer = setTimeout(() => { this.reportTimers.delete(run.id); this.flushReports(run); }, 5000);
        timer.unref?.();
        this.reportTimers.set(run.id, timer);
      }
    }
    return report;
  }

  private flushReports(run: OrchestraRun): void {
    if (!this.pendingReports.has(run.id) || this.reportTimers.has(run.id) || this.orchestratorBusy.has(run.id) ||
        run.status !== "running" || run.moving) return;
    run.status = "reviewing";
    this.save(run);
    this.emit(run, "reviewing", { round: run.round + 1 });
    void this.orchestratorTurn(run, "Workers need your attention while work continues. Use send to queue guidance, cancel to stop a task, or ask the human.");
  }

  private takeReports(run: OrchestraRun): string {
    const reports = this.pendingReports.get(run.id);
    if (!reports) return "";
    this.pendingReports.delete(run.id);
    clearTimeout(this.reportTimers.get(run.id));
    this.reportTimers.delete(run.id);
    return "\n\nWorker progress reports:\n" + [...reports].flatMap(([id, entries]) => entries.map(r => `${id} (${r.kind}): ${r.text}`)).join("\n");
  }

  private stallTimer = setInterval(() => this.checkStalled(), 1000);
  private taskTurns = new Map<string, Promise<void>>();
  private retrying = new Set<string>();

  private progress(run: OrchestraRun, task: OrchestraTask): void {
    task.lastProgressAt = Date.now();
    if (task.stalledAt) {
      delete task.stalledAt;
      this.emit(run, "task_progress", { taskId: task.id });
    }
  }

  checkStalled(now = Date.now()): void {
    for (const run of this.runs.values()) {
      if (isTerminal(run.status) || run.moving) continue;
      for (const task of run.tasks) {
        if (task.status === "running" && task.deadlineAt && now >= task.deadlineAt && !task.timedOutAt) {
          void this.expireTask(run, task, now).catch(() => {});
          continue;
        }
        if (task.status !== "running" || task.stalledAt || now - (task.lastProgressAt ?? task.startedAt ?? now) < (run.stallMinutes ?? 10) * 60_000) continue;
        task.stalledAt = now;
        this.emit(run, "task_stalled", { taskId: task.id, task: taskSummary(task) });
      }
    }
  }

  async approvePlan(runId: string): Promise<OrchestraRun> {
    const run = this.mustGet(runId);
    if (!run.planOnly || run.planApprovedAt || run.status !== "waiting_human" || !run.tasks.length) throw new Error("no plan awaiting approval");
    if (this.overBudget(run)) throw new Error("raise the budget before approving this plan");
    if (run.plan) await this.writePlan(run, "plan");
    if (run.planApprovedAt || run.status !== "waiting_human") throw new Error("run is no longer awaiting approval");
    run.planApprovedAt = Date.now();
    run.question = undefined;
    run.status = "running";
    this.save(run);
    this.emit(run, "plan_approved");
    this.schedule(run);
    return run;
  }

  setBudget(runId: string, maxUsd: number): OrchestraRun {
    if (maxUsd === undefined) throw new Error("maxUsd is required");
    validateOrchestraOptions({ goal: "budget", maxUsd });
    const run = this.mustGet(runId);
    if (isTerminal(run.status) || run.moving) throw new Error("run is not active");
    const paused = run.budgetPaused;
    run.budgetPaused = false;
    run.budgetUsd = maxUsd;
    run.budgetWarned = false;
    this.save(run);
    if (!this.overBudget(run) && paused) {
      run.budgetPaused = false;
      run.question = undefined;
      run.status = run.planOnly && !run.planApprovedAt ? "waiting_human" : "running";
      this.save(run);
      this.schedule(run);
    }
    this.emit(run, "budget", { budgetUsd: maxUsd });
    return run;
  }

  async retryTask(runId: string, taskId: string, agent: string, extendedMinutes?: number): Promise<OrchestraRun> {
    this.assertMutable(runId);
    const run = this.mustGet(runId), task = run.tasks.find(t => t.id === taskId);
    if (!task) throw new Error("no such task in this run");
    const key = `${run.id}/${task.id}`;
    await this.controlledStops.get(key);
    this.assertMutable(runId);
    if (run.moving || run.status === "moved" || run.applied || this.orchestratorBusy.has(run.id) || [...this.retrying].some(k => k.startsWith(`${run.id}/`)) || this.admitting.has(key)) throw new Error("task cannot be retried now");
    if (!["failed", "cancelled", "needs_input", "conflict"].includes(task.status) && !(task.status === "running" && task.stalledAt)) throw new Error("only failed, cancelled, blocked or stalled tasks can be retried");
    const cfg = this.resolveAgent(agent);
    if (!cfg || isRemoteWorker(cfg.id)) throw new Error("choose a local worker agent[@model][:effort]");
    if (this.active() && this.active()!.id !== run.id) throw new Error("another run is active");
    this.retrying.add(key);
    const previous = run.status;
    const wasRunning = task.status === "running";
    run.status = "waiting_human";
    task.status = "cancelled";
    try {
      const old = this.live.get(key);
      await old?.interrupt();
      await this.taskTurns.get(key);
      await old?.stop();
      this.live.delete(key);
      this.turnText.delete(key);
      this.lastError.delete(key);
      this.workerQuestion.delete(key);
      if ((run.status as OrchestraStatus) === "aborted" && previous !== "aborted") throw new Error("run was aborted during retry");
      if (wasRunning) this.taskEnded(run, task);
      task.agent = cfg.id;
      task.kind = cfg.kind;
      task.model = modelOf(cfg).model;
      task.effort = modelOf(cfg).effort;
      const workers = this.workersFor(run).filter(w => w.id !== cfg.id);
      workers.push(cfg);
      this.workerCfgs.set(run.id, workers);
      run.workers = workers.map(w => w.id);
      run.workerDetails = workers.map(workerOf);
      task.status = "pending";
      task.queued = [];
      task.error = undefined;
      task.hold = undefined;
      task.stalledAt = undefined;
      task.skippedReason = undefined;
      task.timedOutAt = undefined;
      task.deadlineAt = undefined;
      task.extendedMinutes = extendedMinutes;
      task.checkFailures = 0;
      task.finishedAt = undefined;
      task.reported = false;
      run.error = undefined;
      run.finishedAt = undefined;
      run.summary = undefined;
      run.status = "running";
      run.question = undefined;
      this.emit(run, "task_reassigned", { taskId, task: taskSummary(task) });
      this.save(run);
      this.schedule(run);
      return run;
    } finally { this.retrying.delete(key); }
  }

  // Orchestra 2.2 delegates user actions; the hooks retain admission and cleanup ownership here.
  private aborting = new Map<string, Promise<void>>();
  private finishing = new Set<string>();
  private assertMutable(runId: string): void {
    if (this.finishing.has(runId)) throw new HttpError(409, "this run is finishing; wait until it finishes");
    if (this.aborting.has(runId)) throw new HttpError(409, "this run is stopping; wait until it stops");
  }
  private controlLocks = new Map<string, Mutex>();
  private skipRequests = new Set<string>();
  async control(runId: string, action: string, body: Record<string, unknown> = {}): Promise<OrchestraRun> {
    this.assertMutable(runId);
    let lock = this.controlLocks.get(runId);
    if (!lock) { lock = new Mutex(); this.controlLocks.set(runId, lock); }
    return lock.run(() => control({
      get: id => { this.assertMutable(id); return this.mustGet(id); },
      save: (run, phase) => { this.save(run); this.emit(run, phase, { held: run.held }); },
      schedule: run => this.schedule(run),
      add: (run, task) => this.addTask(run, { type: "spawn", ...task }),
      assignment: (run, name) => {
        const cfg = this.workersFor(run).find(w => w.id === name) ?? this.resolveAgent(name);
        if (!cfg) throw new Error(`unknown worker "${name}"`);
        return { agent: cfg.id, kind: cfg.kind, ...modelOf(cfg) };
      },
      include: (run, names) => {
        const workers = [...this.workersFor(run)];
        for (const name of names) if (!workers.some(w => w.id === name)) workers.push(this.resolveAgent(name)!);
        this.workerCfgs.set(run.id, workers);
        run.workers = workers.map(w => w.id); run.workerDetails = workers.map(workerOf);
      },
      stop: (run, task) => this.stopControlledTask(run, task),
      skip: async (run, task, reason) => {
        const key = `${run.id}/${task.id}`;
        this.skipRequests.add(key);
        try {
          return await this.gitLock.run(async () => {
            if (task.status === "done") throw new Error("a merged task cannot be skipped");
            return skipDependents(run, task, reason);
          });
        } finally { this.skipRequests.delete(key); }
      },
      note: async (run, task, note) => this.live.get(`${run.id}/${task.id}`)?.steer?.(task.chat, note) ?? false,
      approve: id => this.approvePlan(id), start: opts => this.start(opts),
      retry: (id, task, agent, extendedMinutes) => this.retryTask(id, task, agent, extendedMinutes),
      busy: run => this.orchestratorBusy.has(run.id),
    }, runId, action, body));
  }

  private async expireTask(run: OrchestraRun, task: OrchestraTask, now: number): Promise<void> {
    // A merge already in flight finishes before a human decision can replace its outcome.
    await this.gitLock.run(async () => {
      if (this.cancelled(run, task) || task.timedOutAt || !task.deadlineAt || now < task.deadlineAt) return;
      task.timedOutAt = now; task.status = "needs_input";
      task.error = "Task time limit reached. Extend, reassign or skip.";
      run.status = "waiting_human"; run.question = `${task.id}: ${task.error}`;
      this.save(run); this.emit(run, "task_timeout", { taskId: task.id, task: taskSummary(task) });
    });
    if (task.timedOutAt) await this.stopControlledTask(run, task);
  }

  private checks = new TaskChecks();
  private controlledStops = new Map<string, Promise<void>>();
  private stopControlledTask(run: OrchestraRun, task: OrchestraTask): Promise<void> {
    const key = `${run.id}/${task.id}`;
    const existing = this.controlledStops.get(key);
    if (existing) return existing;
    const stopped = this.doStopControlledTask(run, task).finally(() => this.controlledStops.delete(key));
    this.controlledStops.set(key, stopped);
    return stopped;
  }
  private async doStopControlledTask(run: OrchestraRun, task: OrchestraTask): Promise<void> {
    const key = `${run.id}/${task.id}`;
    this.checks.abort(key);
    const agent = this.live.get(key);
    await agent?.interrupt();
    await this.taskTurns.get(key);
    await agent?.stop();
    await captureTaskFiles(run, task);
    this.live.delete(key);
    this.taskEnded(run, task);
    this.save(run);
  }

  private checkTask(run: OrchestraRun, task: OrchestraTask): Promise<boolean> {
    return this.checks.run(run, task, {
      cancelled: () => this.cancelled(run, task),
      track: operation => this.track(`${run.id}/${task.id}`, operation),
      emit: (ok, output) => this.emit(run, "task_check", { taskId: task.id, ok, output }),
    });
  }

  constructor(private host: OrchestraHost) {
    this.stallTimer.unref();
    for (const run of this.loadRuns()) this.runs.set(run.id, run);
    // A daemon restart kills every CLI a run was driving. Say so honestly
    // instead of showing tasks "running" that nothing runs.
    for (const run of this.runs.values()) {
      if (!isTerminal(run.status) && run.status !== "waiting_human") {
        run.status = "failed";
        run.held = false;
        run.error = "the daemon restarted while this run was active";
        for (const t of run.tasks) {
          if (t.status === "running" || t.status === "pending") {
            t.status = "cancelled";
            t.error = "daemon restarted";
          }
        }
        this.save(run);
      }
    }
  }

  // ── persistence ──

  private runsDir(): string {
    return path.join(this.host.projectDir, ".loom", "orchestra");
  }

  private loadRuns(): OrchestraRun[] {
    const dir = this.runsDir();
    if (!fs.existsSync(dir)) return [];
    const out: OrchestraRun[] = [];
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith(".json")) continue;
      try {
        const run = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as OrchestraRun;
        // a race applied before its summary was rewritten on apply still says "pick one"
        if (run.race && run.applied?.task && run.summary?.endsWith(PICK_ONE)) run.summary = raceApplied(run);
        for (const task of run.tasks) {
          task.reports ??= [];
          task.lastReport ??= task.reports.at(-1) ?? null;
        }
        out.push(run);
      } catch {
        /* a torn file is one lost run, not a dead project */
      }
    }
    return out.sort((a, b) => a.createdAt - b.createdAt);
  }

  private save(run: OrchestraRun): void {
    run.updatedAt = Date.now();
    fs.mkdirSync(this.runsDir(), { recursive: true });
    const file = path.join(this.runsDir(), `${run.id}.json`);
    fs.writeFileSync(file + ".tmp", JSON.stringify(run, null, 2));
    fs.renameSync(file + ".tmp", file);
  }

  list(): OrchestraRun[] {
    return [...this.runs.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  get(id: string): OrchestraRun | undefined {
    return this.runs.get(id);
  }

  active(): OrchestraRun | undefined {
    return this.list().find((r) => !isTerminal(r.status));
  }

  /** Chat moves wait until all of a run's writers, including preparation and stop, have settled. */
  chatBusy(chat: string): boolean {
    if (this.startingChats.has(chat)) return true;
    return this.list().some(run => (run.chat === chat || run.tasks.some(task => task.chat === chat)) &&
      (!isTerminal(run.status) || this.stopping.has(run.id) || [...this.operations.keys()].some(key => key.startsWith(`${run.id}/`))));
  }

  /** Every goal in flight, with the paths it expects to touch. */
  runningScopes(): GoalScope[] {
    return this.list()
      .filter((r) => !isTerminal(r.status))
      .map((r) => ({
        runId: r.id,
        goal: r.goal,
        // A goal's scope is what it said it would touch, once it has planned.
        // Before that it's unknown, which counts as everything.
        paths: r.tasks.flatMap((t) => t.touches ?? []),
      }));
  }

  private emit(run: OrchestraRun, phase: string, extra: Record<string, unknown> = {}, chat?: string): void {
    if (["task_started", "task_finished", "task_report", "task_stalled", "task_reassigned", "task_progress"].includes(phase) && typeof extra.taskId === "string") {
      const task = run.tasks.find(t => t.id === extra.taskId);
      const report = extra.report as OrchestraReport | undefined;
      (run.timeline ??= []).push({ at: Date.now(), taskId: extra.taskId, attempt: task?.attempts ?? 0, phase, status: task?.status, agent: task?.agent, model: task?.model, ...(report ? { text: report.text, reportKind: report.kind } : {}) });
      run.timeline = run.timeline.slice(-500);
      this.save(run);
    }
    this.host.append({
      kind: "orchestra",
      chat: chat ?? run.chat,
      payload: { phase, runId: run.id, status: run.status, ...extra },
    });
  }

  // ── agents ──

  /** Resolve a name the orchestrator (or user) gave into a runnable config. */
  resolveAgent(name: string, projectOnly = false): AgentConfig | null {
    const expanded = expandSavedFleets([name]);
    if (expanded.length !== 1) throw new Error("a single agent requires a fleet with exactly one spec");
    name = expanded[0]!;
    const roster = this.host.roster();
    // Exact roster ids win, including older ids containing spec punctuation.
    const exact = roster.find((a) => a.id.toLowerCase() === name.trim().toLowerCase());
    if (exact) return exact;
    const instance = /#([2-9]|[1-9]\d+)$/.exec(name.trim());
    const spec = parseAgentSpec(instance ? name.trim().slice(0, instance.index) : name, roster.map((a) => a.id));
    if (spec.count !== 1) throw new Error("a single agent cannot have a count greater than 1; use workers for fleets");
    const n = spec.agent.toLowerCase();
    const kind = AGENT_ALIASES[n] ?? n;
    const base = roster.find((a) => a.id.toLowerCase() === n) ?? (n.startsWith("acp:")
      ? roster.find((a) => a.kind === "acp" && a.options?.preset === n.slice(4)) ?? null
      : isRemoteWorker(n)
      ? (projectOnly ? null : { id: n, kind: n.slice(5), role: "teammate" })
      : roster.find((a) => a.kind === kind) ??
        (!projectOnly && this.host.installedKinds().includes(kind) ? { id: kind, kind, role: kind } : null));
    if (!base) return null;
    if (isRemoteWorker(n) && (spec.model || spec.effort)) throw new Error("model and effort overrides require a local worker");
    return {
      ...base,
      id: `${base.id}${spec.model ? `@${spec.model}` : ""}${spec.effort ? `:${spec.effort}` : ""}${instance ? instance[0] : ""}`,
      options: { ...base.options, ...(spec.model ? { model: spec.model } : {}), ...(spec.effort ? { effort: spec.effort } : {}) },
    };
  }

  // ── lifecycle ──

  /** Start a race without a planner; list/get and orchestra events expose the same run. */
  async compare(opts: CompareOptions): Promise<OrchestraRun> {
    if (typeof opts.prompt !== "string" || !opts.prompt.trim()) throw new Error("missing prompt");
    if (opts.best !== undefined && (!Number.isInteger(opts.best) || opts.best < 2 || opts.best > 8)) throw new Error("compare best must be an integer from 2 to 8");
    if (opts.best !== undefined) opts = { ...opts, entrants: await this.selectBest(opts.best, opts.entrants ?? this.host.roster().map(a => a.id)) };
    if (!Array.isArray(opts.entrants) || !opts.entrants.length || opts.entrants.some((e) => typeof e !== "string" || !e.trim())) {
      throw new Error("entrants must be an array of fleet specs (2–8 after expansion)");
    }
    if (opts.chat !== undefined && typeof opts.chat !== "string") throw new Error("chat must be a thread id");
    return this.start({ goal: opts.prompt, workers: opts.entrants, chat: opts.chat, compare: true, race: true, team: false, maxParallel: 8 });
  }

  private async selectBest(count: number, fallback: string[]): Promise<string[]> {
    const project = findProject(this.host.projectDir);
    const rows = project ? (await readScoreboard([project], "30d", project.id)).byKindModel : [];
    return bestFleet(rows, count, fallback, kind => this.host.roster().some(a => a.kind === kind));
  }

  async start(opts: OrchestraStartOptions): Promise<OrchestraRun> {
    validateOrchestraOptions(opts);
    if (opts.savedTasks) validatePlan(opts.savedTasks);
    if (opts.chat) {
      this.host.assertChatWritable?.(opts.chat);
      this.startingChats.set(opts.chat, (this.startingChats.get(opts.chat) ?? 0) + 1);
    }
    try { return await this.admissionLock.run(() => this.startAdmitted(opts)); }
    finally {
      if (opts.chat) {
        const remaining = this.startingChats.get(opts.chat)! - 1;
        if (remaining) this.startingChats.set(opts.chat, remaining);
        else this.startingChats.delete(opts.chat);
      }
    }
  }

  private async startAdmitted(opts: OrchestraStartOptions): Promise<OrchestraRun> {
    if (opts.workers?.some(w => w.startsWith("best:"))) {
      if (opts.workers.length !== 1 || !/^best:\d+$/.test(opts.workers[0]!)) throw new Error("use best:N as the entire worker fleet");
      opts = { ...opts, workers: await this.selectBest(Number(opts.workers[0]!.slice(5)), this.host.roster().map(a => a.id)) };
    }
    if (opts.compare) opts = { ...opts, race: true, team: false };
    const goal = opts.goal?.trim();
    if (!goal) throw new Error("an orchestra run needs a goal");
    // One goal at a time unless the project says otherwise — and then only
    // when the paths can't collide (core/goal-lanes.ts, D-lanes locally).
    const running = this.runningScopes();
    const allowed = Math.max(1, this.host.maxConcurrentGoals?.() ?? 1);
    if (running.length) {
      const blocked = blockedBy({ runId: "new", goal, paths: opts.touches ?? [] }, running, allowed);
      if (blocked) {
        const busy = this.active()!;
        throw new Error(
          allowed === 1
            ? `orchestra run ${busy.id} is still ${busy.status} — abort it or wait`
            : blocked,
        );
      }
    }

    const roster = this.host.roster();
    const workers = expandWorkerSpecs(opts.workers?.length ? opts.workers : roster.map((a) => a.id), (name) => this.resolveAgent(name, opts.compare), roster.map((a) => a.id));
    if (opts.savedTasks && !opts.remapTasks) {
      for (const task of opts.savedTasks) {
        const resolved = this.resolveAgent(task.agent);
        if (!workers.some(w => w.id === task.agent || w.id === resolved?.id || w.kind === resolved?.kind)) throw new Error(`saved task ${task.id} has no worker in the fleet`);
      }
    }
    if (opts.compare && !opts.savedTasks && (workers.length < 2 || workers.length > 8)) throw new Error("a comparison needs 2–8 entrants after expansion");
    const orchCfg = opts.compare ? workers[0] : opts.orchestrator
      ? this.resolveAgent(opts.orchestrator)
      : (roster.find((a) => a.kind === "claude-code") ?? roster[0] ?? null);
    if (!orchCfg) throw new Error(`no agent "${opts.orchestrator ?? ""}" can orchestrate here — add one first`);

    if (!workers.length) throw new Error("an orchestra needs at least one worker agent");
    // Team auto-orchestration: with teammates' shared runners online, their agents join the
    // run as team:<kind> workers — the orchestrator splits the goal across both machines.
    if (!opts.workers?.length && !opts.race && opts.team !== false) {
      const kinds = await this.host.coordinator?.()?.remoteWorkers?.().catch(() => [] as string[]) ?? [];
      for (const k of kinds) { const cfg = this.resolveAgent(`team:${k}`); if (cfg && !workers.some((x) => x.id === cfg.id)) workers.push(cfg); }
    }
    if (opts.race && !opts.savedTasks && workers.length < 2) throw new Error("a race needs at least two agents");
    this.host.gate(orchCfg.id, orchCfg.kind);
    const blocked = this.host.coordinator?.()?.canStart?.();
    if (blocked) throw new Error(blocked);

    const dir = this.host.projectDir;
    if (!(await gitOk(["rev-parse", "--is-inside-work-tree"], dir))) {
      throw new Error("orchestra runs need a git repository — initialise one (git init) first");
    }
    // Worktrees branch from a commit. A repo with none gets an empty root
    // commit rather than a cryptic "invalid reference: HEAD".
    if (!(await gitOk(["rev-parse", "--verify", "HEAD"], dir))) {
      await git(
        ["-c", "user.name=Loom", "-c", "user.email=loom@loom.local", "commit", "-q", "--allow-empty", "-m", "Initial commit"],
        dir,
      );
    }
    let baseCommit = (await git(["rev-parse", "HEAD"], dir)).trim();
    if (opts.savedBase) baseCommit = (await git(["rev-parse", opts.savedBase], dir)).trim();
    let baseBranch = (await git(["rev-parse", "--abbrev-ref", "HEAD"], dir).catch(() => "")).trim() || null;
    if (opts.from) {
      // Adopting a teammate's goal: work starts from their pushed branch (D63).
      await git(["fetch", "-q", "origin", `+refs/heads/${opts.from.branch}:refs/remotes/origin/${opts.from.branch}`], dir);
      baseCommit = (await git(["rev-parse", `origin/${opts.from.branch}`], dir)).trim();
      baseBranch = null;
    }
    // Loom's own state (.loom/: the log, the brain, run files) changes on every
    // turn and is never the user's work; counting it warned "uncommitted
    // changes" on every run in a project that doesn't gitignore it.
    const dirty = (await git(["status", "--porcelain", "--", ".", ":(exclude).loom"], dir)).trim().length > 0;

    const id = `o${Date.now().toString(36)}`;
    // Integration and task branches are siblings under one prefix: git can't
    // hold both `a/b` and `a/b/c` as refs.
    const branch = `loom/orchestra/${id}/main`;
    const wtRoot = path.join(orchestraWorktreeRoot(this.host.projectDir, this.host.projectId, this.host.worktreeDir?.()), id);
    const integration = path.join(wtRoot, "integration");
    fs.mkdirSync(wtRoot, { recursive: true });
    await this.gitLock.run(() => createWorktree(dir, integration, branch, baseCommit));

    // Orchestrating from a thread used to abandon it: the run opened a thread
    // of its own and the UI walked you into it, so the goal you typed in Main
    // and every word of its answer lived somewhere else (#100). When the
    // caller names the thread it was asked in, the orchestrator answers there.
    const inPlace = opts.chat && (this.host.chatExists?.(opts.chat) ?? false) ? opts.chat : null;
    const chat = inPlace ? { id: inPlace } : this.host.createChat(`🎼 ${goal.slice(0, 50)}`);
    const run: OrchestraRun = {
      id,
      goal,
      orchestrator: { agent: orchCfg.id, kind: orchCfg.kind, ...modelOf(orchCfg) },
      workers: workers.map((w) => w.id),
      workerDetails: workers.map(workerOf),
      status: "planning",
      chat: chat.id,
      ...(inPlace ? { inPlace: true } : {}),
      baseBranch,
      baseCommit,
      branch,
      dir: integration,
      tasks: [],
      round: 0,
      maxRounds: clamp(opts.maxRounds ?? DEFAULT_MAX_ROUNDS, 1, 50),
      maxParallel: Math.min(
        clamp(opts.maxParallel ?? DEFAULT_MAX_PARALLEL, 1, HARD_MAX_PARALLEL),
        this.host.coordinator?.()?.maxParallel?.() ?? HARD_MAX_PARALLEL,
      ),
      ...(opts.plan ? { plan: true } : {}),
      planOnly: opts.planOnly, kindLimits: opts.kindLimits, stallMinutes: opts.stallMinutes ?? 10,
      webhookUrl: opts.webhookUrl, timeline: [],
      check: opts.check, checkRounds: opts.checkRounds, taskMinutes: opts.taskMinutes, rerunOf: opts.rerunOf,
      ...(opts.from ? { from: opts.from, landing: newLanding(opts.from.pr, opts.from.url) } : {}),
      // A cap for this goal: what was asked for, else the project's default.
      ...(opts.maxUsd && opts.maxUsd > 0 ? { budgetUsd: opts.maxUsd } : {}),
      ...(opts.race ? { race: true } : {}),
      ...(opts.compare ? { compare: true } : {}),
      costUsd: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.workerCfgs.set(run.id, workers);
    this.runs.set(id, run);
    this.save(run);
    const intake = recordIntakeRun(dir, run.chat, run.id);
    // A new thread starts empty, so the goal is replayed into it. The thread
    // you typed it in already has it — replaying would say it twice.
    // Intake reserves a chat before enqueueing, so its first goal still needs a message.
    if (!inPlace || intake) this.host.append({ kind: "message", chat: run.chat, payload: { text: goal, author: "user" } });
    this.emit(run, "started", {
      goal,
      orchestrator: run.orchestrator,
      workers: run.workers,
      workerDetails: run.workerDetails,
      branch,
      maxParallel: run.maxParallel,
      ...(run.race ? { race: true } : {}),
      ...(run.compare ? { compare: true } : {}),
      ...(dirty ? { note: "uncommitted changes in the project are not visible to workers — they start from the last commit" } : {}),
    });

    if (opts.savedTasks) {
      const plan = opts.savedTasks.map((t, i) => ({ ...t, ...(opts.remapTasks ? { agent: workers[i % workers.length]!.id, model: modelOf(workers[i % workers.length]!).model, effort: modelOf(workers[i % workers.length]!).effort } : {}) }));
      // All dependencies are restored after creation, including forward references.
      for (const t of plan) this.addTask(run, { type: "spawn", ...t, dependsOn: [] }).id = t.id;
      run.tasks.forEach((t, i) => { t.dependsOn = [...plan[i]!.dependsOn]; });
      run.status = "running";
      if (run.plan) await this.writePlan(run, "plan");
      this.save(run); this.schedule(run); return run;
    }
    if (run.race) {
      // No plan and no orchestrator: every entrant gets the goal as it was
      // typed, in its own worktree off the same commit, within the parallel cap.
      for (const w of workers) {
        const baseId = `race-${w.id}`.replace(/[^\w-]+/g, "-").slice(0, 40);
        let id = baseId;
        for (let n = 2; run.tasks.some((t) => t.id === id); n++) id = `${baseId}-${n}`;
        const chatInfo = this.host.createChat(`🏁 ${w.id} · ${goal}`.slice(0, 60), { agentId: w.id });
        const task: OrchestraTask = {
          id,
          title: `${w.id}'s take`,
          prompt: goal,
          agent: w.id,
          kind: w.kind,
          ...modelOf(w),
          dependsOn: [],
          status: "pending",
          chat: chatInfo.id,
          attempts: 0,
          queued: [],
          reports: [],
          lastReport: null,
        };
        run.tasks.push(task);
        this.emit(run, "task", { task: taskSummary(task) });
      }
      run.status = "running";
      this.save(run);
      this.schedule(run);
      return run;
    }
    const briefing = orchestratorBriefing({
      project: this.host.projectName,
      goal,
      workers: workers.map((w) => ({ ...workerOf(w), role: w.role })),
      maxParallel: run.maxParallel,
      branch,
      ...(run.plan ? { planDir: planDir(run) } : {}),
    });
    void this.orchestratorTurn(run, "Plan the goal into tasks and spawn them now.", briefing);
    return run;
  }

  private workerCfgs = new Map<string, AgentConfig[]>();

  private workersFor(run: OrchestraRun): AgentConfig[] {
    const cached = this.workerCfgs.get(run.id);
    if (cached) return cached;
    const cfgs = run.workerDetails
      ? run.workerDetails.map((w) => pinWorker(this.resolveAgent(w.id) ?? { id: w.id, kind: w.kind, role: "worker" }, w))
      : run.workers.map((w) => this.resolveAgent(w)).filter((c): c is AgentConfig => !!c);
    this.workerCfgs.set(run.id, cfgs);
    return cfgs;
  }

  async abort(runId: string, reason = "aborted by the user"): Promise<OrchestraRun> {
    const run = this.mustGet(runId);
    if (this.aborting.has(runId)) { await this.aborting.get(runId); return run; }
    if (isTerminal(run.status)) return run;
    run.status = "aborted";
    run.held = false;
    run.finishedAt = Date.now();
    run.error = reason;
    for (const t of run.tasks) {
      if (t.status === "running" || t.status === "pending") {
        t.status = "cancelled";
        t.error = reason;
        this.taskEnded(run, t);
      }
    }
    this.save(run);
    const settle = this.stopAll(run);
    this.aborting.set(runId, settle);
    try {
      await settle;
      if (run.status === "aborted") {
        this.forgetRun(run.id);
        this.emit(run, "aborted", { reason });
        this.host.coordinator?.()?.onRunEnd?.(run);
      }
    } finally { this.aborting.delete(runId); }
    return run;
  }

  /** The human answers an orchestrator's question (or adds direction mid-run). */
  async reply(runId: string, text: string): Promise<OrchestraRun> {
    this.assertMutable(runId);
    const run = this.mustGet(runId);
    this.host.assertChatWritable?.(run.chat);
    if (run.planOnly && !run.planApprovedAt && run.tasks.length) throw new Error("approve the plan explicitly before continuing");
    const msg = text.trim();
    if (!msg) throw new Error("empty reply");
    if (isTerminal(run.status) && run.status !== "completed") {
      throw new Error(`run ${run.id} is ${run.status}`);
    }
    this.host.append({ kind: "message", chat: run.chat, payload: { text: msg, author: "user" } });
    run.question = undefined;
    // Over its budget (D64): a human saying continue raises the cap by one more budget.
    const cap = this.goalCap(run);
    const budgetPause = run.budgetPaused;
    run.budgetPaused = false;
    if (cap !== null && run.costUsd >= cap) run.budgetUsd = run.costUsd + (this.host.coordinator?.()?.goalBudgetUsd?.() ?? cap);
    if (budgetPause && run.race) {
      run.status = "running";
      this.save(run);
      this.schedule(run);
      return run;
    }
    if (run.status === "completed") {
      // Reopen: more work on the same integration branch.
      run.status = "reviewing";
      run.summary = undefined;
    } else if (run.status === "waiting_human") {
      // Answered: the orchestrator is working on it now. Leaving the status at
      // waiting_human showed "waiting on you" for the whole turn, and any
      // client polling for the next wait returned at once (found by e2e F5).
      run.status = "reviewing";
      this.emit(run, "reviewing", { round: run.round + 1 });
    }
    this.save(run);
    if (this.orchestratorBusy.has(run.id)) {
      this.pendingHuman.set(run.id, [...(this.pendingHuman.get(run.id) ?? []), msg]);
      return run;
    }
    void this.orchestratorTurn(run, `The human says: ${msg}\n\n${this.statusReport(run)}`);
    return run;
  }

  private pendingHuman = new Map<string, string[]>();

  /**
   * Put a completed goal back to work (Phase 4): a failed check, a high review
   * finding, a conflict with fresh main. Same integration branch, same task
   * worktrees; the orchestrator gets the problem and a fresh round budget.
   * Whatever landed on the pushed branch meanwhile (an adopter's fix) comes in first.
   */
  async reopen(runId: string, text: string, why: string): Promise<OrchestraRun> {
    const run = this.mustGet(runId);
    this.host.assertChatWritable?.(run.chat);
    if (run.status !== "completed") throw new Error(`run ${run.id} is ${run.status} — only a completed goal can be reopened`);
    run.status = "reviewing";
    run.summary = undefined;
    run.maxRounds = run.round + 10;
    this.save(run);
    this.emit(run, "reopened", { why });
    await this.pullPushed(run).catch(() => {});
    this.host.append({ kind: "message", chat: run.chat, payload: { text, author: "loom", orchestra: { runId: run.id, reopened: why } } });
    void this.orchestratorTurn(run, `${text}\n\n${this.statusReport(run)}`, this.briefingOf(run));
    return run;
  }

  /**
   * Hand a goal to another machine (Phase 5, D75): stop starting anything,
   * let running turns finish (interrupting them after `graceMs`), commit every
   * worktree, and push the integration and task branches to hidden refs. The
   * returned record is what the other side needs to rebuild the run; this
   * copy becomes "moved" and read-only.
   */
  async moveOut(runId: string, where: string, opts: { graceMs?: number } = {}): Promise<{ record: OrchestraRun; refs: string[] }> {
    const run = this.mustGet(runId);
    if (run.status === "moved") throw new Error(`run ${run.id} has already moved to ${run.movedTo?.where ?? "another machine"}`);
    if (run.status === "failed" || run.status === "aborted") throw new Error(`run ${run.id} is ${run.status} — nothing to move`);
    run.moving = true;
    this.save(run);
    this.emit(run, "moving", { to: where });
    try {
      const grace = opts.graceMs ?? 120_000;
      const busy = () => this.orchestratorBusy.has(run.id) || run.tasks.some((t) => t.status === "running");
      const deadline = Date.now() + grace;
      while (busy() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
      // Out of patience: stop what's still going; each such task resumes where it left off.
      for (const t of run.tasks) {
        if (t.status !== "running") continue;
        t.status = "pending";
        t.queued.unshift("You were moved to another machine mid-task. Your work so far is committed in this worktree — continue your task where you left off.");
      }
      await this.stopAll(run);
      this.orchestratorBusy.delete(run.id);
      const refs: string[] = [];
      await this.gitLock.run(async () => {
        await commitAll(run.dir, `orchestra ${run.id}: moved to ${where}`);
        await git(["push", "-q", "-f", "origin", `${run.branch}:${runRef(run.id, "main")}`], run.dir);
        refs.push(runRef(run.id, "main"));
        for (const t of run.tasks) {
          if (!t.dir || !t.branch || !fs.existsSync(t.dir)) continue;
          await commitAll(t.dir, `orchestra ${run.id}/${t.id}: work in progress, moved to ${where}`);
          await git(["push", "-q", "-f", "origin", `${t.branch}:${runRef(run.id, t.id)}`], t.dir);
          refs.push(runRef(run.id, t.id));
        }
      });
      const record: OrchestraRun = JSON.parse(JSON.stringify({ ...run, moving: undefined, movedTo: undefined }));
      run.moving = undefined;
      run.status = "moved";
      run.movedTo = { where, at: Date.now() };
      this.save(run);
      this.forgetRun(run.id);
      this.emit(run, "moved", { to: where, refs });
      return { record, refs };
    } catch (error) {
      run.moving = undefined;
      this.rebrief.add(run.id);
      this.save(run);
      this.emit(run, "move_failed", { message: (error as Error).message });
      if (run.status === "running") this.schedule(run);
      else if (run.status === "planning" || run.status === "reviewing") {
        void this.orchestratorTurn(run, `The move failed; continue here.\n\n${this.statusReport(run)}`);
      }
      throw error;
    }
  }

  /**
   * Rebuild a moved goal here (a runner taking it, or bringing it back):
   * fetch its hidden refs, recreate the integration and task worktrees, and
   * give the orchestrator a review turn to carry on (D75, D76).
   */
  async importRun(record: OrchestraRun, opts: { from?: string; resume?: boolean } = {}): Promise<OrchestraRun> {
    const dir = this.host.projectDir;
    const id = record.id;
    const existing = this.runs.get(id);
    if (existing && !isTerminal(existing.status)) throw new Error(`run ${id} is active here already`);
    await git(["fetch", "-q", "origin", `+refs/loom/run/${id}/*:refs/remotes/loom-run/${id}/*`], dir);
    const wtRoot = path.join(orchestraWorktreeRoot(this.host.projectDir, this.host.projectId, this.host.worktreeDir?.()), id);
    // a copy left here by an earlier move goes first
    if (existing) {
      const old = [existing.dir, ...existing.tasks.map((t) => t.dir).filter((d): d is string => !!d)];
      await this.gitLock.run(async () => {
        for (const d of old) await git(["worktree", "remove", "--force", d], dir).catch(() => {});
        await git(["worktree", "prune"], dir).catch(() => {});
      });
    }
    fs.mkdirSync(wtRoot, { recursive: true });
    const integration = path.join(wtRoot, "integration");
    // The other machine's agents may not exist here: same name, else same kind,
    // else this machine's own orchestrator / first worker — and say so.
    const roster = this.host.roster();
    const swaps: string[] = [];
    const local = (agent: string, kind: string, fallback: AgentConfig | undefined): AgentConfig | null => {
      const cfg = this.resolveAgent(agent) ?? this.resolveAgent(kind) ?? fallback ?? null;
      if (cfg && cfg.kind !== kind) swaps.push(`${agent} (${kind}) → ${cfg.id} (${cfg.kind})`);
      return cfg;
    };
    const localOrch = local(record.orchestrator.agent, record.orchestrator.kind, roster.find((a) => a.role === "orchestrator") ?? roster[0]);
    const orchCfg = localOrch && record.workerDetails ? pinModel(localOrch, record.orchestrator) : localOrch;
    if (!orchCfg) throw new Error("no agent here can orchestrate this goal");
    const workerCfgs = record.workers.flatMap((id) => {
      const detail = record.workerDetails?.find((w) => w.id === id);
      const cfg = this.resolveAgent(id) ?? (detail ? local(id, detail.kind, undefined) : null);
      return cfg ? [detail ? pinWorker(cfg, detail) : cfg] : [];
    });
    const firstWorker = workerCfgs[0] ?? roster.find((a) => a.role !== "orchestrator") ?? roster[0];
    const tasks: OrchestraTask[] = [];
    await this.gitLock.run(async () => {
      await git(["worktree", "add", "-q", "-B", record.branch, integration, `refs/remotes/loom-run/${id}/main`], dir);
      for (const t of record.tasks) {
        const copy: OrchestraTask = { ...t, queued: [...t.queued], reports: [...(t.reports ?? [])], lastReport: t.lastReport ?? null };
        const wcfg = local(t.agent, t.kind, firstWorker);
        if (wcfg) {
          copy.agent = wcfg.id;
          copy.kind = wcfg.kind;
          if (!workerCfgs.some((w) => w.id === wcfg.id)) workerCfgs.push(wcfg);
        }
        const ref = `refs/remotes/loom-run/${id}/${t.id}`;
        if (t.branch && (await gitOk(["rev-parse", "--verify", ref], dir))) {
          const tdir = path.join(wtRoot, t.id);
          await git(["worktree", "add", "-q", "-B", t.branch, tdir, ref], dir);
          copy.dir = tdir;
        } else {
          delete copy.dir;
          delete copy.branch;
        }
        if (copy.status === "running") copy.status = "pending";
        copy.chat = this.host.createChat(`${t.id} · ${t.title}`.slice(0, 60)).id;
        copy.reported = false;
        tasks.push(copy);
      }
    });
    if (!workerCfgs.length && firstWorker) workerCfgs.push(firstWorker);
    const run: OrchestraRun = {
      ...record,
      orchestrator: { agent: orchCfg.id, kind: orchCfg.kind, ...modelOf(orchCfg) },
      workers: workerCfgs.map((w) => w.id),
      ...(record.workerDetails ? { workerDetails: workerCfgs.map(workerOf) } : {}),
      ...(swaps.length ? { notes: [...(record.notes ?? []), `Agents changed on the move: ${[...new Set(swaps)].join("; ")}`] } : {}),
      dir: integration,
      tasks,
      chat: this.host.createChat(`🎼 ${record.goal.slice(0, 50)}`).id,
      status: isTerminal(record.status) || record.status === "waiting_human" ? record.status : "reviewing",
      maxRounds: record.round + 20,
      moving: undefined,
      movedTo: undefined,
      updatedAt: Date.now(),
    };
    this.runs.set(id, run);
    this.workerCfgs.delete(id);
    this.save(run);
    this.host.append({ kind: "message", chat: run.chat, payload: { text: run.goal, author: "user" } });
    this.emit(run, "imported", { from: opts.from ?? "another machine", tasks: run.tasks.length });
    if (opts.resume !== false && run.status === "reviewing") {
      void this.orchestratorTurn(
        run,
        `This goal was moved here from ${opts.from ?? "another machine"}. Every task's work so far is on its branch; interrupted tasks resume where they left off.\n\n${this.statusReport(run)}`,
        this.briefingOf(run),
      );
    }
    return run;
  }

  /** The orchestrator's standing instructions, for a fresh orchestrator session. */
  private briefingOf(run: OrchestraRun): string {
    return orchestratorBriefing({
      project: this.host.projectName,
      goal: run.goal,
      workers: this.workersFor(run).map((w) => ({ ...workerOf(w), role: w.role })),
      maxParallel: run.maxParallel,
      branch: run.branch,
      ...(run.plan ? { planDir: planDir(run) } : {}),
    });
  }

  /** The branch this goal's PR is on. */
  prBranch(run: OrchestraRun): string {
    return run.from?.branch ?? run.branch;
  }

  /** Bring commits pushed to the goal's PR branch by someone else into the integration branch. */
  async pullPushed(run: OrchestraRun): Promise<void> {
    if (!run.delivered?.prUrl && !run.from) return;
    const b = this.prBranch(run);
    await this.gitLock.run(async () => {
      await git(["fetch", "-q", "origin", `+refs/heads/${b}:refs/remotes/origin/${b}`], run.dir);
      await commitAll(run.dir, `orchestra ${run.id}: orchestrator edits`);
      try {
        await git(["-c", "user.name=Loom Orchestra", "-c", "user.email=orchestra@loom.local", "merge", "--no-edit", "-q", `origin/${b}`], run.dir);
      } catch (err) {
        await git(["merge", "--abort"], run.dir).catch(() => {});
        throw err;
      }
    });
  }

  /** Record where a goal's PR stands (the landing manager owns the transitions). */
  setLanding(runId: string, patch: Partial<LandingState>): LandingState | undefined {
    const run = this.runs.get(runId);
    if (!run?.landing && !(patch.pr && patch.url)) return undefined;
    if (!run) return undefined;
    run.landing = { ...(run.landing ?? newLanding(patch.pr!, patch.url!)), ...patch, updatedAt: Date.now() };
    this.save(run);
    this.emit(run, "landing", { landing: run.landing });
    return run.landing;
  }

  private goalCap(run: OrchestraRun): number | null {
    return run.budgetUsd ?? this.host.goalBudgetUsd?.() ?? this.host.coordinator?.()?.goalBudgetUsd?.() ?? null;
  }

  /**
   * A word before the stop.
   *
   * Hearing about a budget for the first time when the goal halts is a bad way
   * to learn it exists — especially now that a queue can start goals while
   * you're elsewhere. Said once per goal.
   */
  private warnNearBudget(run: OrchestraRun): void {
    const cap = this.goalCap(run);
    if (cap === null || run.budgetWarned || run.costUsd < cap * BUDGET_WARN_AT) return;
    run.budgetWarned = true;
    this.save(run);
    this.emit(run, "alert", {
      text: `this goal has spent $${run.costUsd.toFixed(2)} of its $${cap.toFixed(2)} budget`,
      budget: { spent: run.costUsd, cap },
    });
  }

  /** D64: a goal over its cap stops asking for more work until a human says continue. */
  private overBudget(run: OrchestraRun): boolean {
    const cap = this.goalCap(run);
    this.warnNearBudget(run);
    if (cap === null || run.costUsd < cap) return false;
    if (run.budgetPaused && run.status === "waiting_human") return true;
    run.budgetPaused = true;
    run.status = "waiting_human";
    run.question =
      `This goal has spent $${run.costUsd.toFixed(2)} of its $${cap.toFixed(2)} budget. ` +
      "Running work finishes its turn; nothing new starts. Reply to continue — that allows one more budget's worth.";
    this.save(run);
    this.emit(run, "waiting", { question: run.question, budget: { spent: run.costUsd, cap } });
    return true;
  }

  /**
   * Merge the integration branch into the project's working tree.
   *
   * Explicit, never automatic: the run's work lands on its own branch, and the
   * human decides when it reaches theirs.
   */
  async apply(runId: string, taskId?: string): Promise<{ merged: string; into: string; already?: boolean }> {
    const run = this.mustGet(runId);
    if (run.status !== "completed" && run.status !== "waiting_human" && run.status !== "failed" && run.status !== "aborted") {
      throw new Error(`run ${run.id} is still ${run.status} — wait for it to finish`);
    }
    const dir = this.host.projectDir;
    const into = (await git(["rev-parse", "--abbrev-ref", "HEAD"], dir)).trim();
    if (run.race) {
      // A race applies the one entrant you picked, never all of them.
      if (run.tasks.some((t) => t.status === "running" || t.status === "pending")) {
        throw new Error("wait for the entrants to finish or abort the run before picking one");
      }
      const pick = run.tasks.find((t) => t.id === taskId);
      if (!pick) throw new Error(`pick an entrant to apply: ${run.tasks.map((t) => t.id).join(", ")}`);
      if (pick.status !== "done" || !pick.branch) throw new Error(`${pick.id} didn't finish, so there's nothing of it to apply`);
      await this.gitLock.run(async () => {
        await this.assertNoMerge(dir);
        if (run.applied) throw new Error(`${run.applied.task ?? "an entrant"} was already applied from this race`);
        try {
          await git(
            ["-c", "user.name=Loom Orchestra", "-c", "user.email=orchestra@loom.local", "merge", "--no-ff", "--no-edit", "-m", `Race ${run.id}: ${pick.agent}'s take on ${run.goal.slice(0, 50)}`, pick.branch!],
            dir,
          );
        } catch (err) {
          if (await gitOk(["rev-parse", "--verify", "MERGE_HEAD"], dir)) {
            await git(["merge", "--abort"], dir).catch(() => {});
          }
          throw new Error(`merge into ${into} failed — ${(err as Error).message}`);
        }
        run.applied = { at: Date.now(), into, task: pick.id };
      });
      run.summary = raceApplied(run);
      this.save(run);
      this.emit(run, "applied", { into, task: pick.id, agent: pick.agent });
      // Keep the branches for diff/history, but release the discarded checkouts.
      await this.gitLock.run(async () => {
        for (const task of run.tasks) {
          if (task.id !== pick.id && task.dir && fs.existsSync(task.dir)) {
            await git(["worktree", "remove", "--force", task.dir], dir);
          }
        }
      });
      return { merged: pick.branch!, into };
    }
    let already = false;
    await this.gitLock.run(async () => {
      await this.assertNoMerge(dir);
      await commitAll(run.dir, `orchestra ${run.id}: final edits`);
      // already in this branch (a worker pushed it and you pulled, or it was applied by hand):
      // record it, without a merge commit that changes nothing (field: a chain left a run "unapplied")
      const tree = async (ref: string) => (await git(["rev-parse", `${ref}^{tree}`], dir).catch(() => "")).trim();
      const contained = await git(["merge-base", "--is-ancestor", run.branch, "HEAD"], dir).then(() => true, () => false);
      const runTree = await tree(run.branch);
      if (contained || (runTree && runTree === (await tree("HEAD")))) { already = true; return; }
      try {
        const prediction = await predictMerge(dir, "HEAD", run.branch);
        if (!prediction.clean) throw new Error(`pre-merge conflict: ${prediction.detail}`);
        await git(
          ["-c", "user.name=Loom Orchestra", "-c", "user.email=orchestra@loom.local", "merge", "--no-ff", "--no-edit", "-m", `Merge orchestra run ${run.id}: ${run.goal.slice(0, 60)}`, run.branch],
          dir,
        );
      } catch (err) {
        if (await gitOk(["rev-parse", "--verify", "MERGE_HEAD"], dir)) {
          await git(["merge", "--abort"], dir).catch(() => {});
        }
        throw new Error(`merge into ${into} failed — ${(err as Error).message}`);
      }
    });
    run.applied = { at: Date.now(), into };
    this.save(run);
    this.emit(run, "applied", { into, ...(already ? { already: true } : {}) });
    return { merged: run.branch, into, ...(already ? { already: true } : {}) };
  }

  private async assertNoMerge(dir: string): Promise<void> {
    if (await gitOk(["rev-parse", "--verify", "MERGE_HEAD"], dir)) {
      throw new Error("a merge is already in progress — finish or abort it before Apply");
    }
  }

  /** What one task changed on its branch since the run began — a race entrant's diff. */
  async taskDiff(runId: string, taskId: string): Promise<string> {
    const run = this.mustGet(runId);
    const task = run.tasks.find((t) => t.id === taskId);
    if (!task) throw new Error(`no task "${taskId}" in run ${run.id}`);
    if (!task.branch) return "";
    const patch = await git(["diff", `${run.baseCommit}...${task.branch}`], this.host.projectDir).catch(() => "");
    return patch.length > 400_000 ? `${patch.slice(0, 400_000)}\n… (truncated)` : patch;
  }

  /**
   * Remove clean worktrees of runs that finished more than `days` ago.
   * Dirty worktrees stay: their branches may not contain all their work.
   */
  async sweep(days = ORCHESTRA_KEEP_DAYS, now = Date.now()): Promise<string[]> {
    const policy = readProjectConfig(this.host.projectDir)?.orchestra?.prune ?? { days, keep: 10000 };
    return (await this.pruneWorktrees(policy, false, now)).removed;
  }

  /** Age and count select finished runs; dirty checkouts and locked trees stay. */
  async pruneWorktrees(policy: { days: number; keep: number }, dryRun = true, now = Date.now()) {
    if (!Number.isFinite(policy.days) || policy.days < 0 || policy.days > 36500 || !Number.isInteger(policy.keep) || policy.keep < 0 || policy.keep > 10000) throw new Error("invalid worktree policy");
    const candidates: string[] = [], removed: string[] = [], skipped: Array<{ id: string; reason: string }> = [];
    const finished = this.list().filter(r => isTerminal(r.status) && r.dir && fs.existsSync(r.dir))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    await this.gitLock.run(async () => {
      for (const [index, run] of finished.entries()) {
        if (index < policy.keep && now - run.updatedAt < policy.days * 86_400_000) continue;
        if (!isTerminal(run.status) || run.moving) continue;
        const dirs = [...new Set([run.dir, ...run.tasks.map(t => t.dir).filter((d): d is string => !!d)])].filter(d => fs.existsSync(d));
        if (!dirs.length) continue;
        try {
          for (const dir of dirs) {
            const dirty = await git(["status", "--porcelain", "--untracked-files=all"], dir);
            if (dirty.trim()) throw new Error("uncommitted files; commit or clean them before pruning");
            const lock = (await git(["rev-parse", "--git-path", "locked"], dir)).trim();
            if (fs.existsSync(path.resolve(dir, lock))) throw new Error("worktree is locked");
          }
          if (!isTerminal(run.status) || run.moving) continue;
          candidates.push(run.id);
          if (!dryRun) {
            // Git rechecks cleanliness at removal time; never force an automatic prune.
            for (const dir of dirs) await git(["worktree", "remove", dir], this.host.projectDir);
            const root = path.dirname(run.dir);
            if (path.basename(root) === run.id && fs.existsSync(root) && !fs.readdirSync(root).length) fs.rmdirSync(root);
            removed.push(run.id);
            this.emit(run, "cleaned");
          }
        } catch (err) { skipped.push({ id: run.id, reason: err instanceof Error ? err.message : String(err) }); }
      }
    });
    return { dryRun, candidates, removed, skipped };
  }

  /** Remove a finished run's worktrees (the branch stays for the record). */
  async cleanup(runId: string): Promise<void> {
    const run = this.mustGet(runId);
    if (!isTerminal(run.status) && run.status !== "waiting_human") throw new Error("run is still active");
    await this.stopAll(run);
    const dirs = [run.dir, ...run.tasks.map((t) => t.dir).filter((d): d is string => !!d)];
    await this.gitLock.run(async () => {
      for (const d of dirs) {
        if (!fs.existsSync(d)) continue;
        if ((await git(["status", "--porcelain", "--untracked-files=all", "--ignored"], d)).trim()) {
          throw new Error(`worktree ${d} has uncommitted files — keep or commit them before cleanup`);
        }
      }
      for (const d of dirs) {
        if (fs.existsSync(d)) await git(["worktree", "remove", d], this.host.projectDir);
      }
      await git(["worktree", "prune"], this.host.projectDir).catch(() => {});
    });
    this.emit(run, "cleaned");
  }

  async shutdown(): Promise<void> {
    clearInterval(this.stallTimer);
    for (const run of this.runs.values()) {
      if (isTerminal(run.status)) continue;
      if (run.planOnly && !run.planApprovedAt && run.status === "waiting_human") {
        await this.stopAll(run);
        continue;
      }
      run.interrupted = {
        at: Date.now(),
        tasks: run.tasks.filter((t) => t.status === "running" || t.status === "pending").map((t) => t.id),
        phase: run.status,
      };
      const held = run.held;
      await this.abort(run.id, "Loom stopped while this run was going (a restart or shutdown) — what finished is on its branch, and Resume carries on from there");
      run.held = held; this.save(run);
    }
  }

  /**
   * Carry on a run Loom stopped by restarting. The tasks that were in flight
   * go back to pending in the worktrees they left (their work so far is
   * there); the orchestrator — a fresh session, so it's briefed again —
   * picks up at review when nothing was in flight.
   */
  async resume(runId: string): Promise<OrchestraRun> {
    const run = this.mustGet(runId);
    if (run.status !== "aborted" || !run.interrupted) {
      throw new Error(`run ${run.id} wasn't stopped by a restart — start the goal again instead`);
    }
    if (!run.dir || !fs.existsSync(run.dir)) throw new Error("its worktrees were cleaned up — start the goal again");
    const again = new Set(run.interrupted.tasks);
    let pending = 0;
    for (const t of run.tasks) {
      if (!again.has(t.id) || t.status !== "cancelled") continue;
      t.status = "pending";
      delete t.error;
      t.reported = false;
      pending++;
    }
    delete run.interrupted;
    delete run.finishedAt;
    delete run.error;
    run.maxRounds = Math.max(run.maxRounds, run.round + 10);
    run.updatedAt = Date.now();
    this.rebrief.add(run.id);
    this.emit(run, "resumed", { tasks: pending });
    if (pending) {
      run.status = "running";
      this.save(run);
      this.schedule(run);
    } else {
      run.status = "reviewing";
      this.save(run);
      void this.orchestratorTurn(run, `Loom restarted while this run was going, and it's carrying on now.\n\n${this.statusReport(run)}`);
    }
    return run;
  }

  /** Runs whose orchestrator restarts as a fresh session (resume) and needs its brief again. */
  private rebrief = new Set<string>();

  private mustGet(id: string): OrchestraRun {
    const run = this.runs.get(id);
    if (!run) throw new HttpError(404, `no orchestra run "${id}"`);
    return run;
  }

  private async track<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const pending = fn();
    this.operations.set(key, pending);
    try { return await pending; }
    finally { if (this.operations.get(key) === pending) this.operations.delete(key); }
  }

  private cancelled(run: OrchestraRun, task?: OrchestraTask): boolean {
    return isTerminal(run.status) || Boolean(run.moving) || this.stopping.has(run.id) || Boolean(task && (task.status !== "running" || this.skipRequests.has(`${run.id}/${task.id}`)));
  }

  private async stopAll(run: OrchestraRun): Promise<void> {
    this.stopping.add(run.id);
    const mine = (key: string) => key.startsWith(`${run.id}/`);
    try {
      this.checks.abortRun(run.id);
      for (const [key, agent] of this.live) {
        if (mine(key) && agent.busy()) await agent.interrupt().catch(() => {});
      }
      // Startup can finish after interrupt. Wait before the final stop so it cannot resurrect an adapter.
      await Promise.allSettled([...this.operations].filter(([key]) => mine(key)).map(([, pending]) => pending));
      for (const [key, agent] of [...this.live]) {
        if (!mine(key)) continue;
        this.live.delete(key);
        if (agent.busy()) await agent.interrupt().catch(() => {});
        await agent.stop().catch(() => {});
      }
    } finally { this.stopping.delete(run.id); }
  }

  // ── the orchestrator ──

  private orchestratorAgent(run: OrchestraRun): Adapter {
    const key = `${run.id}/orch`;
    let agent = this.live.get(key);
    if (agent) return agent;
    const cfg = this.resolveAgent(run.orchestrator.agent) ?? {
      id: run.orchestrator.agent,
      kind: run.orchestrator.kind,
      role: "orchestrator",
    };
    const pinned = run.workerDetails ? pinModel(cfg, run.orchestrator) : cfg;
    agent = this.host.makeAgent({ ...pinned, role: "orchestrator", options: orchestratorOptions(pinned) }, run.dir);
    this.live.set(key, agent);
    this.wire(run, agent, cfg.id, run.chat, key);
    return agent;
  }

  private async orchestratorTurn(run: OrchestraRun, text: string, briefing?: string, retry = 0): Promise<void> {
    if (this.cancelled(run)) return;
    // a resumed run's orchestrator is a fresh session: its first turn carries the instructions again
    if (!briefing && this.rebrief.delete(run.id)) briefing = this.briefingOf(run);
    if (this.overBudget(run)) return;
    if (run.round >= run.maxRounds) {
      return this.finish(run, "failed", `stopped after ${run.maxRounds} orchestrator rounds without "done"`);
    }
    text += this.takeReports(run);
    run.round++;
    this.orchestratorBusy.add(run.id);
    this.save(run);
    const key = `${run.id}/orch`;
    this.turnText.set(key, "");
    let reply = "";
    try {
      this.host.assertChatWritable?.(run.chat);
      this.host.gate(run.orchestrator.agent, this.resolveAgent(run.orchestrator.agent)?.kind ?? run.orchestrator.kind);
      const agent = this.orchestratorAgent(run);
      this.host.gate(agent.id, agent.kind);
      await this.track(key, () => agent.start());
      if (this.cancelled(run)) { this.orchestratorBusy.delete(run.id); return; }
      this.host.gate(agent.id, agent.kind);
      this.host.append({
        kind: "message",
        chat: run.chat,
        payload: { text, author: "loom", orchestra: { runId: run.id, to: "orchestrator" } },
      });
      const mcp = agent.capabilities.mcp ? writeLoomMcpSession(this.host.mcps?.(), this.host.loomTools?.() ? {
        project: this.host.projectId, api: this.host.apiUrl?.() ?? "", agent: agent.id, chat: run.chat,
      } : undefined) : null;
      try {
        await this.track(key, () => agent.send({ text, ...(briefing ? { briefing } : {}),
          ...(mcp ? { mcp: { configPath: mcp.configPath, servers: mcp.servers } } : {}) } satisfies SendInput));
      } finally { mcp?.cleanup(); }
      reply = this.turnText.get(key) ?? "";
      this.turnText.delete(key); // read once per turn; reset before the next
    } catch (err) {
      this.orchestratorBusy.delete(run.id);
      if (this.cancelled(run)) return;
      return this.finish(run, "failed", `orchestrator failed: ${(err as Error).message}`);
    }
    this.orchestratorBusy.delete(run.id);
    if (this.cancelled(run)) return;

    const actions = parseOrchestraActions(reply);
    if (actions === null) {
      if (retry < 1) {
        return this.orchestratorTurn(
          run,
          "Your reply had no ```loom actions block, so nothing ran. Reply again ending with exactly one " +
            '```loom {"actions": [...]} ``` block (see your instructions).',
          undefined,
          retry + 1,
        );
      }
      run.status = "waiting_human";
      run.question = "The orchestrator's reply had no actions Loom could read. Reply with direction to continue.";
      this.save(run);
      this.emit(run, "waiting", { question: run.question });
      return;
    }
    const human = this.pendingHuman.get(run.id);
    if (human?.length) {
      this.pendingHuman.delete(run.id);
      this.applyActions(run, actions);
      return this.orchestratorTurn(run, `The human says: ${human.join("\n")}\n\n${this.statusReport(run)}`);
    }
    this.applyActions(run, actions);
    this.flushReports(run);
  }

  private applyActions(run: OrchestraRun, actions: OrchestraAction[]): void {
    const notes: string[] = [];
    let finished: { summary: string } | null = null;
    let question: string | null = null;
    // Reserve the whole batch before allocating replacements, including forward dependencies.
    const spawns = actions.filter((a): a is Extract<OrchestraAction, { type: "spawn" }> => a.type === "spawn");
    const reserved = new Set([...run.tasks.map(t => t.id), ...spawns.map(a => a.id).filter(Boolean)]);
    const remapped = new Map<string, string>();
    for (const a of spawns) {
      const original = a.id;
      let id = (original ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16);
      const existing = run.tasks.find(t => t.id === id);
      if (!id || existing && !(existing.origin !== "human" && existing.attempts === 0 && existing.status === "pending")) {
        let n = 1;
        while (reserved.has(`t${n}`)) n++;
        id = `t${n}`;
      }
      reserved.add(id);
      if (original) remapped.set(original, id);
      a.id = id;
    }
    for (const a of spawns) a.dependsOn = (a.dependsOn ?? []).map(d => remapped.get(d) ?? d);
    const spawned = new Map<OrchestraTask, string[]>();
    for (const a of actions) {
      try {
        if (a.type === "spawn") spawned.set(this.addTask(run, a), a.dependsOn ?? []);
        else if (a.type === "send") this.followUp(run, a.task, a.message);
        else if (a.type === "cancel") this.cancelTask(run, a.task);
        else if (a.type === "ask") question = a.question;
        else if (a.type === "done") finished = { summary: a.summary };
      } catch (err) {
        notes.push(`${a.type}: ${(err as Error).message}`);
      }
    }
    for (const [task, deps] of spawned) task.dependsOn = deps.filter(d => d !== task.id && run.tasks.some(t => t.id === d));
    this.save(run);
    this.emit(run, "plan", {
      round: run.round,
      actions: actions.map((a) => a.type),
      tasks: run.tasks.map(taskSummary),
      ...(notes.length ? { rejected: notes } : {}),
    });

    if (run.planOnly && !run.planApprovedAt && run.tasks.length) {
      run.status = "waiting_human";
      run.question = "Review the task graph and prompts, then approve the plan to start workers.";
      this.save(run);
      this.emit(run, "plan_preview", { tasks: run.tasks.map(taskSummary) });
      return;
    }
    if (this.overBudget(run)) return;
    if (question) {
      run.status = "waiting_human";
      run.question = question;
      this.save(run);
      this.emit(run, "waiting", { question });
      return;
    }
    const outstanding = run.tasks.some((t) => t.status === "running" || t.status === "pending");
    // Nothing running, nothing asked, nothing new: asking again would just loop
    // to maxRounds (a scripted or real model that says "keep waiting" when there
    // is nothing to wait for). Stop and let a human steer.
    if (!actions.length && !outstanding) {
      run.status = "waiting_human";
      run.question = "Nothing is running and the orchestrator gave no next step. Reply to steer it, or tell it to finish.";
      this.save(run);
      this.emit(run, "waiting", { question: run.question });
      return;
    }
    if (finished && !outstanding) {
      return void this.finish(run, "completed", undefined, (finished as { summary: string }).summary);
    }
    if (finished && outstanding) {
      notes.push("done ignored: tasks are still running — review their results first");
    }
    if (notes.length && !outstanding) {
      // Nothing to wait for and something went wrong: tell the orchestrator now.
      void this.orchestratorTurn(run, `Some actions were rejected:\n- ${notes.join("\n- ")}\n\n${this.statusReport(run)}`);
      return;
    }
    run.status = "running";
    this.save(run);
    // Plan mode: the specs land on the integration branch BEFORE any task
    // branches from it, so every worker's worktree already has its file.
    if (run.plan && actions.some((a) => a.type === "spawn")) {
      void this.writePlan(run, "plan").then(() => this.schedule(run));
    } else {
      this.schedule(run);
    }
  }

  /** Write (or refresh) plans/<run>/ on the integration branch and commit it. */
  private async writePlan(run: OrchestraRun, why: "plan" | "final"): Promise<void> {
    try {
      await this.gitLock.run(async () => {
        const dir = path.join(run.dir, planDir(run));
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "PLAN.md"), renderPlanIndex(run));
        for (const t of run.tasks) fs.writeFileSync(path.join(dir, `${t.id}.md`), renderTaskFile(run, t));
        await git(["add", "--", planDir(run)], run.dir);
        const staged = (await git(["diff", "--cached", "--name-only"], run.dir)).trim();
        if (staged) {
          await git(
            ["-c", "user.name=Loom Orchestra", "-c", "user.email=orchestra@loom.local", "commit", "-q", "-m",
              why === "plan" ? `plan: ${run.goal.split("\n")[0]!.slice(0, 60)}` : `plan: results of orchestra ${run.id}`],
            run.dir,
          );
        }
      });
      this.emit(run, "plan_written", { dir: planDir(run), files: run.tasks.length + 1, final: why === "final" });
    } catch (err) {
      this.emit(run, "plan_failed", { error: (err as Error).message.slice(0, 300) });
    }
  }

  private addTask(run: OrchestraRun, a: Extract<OrchestraAction, { type: "spawn" }>): OrchestraTask {
    const allowed = this.workersFor(run);
    const requested = this.resolveAgent(a.agent);
    const worker = allowed.find((w) => w.id === a.agent) ??
      allowed.find((w) => w.id === requested?.id) ??
      (!/#\d+$/.test(a.agent) ? allowed.find((w) => w.kind === requested?.kind) : undefined);
    if (!worker) {
      throw new Error(`agent "${a.agent}" is not one of this run's workers (${run.workers.join(", ")})`);
    }
    const spec = parseAgentSpec(a.agent.replace(/#\d+$/, ""), this.host.roster().map((w) => w.id));
    const selection = { ...modelOf(worker),
      ...(spec.model ? { model: spec.model } : {}), ...(spec.effort ? { effort: spec.effort } : {}),
      ...(a.model ? { model: a.model } : {}), ...(a.effort ? { effort: a.effort } : {}),
    };
    if (isRemoteWorker(worker.id) && (selection.model || selection.effort)) throw new Error("model and effort overrides require a local worker");
    const cfg = pinModel(worker, selection);
    let id = (a.id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16);
    // Re-sending a spawn for a task that hasn't started revises it: that's how
    // the orchestrator answers a hold (an overlap decision, narrower touches,
    // another agent) without inventing a new task.
    const unstarted = run.tasks.find((t) => t.id === id && t.origin !== "human" && t.attempts === 0 && t.status === "pending");
    if (unstarted) {
      unstarted.title = a.title.slice(0, 120);
      unstarted.prompt = a.prompt;
      unstarted.agent = cfg.id;
      unstarted.kind = cfg.kind;
      unstarted.model = selection.model;
      unstarted.effort = selection.effort;
      if (a.touches?.length) unstarted.touches = a.touches;
      if (a.overlap) unstarted.overlap = a.overlap;
      if (a.dependsOn) unstarted.dependsOn = a.dependsOn.filter((d) => d !== id && run.tasks.some((t) => t.id === d));
      unstarted.hold = undefined;
      this.emit(run, "task", { task: taskSummary(unstarted) });
      return unstarted;
    }
    if (!id || run.tasks.some((t) => t.id === id)) id = `t${run.tasks.length + 1}`;
    while (run.tasks.some((t) => t.id === id)) id = `${id}x`;
    const deps = (a.dependsOn ?? []).filter((d) => run.tasks.some((t) => t.id === d));
    const chat = this.host.createChat(`${id} · ${a.title}`.slice(0, 60), { agentId: cfg.id });
    const task: OrchestraTask = {
      id,
      origin: "orchestrator",
      title: a.title.slice(0, 120),
      prompt: a.prompt,
      agent: cfg.id,
      kind: cfg.kind,
      ...selection,
      dependsOn: deps,
      ...(a.touches?.length ? { touches: a.touches } : {}),
      ...(a.overlap ? { overlap: a.overlap } : {}),
      ...(a.timeoutMin ? { timeoutMin: a.timeoutMin } : {}),
      status: "pending",
      chat: chat.id,
      attempts: 0,
      queued: [],
      reports: [],
      lastReport: null,
    };
    run.tasks.push(task);
    this.emit(run, "task", { task: taskSummary(task) });
    return task;
  }

  private followUp(run: OrchestraRun, taskId: string, message: string): void {
    const task = run.tasks.find((t) => t.id === taskId);
    if (!task) throw new Error(`no task "${taskId}"`);
    if (task.status === "cancelled") throw new Error(`task ${taskId} was cancelled`);
    if (task.timedOutAt) throw new Error(`task ${taskId} reached its time limit; the human must extend, reassign or skip it`);
    task.queued.push(message);
    task.reported = false;
    if (task.status !== "running") task.status = "pending";
  }

  private cancelTask(run: OrchestraRun, taskId: string): void {
    const task = run.tasks.find((t) => t.id === taskId);
    if (!task) throw new Error(`no task "${taskId}"`);
    if (task.status === "done") throw new Error(`task ${taskId} already merged`);
    task.status = "cancelled";
    this.taskEnded(run, task);
    task.reported = true;
    const live = this.live.get(`${run.id}/${task.id}`);
    if (live?.busy()) void live.interrupt().catch(() => {});
    this.emit(run, "task", { task: taskSummary(task) });
  }

  // ── scheduling ──

  private admitting = new Set<string>(); // `${run}/${task}` mid-admission
  private recheckTimers = new Map<string, ReturnType<typeof setTimeout>>();

  private schedule(run: OrchestraRun): void {
    // A dependency that failed and then recovered (the orchestrator's follow-up got it done)
    // frees the tasks that were failed only on its account: they never started, so they run now
    // (field: a timed-out task finished on its retry, but the task after it stayed failed).
    for (const task of run.tasks) {
      if (task.status !== "failed" || task.attempts > 0 || task.error !== DEPENDENCY_FAILED) continue;
      const deps = task.dependsOn.map((d) => run.tasks.find((t) => t.id === d));
      if (deps.some((d) => d && (d.status === "failed" || d.status === "cancelled"))) continue;
      task.status = "pending";
      task.error = undefined;
      task.reported = false;
      this.emit(run, "task", { task: taskSummary(task) });
    }
    if (run.held || run.status !== "running" || this.cancelled(run) || run.moving || (run.planOnly && !run.planApprovedAt)) return;
    if (this.overBudget(run)) return;
    const inFlight = run.tasks.filter((t) => t.status === "running" || this.admitting.has(`${run.id}/${t.id}`) || this.controlledStops.has(`${run.id}/${t.id}`)).length;
    let slots = run.maxParallel - inFlight;
    let waiting = false;
    for (const task of run.tasks) {
      if (slots <= 0) break;
      if (task.status !== "pending") continue;
      if (this.admitting.has(`${run.id}/${task.id}`) || this.controlledStops.has(`${run.id}/${task.id}`)) continue;
      // "decide" holds wait for the orchestrator; the rest are re-checked, not hammered
      if (task.hold?.kind === "decide") continue;
      if (task.hold && Date.now() - (task.hold.checkedAt ?? task.hold.since) < RECHECK_MS) {
        waiting = true;
        continue;
      }
      const deps = task.dependsOn.map((d) => run.tasks.find((t) => t.id === d));
      if (deps.some((d) => d && (d.status === "failed" || d.status === "cancelled"))) {
        task.status = "failed";
        task.error = DEPENDENCY_FAILED;
        task.reported = false;
        this.emit(run, "task", { task: taskSummary(task) });
        continue;
      }
      if (!deps.every((d) => !d || d.status === "done")) continue;
      const limit = run.kindLimits?.[task.kind];
      if (limit !== undefined && run.tasks.filter(t => t.kind === task.kind && (t.status === "running" || this.admitting.has(`${run.id}/${t.id}`) || this.controlledStops.has(`${run.id}/${t.id}`))).length >= limit) continue;
      slots--;
      const key = `${run.id}/${task.id}`;
      const turn = this.admitAndRun(run, task);
      this.taskTurns.set(key, turn);
      void turn.finally(() => { if (this.taskTurns.get(key) === turn) this.taskTurns.delete(key); });
    }
    this.save(run);
    if (waiting || run.tasks.some((t) => t.status === "pending" && t.hold && t.hold.kind !== "decide")) this.armRecheck(run);
    this.maybeReview(run);
  }

  private armRecheck(run: OrchestraRun): void {
    if (this.recheckTimers.has(run.id)) return;
    const t = setTimeout(() => {
      this.recheckTimers.delete(run.id);
      if (!isTerminal(run.status)) this.schedule(run);
    }, RECHECK_MS);
    t.unref?.();
    this.recheckTimers.set(run.id, t);
  }

  /** Something the team coordinator watches changed (a lease freed, a PR merged): look again now. */
  recheck(runId: string): void {
    const run = this.runs.get(runId);
    if (!run || run.status !== "running") return;
    for (const t of run.tasks) if (t.hold && t.hold.kind !== "decide") t.hold.checkedAt = 0;
    this.schedule(run);
  }

  /**
   * Stop a running task and hold it (D33: drift into someone's hard zone).
   * It keeps its worktree and session; when the hold clears it resumes with a
   * "continue" follow-up instead of starting over.
   */
  pauseTask(runId: string, taskId: string, hold: TaskHold): void {
    const run = this.runs.get(runId);
    const task = run?.tasks.find((t) => t.id === taskId);
    if (!run || !task || task.status !== "running") return;
    task.status = "pending";
    task.hold = hold;
    task.queued.unshift(
      `You were paused: ${hold.reason}. It's clear now — continue your task where you left off, and stay out of the area you were paused for unless you must.`,
    );
    const live = this.live.get(`${run.id}/${task.id}`);
    if (live?.busy()) void live.interrupt().catch(() => {});
    this.save(run);
    this.emit(run, "task", { task: taskSummary(task) });
    this.emit(run, "task_held", { taskId: task.id, hold }, task.chat);
  }

  /**
   * The owner says stop waiting (D32): a `wait:` hold is released and the task
   * proceeds alongside the other goal, with the reason on record.
   */
  stopWaiting(runId: string, taskId: string): OrchestraTask {
    const run = this.mustGet(runId);
    const task = run.tasks.find((t) => t.id === taskId);
    if (!task) throw new Error(`no task "${taskId}"`);
    if (task.hold?.kind !== "wait") throw new Error(`task ${taskId} isn't waiting on another goal`);
    task.overlap = `proceed:the owner stopped waiting on ${task.hold.runId ?? "the other goal"}`;
    task.hold = undefined;
    this.save(run);
    this.emit(run, "task", { task: taskSummary(task) });
    this.schedule(run);
    return task;
  }

  /** A team fact for the orchestrator's next review (D33, D34). */
  addNote(runId: string, note: string): void {
    const run = this.runs.get(runId);
    if (!run || isTerminal(run.status)) return;
    run.notes = [...(run.notes ?? []), note.slice(0, 1000)].slice(-20);
    this.save(run);
  }

  /** Ask the team coordinator (if any) whether this task may start, then start it. */
  private async admitAndRun(run: OrchestraRun, task: OrchestraTask): Promise<void> {
    const coord = this.host.coordinator?.();
    if (!coord) return this.runTask(run, task);
    const key = `${run.id}/${task.id}`;
    this.admitting.add(key);
    let a: Admission;
    try {
      a = await this.track(key, () => coord.admit(run, task));
    } catch (err) {
      a = { go: false, hold: { kind: "capacity", reason: `team hub unreachable: ${(err as Error).message}`, since: Date.now() } };
    }
    this.admitting.delete(key);
    if (run.held || isTerminal(run.status) || run.status !== "running" || run.moving || this.stopping.has(run.id) || task.status !== "pending" || this.overBudget(run)) return;
    if (!a.go) {
      const was = task.hold?.reason;
      task.hold = { ...a.hold, since: task.hold?.since ?? a.hold.since, checkedAt: Date.now() };
      task.reported = false;
      this.save(run);
      if (was !== task.hold.reason) {
        this.emit(run, "task", { task: taskSummary(task) });
        this.emit(run, "task_held", { taskId: task.id, hold: task.hold }, task.chat);
      }
      this.schedule(run);
      return;
    }
    task.hold = undefined;
    if (a.note) this.addNote(run.id, a.note);
    if (a.rebase) {
      this.admitting.add(key);
      try {
        await this.track(key, () => this.syncWithBase(run));
      } catch (err) {
        task.hold = { kind: "decide", reason: `couldn't bring fresh ${run.baseBranch ?? "main"} into the goal before starting: ${(err as Error).message}`, since: Date.now() };
        this.save(run);
        this.emit(run, "task", { task: taskSummary(task) });
        this.maybeReview(run);
        return;
      } finally { this.admitting.delete(key); }
    }
    if (run.held || run.status !== "running" || task.status !== "pending" || this.overBudget(run)) return;
    return this.runTask(run, task);
  }

  /**
   * Bring the base branch's latest into the integration branch (D30): a task
   * that waited for a teammate's PR must build on the merged code.
   */
  private async syncWithBase(run: OrchestraRun): Promise<void> {
    const base = run.baseBranch;
    if (!base) return;
    await this.gitLock.run(async () => {
      await git(["fetch", "-q", "origin", base], run.dir).catch(() => {});
      const ref = (await gitOk(["rev-parse", "--verify", `origin/${base}`], run.dir)) ? `origin/${base}` : base;
      await commitAll(run.dir, `orchestra ${run.id}: orchestrator edits`);
      try {
        await git(["-c", "user.name=Loom Orchestra", "-c", "user.email=orchestra@loom.local", "merge", "--no-edit", "-q", ref], run.dir);
      } catch (err) {
        await git(["merge", "--abort"], run.dir).catch(() => {});
        throw err;
      }
    });
    this.emit(run, "synced", { with: base });
  }

  /** When nothing can move without the orchestrator, give it a turn. */
  private maybeReview(run: OrchestraRun): void {
    if (run.held || run.status !== "running" || this.cancelled(run) || this.orchestratorBusy.has(run.id)) return;
    if (run.tasks.some((t) => t.status === "running" || this.admitting.has(`${run.id}/${t.id}`) || this.controlledStops.has(`${run.id}/${t.id}`))) return;
    const blocked = run.tasks.find(t => t.status === "needs_input" && (t.timedOutAt || (t.checkFailures ?? 0) > (run.checkRounds ?? 2)));
    if (blocked) {
      run.status = "waiting_human"; run.question = `${blocked.id}: ${blocked.error ?? "needs your decision"}`;
      this.save(run); this.emit(run, "waiting", { question: run.question }); return;
    }
    if (run.race) {
      // A race has no reviewer: it's over when every entrant has finished.
      if (run.tasks.some((t) => t.status === "pending")) return;
      const done = run.tasks.filter((t) => t.status === "done").length;
      void this.finish(run, "completed", undefined, `${done} of ${run.tasks.length} finished — ${PICK_ONE}`);
      return;
    }
    const ready = (t: OrchestraTask) =>
      t.status === "pending" && t.dependsOn.every((d) => run.tasks.find((x) => x.id === d)?.status === "done");
    if (run.tasks.some((t) => ready(t) && !t.hold)) return;
    // Waiting on teammates (a PR, a zone, capacity) is not a reason to wake
    // the orchestrator — unless something needs its decision.
    const needsDecision = run.tasks.some((t) => ready(t) && t.hold?.kind === "decide");
    if (!needsDecision && run.tasks.some((t) => ready(t) && t.hold)) return;
    run.status = "reviewing";
    this.save(run);
    this.emit(run, "reviewing", { round: run.round + 1 });
    void this.orchestratorTurn(run, this.statusReport(run));
  }

  /** The report the orchestrator reviews: every task's outcome since last time. */
  statusReport(run: OrchestraRun): string {
    const lines = [`Status of orchestra run ${run.id} (integration branch ${run.branch}):`];
    for (const t of run.tasks) {
      const head = `\n### ${t.id} · ${t.title} — ${t.status.toUpperCase()} (worker: ${t.agent}, model: ${t.model ?? "provider default"}${t.effort ? `, effort: ${t.effort}` : ""}, attempts: ${t.attempts})`;
      lines.push(head);
      if (t.lastReport) lines.push(`Latest progress (${t.lastReport.kind}): ${t.lastReport.text}`);
      if (t.reported && (t.status === "done" || t.status === "cancelled")) {
        lines.push("(already reviewed)");
        continue;
      }
      if (t.files?.length) lines.push(`Files changed: ${t.files.slice(0, 30).join(", ")}${t.files.length > 30 ? " …" : ""}`);
      if (t.status === "conflict") {
        lines.push(
          `Its branch ${t.branch} conflicts with the integration branch. To fix, send it a follow-up asking it to ` +
            `run \`git merge ${run.branch}\` in its worktree, resolve the conflicts, and verify.`,
        );
      }
      if (t.hold) {
        lines.push(`On hold (${t.hold.kind}): ${t.hold.reason}`);
        if (t.hold.kind === "decide") {
          lines.push(
            `Answer by re-sending the spawn for ${t.id} (same id) with "overlap": "wait:<goal id>" (start after that ` +
              `teammate's PR merges), "narrow" (with revised, non-overlapping "touches"), or "proceed:<why it's safe>"; ` +
              `or give it "touches" / another agent as the reason says.`,
          );
        }
      }
      if (t.status === "needs_input") {
        lines.push(
          `${t.id} is waiting on an answer. Reply to it with a \`send\` action (task "${t.id}") — it resumes in the same worktree — ` +
            `or, if only the human can answer, use \`ask\`.`,
        );
      }
      if (t.error) lines.push(`Error: ${t.error}`);
      if (t.result) lines.push(`Worker report:\n${t.result}`);
      t.reported = true;
    }
    if (run.notes?.length) {
      lines.push("\n## From your team");
      for (const n of run.notes) lines.push(`- ${n}`);
      run.notes = [];
    }
    lines.push(
      "\nReview the results (the integration branch in your working directory has every merged task). " +
        "Reply with your next actions — follow-ups, new tasks, or done.",
    );
    this.save(run);
    return lines.join("\n");
  }

  private taskEnded(run: OrchestraRun, task: OrchestraTask): void {
    if (!task.timedOutAt) task.deadlineAt = undefined;
    task.stalledAt = undefined;
    if (!task.attempts || run.timeline?.some(e => e.taskId === task.id && e.attempt === task.attempts && e.phase === "task_finished")) return;
    task.finishedAt = Date.now();
    this.emit(run, "task_finished", { taskId: task.id, status: task.status, files: task.files ?? [] }, task.chat);
  }

  private async runTask(run: OrchestraRun, task: OrchestraTask): Promise<void> {
    if (run.held || isTerminal(run.status) || run.moving || this.stopping.has(run.id) || task.status !== "pending") return;
    task.status = "running";
    task.attempts++;
    task.startedAt = Date.now();
    task.finishedAt = undefined;
    const minutes = task.extendedMinutes ?? run.taskMinutes;
    task.deadlineAt = minutes ? Date.now() + minutes * 60_000 : undefined;
    delete task.extendedMinutes;
    this.progress(run, task);
    task.error = undefined;
    this.save(run);
    this.emit(run, "task", { task: taskSummary(task) });
    this.emit(run, "task_started", { taskId: task.id, agent: task.agent, title: task.title, model: task.model, effort: task.effort }, task.chat);

    const key = `${run.id}/${task.id}`;
    try {
      this.host.assertChatWritable?.(task.chat);
      if (!isRemoteWorker(task.agent)) this.host.gate(task.agent, task.kind);
      if (!task.dir) {
        const slug = task.id;
        const branch = `${run.branch.replace(/\/main$/, "")}/${slug}`;
        const dir = path.join(path.dirname(run.dir), slug);
        await this.track(key, () => this.gitLock.run(async () => {
          if (this.cancelled(run, task)) return;
          // Branch from the integration tip, so dependencies' work is there.
          const tip = (await git(["rev-parse", "HEAD"], run.dir)).trim();
          if (this.cancelled(run, task)) return;
          await createWorktree(this.host.projectDir, dir, branch, tip);
        }));
        if (fs.existsSync(dir)) {
          task.branch = branch;
          task.dir = dir;
          this.save(run);
        }
      }
      if (this.cancelled(run, task)) return;
      if (isRemoteWorker(task.agent)) {
        await this.runRemoteTask(run, task);
        if ((task.status as TaskStatus) === "cancelled" || isTerminal(run.status)) return;
        if (await this.checkTask(run, task)) await this.track(key, () => this.integrate(run, task));
      } else if (!(await this.runLocalTurn(run, task, key))) return;
    } catch (err) {
      if (err instanceof SecretScanError) task.secrets = err.findings;
      if (run.race) await this.snapshotRaceTask(run, task).catch(() => {});
      if ((task.status as TaskStatus) !== "cancelled" && !task.timedOutAt) {
        task.status = "failed";
        task.error = (err as Error).message.slice(0, 1000);
      }
    }
    if ((task.status as TaskStatus) === "done" && task.queued.length) task.status = "pending";
    task.finishedAt = Date.now();
    if (!task.timedOutAt) task.deadlineAt = undefined;
    // Only a successfully scanned retry resolves an earlier safety failure.
    if ((task.status as TaskStatus) === "done") delete task.secrets;
    task.reported = false;
    this.save(run);
    this.emit(run, "task", { task: taskSummary(task) });
    this.taskEnded(run, task);
    if ((task.status as TaskStatus) === "done") this.host.coordinator?.()?.onTaskDone?.(run, task);
    this.schedule(run);
  }

  /**
   * One turn of a local worker on its task, through to integration. False when the
   * task stopped short (cancelled, paused, or the worker asked a question and the
   * task already reported itself) — runTask then has nothing more to record.
   */
  private async runLocalTurn(run: OrchestraRun, task: OrchestraTask, key: string): Promise<boolean> {
    if (this.cancelled(run, task)) return false;
    let agent = this.live.get(key);
    const freshSession = !agent;
    if (!agent) {
      const base = this.workersFor(run).find((w) => w.id === task.agent) ?? this.resolveAgent(task.agent) ?? { id: task.agent, kind: task.kind, role: "worker" };
      const cfg = run.workerDetails || task.model || task.effort ? pinModel(base, task) : base;
      agent = this.host.makeAgent({
        ...cfg,
        role: "worker",
        options: {
          ...cfg.options,
          env: { ...(cfg.options?.env as Record<string, string> | undefined), ...this.workerEnvironment(run.id, task.id) },
        },
      }, task.dir!);
      this.live.set(key, agent);
      this.wire(run, agent, cfg.id, task.chat, key);
      await this.track(key, () => agent!.start());
    }
    if (this.cancelled(run, task)) return false;

    // The first attempt always sends the task itself — a follow-up the
    // orchestrator queued in the same breath waits its turn behind it.
    const first = task.attempts === 1;
    // A later attempt sends the orchestrator's next follow-up. With none
    // queued, this is a task picking back up after Loom restarted (resume,
    // or a goal moved here): say so, and give it the task again — its
    // session is new, its worktree still has everything it did.
    const followUp = first ? undefined : task.queued.shift();
    const text =
      first
        ? task.prompt
        : (followUp ??
          `Loom was restarted while you were on this task (${task.title}). Everything you'd done is still in this worktree. ` +
            `Check where it stands, finish the task, and report back.\n\nThe task, again:\n${task.prompt}`);
    const prompt = this.host.append({
      kind: "message",
      chat: task.chat,
      payload: { text, author: first ? "orchestrator" : "orchestrator", orchestra: { runId: run.id, taskId: task.id } },
    });
    this.turnText.set(key, "");
    const briefing = first || freshSession
      ? workerBriefing({
          project: this.host.projectName,
          runGoal: run.goal,
          task,
          branch: task.branch!,
          brain: await this.track(key, async () => this.host.briefingFor(task.prompt, task.agent, task.touches ?? task.files ?? [])),
          ...(run.plan ? { planFile: `${planDir(run)}/${task.id}.md` } : {}),
        })
      : undefined;
    if (this.cancelled(run, task)) return false;
    this.host.gate(task.agent, task.kind);
    const memory = await this.host.memoryForTurn?.(text, task.agent, task.chat, prompt.id);
    const fullBriefing = [memory?.briefing, briefing, ...(run.workerNotes ?? []).map(n => `Note from the human: ${n}`)].filter(Boolean).join("\n\n");
    const mcp = agent.capabilities.mcp && this.host.apiUrl?.() ? writeLoomMcpSession(this.host.mcps?.(), {
      project: this.host.projectId, api: this.host.apiUrl(), run: run.id, task: task.id,
    }) : null;
    try {
      memory?.record();
      await this.track(key, () => agent!.send({ text, chat: task.chat, ...(fullBriefing ? { briefing: fullBriefing } : {}), ...(task.timeoutMin ? { timeoutMs: task.timeoutMin * 60_000 } : {}),
        ...(mcp ? { mcp: { configPath: mcp.configPath, servers: mcp.servers } } : {}) }));
    } finally { mcp?.cleanup(); }
    if (isTerminal(run.status) || this.stopping.has(run.id) || (task.status as TaskStatus) === "cancelled" || task.timedOutAt || this.skipRequests.has(key)) return false;
    // paused mid-turn (pauseTask): not finished, nothing to integrate yet
    if ((task.status as TaskStatus) === "pending") {
      this.schedule(run);
      return false;
    }

    const reply = (this.turnText.get(key) ?? "").trim();
    this.turnText.delete(key); // kept on the task (task.result), not here, once the turn is read
    task.result = reply.length > RESULT_CHARS ? `${reply.slice(0, RESULT_CHARS)}\n… (truncated)` : reply || "(no report)";
    const turnError = this.lastError.get(key);
    this.lastError.delete(key);
    const asked = this.workerQuestion.get(key);
    this.workerQuestion.delete(key);
    if (asked) {
      // Its work so far stays in the worktree, unmerged; the orchestrator
      // answers with a `send` (the task resumes there) or asks the human.
      if (run.race) await this.snapshotRaceTask(run, task);
      task.status = "needs_input";
      task.result = `The worker stopped to ask: ${asked}${reply ? `\n\nWhat it said before asking:\n${task.result}` : ""}`;
      task.finishedAt = Date.now();
      task.reported = false;
      this.save(run);
      this.emit(run, "task", { task: taskSummary(task) });
      this.taskEnded(run, task);
      this.schedule(run);
      return false;
    }
    if (turnError) task.error = turnError;

    // A turn that errored and said nothing died — it is not "done", and a
    // task depending on it must not start on top of it. (An error event
    // alongside a real report is a warning the orchestrator gets to read.)
    if (turnError && !reply) {
      if (run.race) await this.snapshotRaceTask(run, task);
      task.status = "failed";
    } else if (task.queued.length) {
      // The orchestrator already queued a follow-up: keep going on the same
      // worktree before merging.
      task.status = "pending";
    } else if (await this.checkTask(run, task)) {
      await this.track(key, () => this.integrate(run, task));
    }
    return true;
  }

  /**
   * A team:<kind> task: a teammate's machine runs it with its own agent from this
   * task's starting commit, pushes its work to a ref on origin, and the commits come
   * back onto the task's branch here — then it integrates like any other task.
   */
  private async runRemoteTask(run: OrchestraRun, task: OrchestraTask): Promise<void> {
    const coord = this.host.coordinator?.();
    if (!coord?.runRemote) throw new Error("no teammate's machine can take this task (Loom Teams isn't set up here)");
    const base = (await this.track(`${run.id}/${task.id}`, () => git(["rev-parse", "HEAD"], task.dir!))).trim();
    if (this.cancelled(run, task)) return;
    // a later attempt is the orchestrator's follow-up, on top of what the first one did
    const followUp = task.attempts > 1 ? task.queued.shift() : undefined;
    const prompt = followUp
      ? `${followUp}\n\n(Your earlier work on this task is already in this branch. The task, for context:\n${task.prompt})`
      : task.prompt;
    this.host.append({ kind: "message", chat: task.chat, payload: { text: followUp ?? task.prompt, author: "orchestrator", orchestra: { runId: run.id, taskId: task.id } } });
    this.host.append({ kind: "status", chat: task.chat, payload: { state: "team_task", runId: run.id, taskId: task.id,
      text: `Sent to a teammate's machine (${task.kind}) — it runs there with their agent and comes back here to merge.` } });
    const res = await coord.runRemote(run, task, base, [prompt, ...(run.workerNotes ?? []).map(n => `Note from the human: ${n}`)].join("\n\n"));
    if (typeof res.costUsd === "number" && Number.isFinite(res.costUsd) && res.costUsd >= 0) {
      run.costUsd += res.costUsd;
      task.costUsd = (task.costUsd ?? 0) + res.costUsd;
      this.save(run);
    }
    await this.gitLock.run(async () => {
      await git(["fetch", "-q", "origin", res.ref], task.dir!);
      await git(["merge", "-q", "--ff-only", "FETCH_HEAD"], task.dir!);
    });
    task.result = `${res.by ? `Done on ${res.by}'s machine. ` : ""}${res.summary || "(no report)"}`.slice(0, RESULT_CHARS);
    if (res.files.length) task.files = res.files;
    this.host.append({ kind: "message", agentId: task.agent, chat: task.chat,
      payload: { text: task.result, orchestra: { runId: run.id, taskId: task.id }, ...(res.costUsd !== undefined ? { costUsd: res.costUsd } : {}) } });
  }

  private lastError = new Map<string, string>();
  /** `${run}/${task}` → the question a worker stopped to ask mid-turn. */
  private workerQuestion = new Map<string, string>();

  /** Preserve partial answers too, so failed/question entrants have the same diff contract. */
  private async snapshotRaceTask(run: OrchestraRun, task: OrchestraTask): Promise<void> {
    if (!task.dir) {
      task.diffStat = { files: 0, insertions: 0, deletions: 0 };
      return;
    }
    const dir = task.dir;
    await this.gitLock.run(async () => {
      await commitAll(dir, taskCommitMessage(run, task, this.host.member?.() ?? null));
      task.files = (await git(["diff", "--name-only", `${run.baseCommit}...HEAD`], dir)).split("\n").filter(Boolean);
      const stat = await git(["diff", "--shortstat", `${run.baseCommit}...HEAD`], dir);
      task.diffStat = {
        files: task.files.length,
        insertions: Number(/(\d+) insertion/.exec(stat)?.[1] ?? 0),
        deletions: Number(/(\d+) deletion/.exec(stat)?.[1] ?? 0),
      };
      task.lines = task.diffStat.insertions + task.diffStat.deletions;
    });
  }

  private async integrate(run: OrchestraRun, task: OrchestraTask): Promise<void> {
    if (task.queued.length && !this.cancelled(run, task)) { task.status = "pending"; return; }
    const dir = task.dir!;
    if (run.race) {
      // An entrant's work stays on its own branch, to be compared, not merged.
      await this.snapshotRaceTask(run, task);
      if (isTerminal(run.status) || task.status !== "running") return;
      task.status = "done";
      return;
    }
    await this.gitLock.run(async () => {
      await commitAll(dir, taskCommitMessage(run, task, this.host.member?.() ?? null));
      const fork = (await git(["merge-base", run.branch, task.branch!], dir)).trim();
      const files = [...new Set([...(task.files ?? []), ...(await git(["diff", "--name-only", fork, "HEAD"], dir)).split("\n").filter(Boolean)])];
      task.files = files;
      const stat = await git(["diff", "--shortstat", fork, "HEAD"], dir);
      task.diffStat = {
        files: files.length,
        insertions: (task.mergedDiffStat?.insertions ?? 0) + Number(/(\d+) insertion/.exec(stat)?.[1] ?? 0),
        deletions: (task.mergedDiffStat?.deletions ?? 0) + Number(/(\d+) deletion/.exec(stat)?.[1] ?? 0),
      };
      // Anything the orchestrator left lying in the integration tree would
      // block the merge; record it rather than lose it.
      await commitAll(run.dir, `orchestra ${run.id}: orchestrator edits`);
      if (isTerminal(run.status) || task.status !== "running") return;
      try {
        const prediction = await predictMerge(run.dir, "HEAD", task.branch!);
        if (!prediction.clean) throw new Error(`pre-merge conflict: ${prediction.detail}`);
        if (this.cancelled(run, task)) return;
        await git(
          ["-c", "user.name=Loom Orchestra", "-c", "user.email=orchestra@loom.local", "merge", "--no-ff", "--no-edit", "-m", `orchestra ${task.id}: ${task.title}`, task.branch!],
          run.dir,
        );
        if (isTerminal(run.status) || task.status !== "running") return;
        task.status = "done";
        task.mergedDiffStat = { insertions: task.diffStat.insertions, deletions: task.diffStat.deletions };
        task.mergeCommit = (await git(["rev-parse", "HEAD"], run.dir)).trim();
        const stat = await git(["diff", "--shortstat", `${task.mergeCommit}^1`, task.mergeCommit], run.dir).catch(() => "");
        task.lines = [...stat.matchAll(/(\d+) (?:insertion|deletion)/g)].reduce((n, m) => n + Number(m[1]), 0);
      } catch (err) {
        await git(["merge", "--abort"], run.dir).catch(() => {});
        if (err instanceof SecretScanError) throw err;
        task.status = "conflict";
        task.error = `merge conflict: ${(err as Error).message.slice(0, 400)}`;
      }
    });
    if (task.status === "needs_input") return;
    if (task.status === "done" && /\?\s*$/.test(task.result ?? "") && !task.files?.length) {
      // Ended on a question and changed nothing: it's asking, not done.
      task.status = "needs_input";
    }
  }

  // ── event wiring ──

  private wire(run: OrchestraRun, agent: Adapter, agentId: string, chat: string, key: string): void {
    const task = run.tasks.find(t => `${run.id}/${t.id}` === key);
    let turnCost: number | undefined;
    let stream = "";
    let streamed: Omit<OrchestraReport, "at">[] = [];
    let reportAttempt = task?.attempts;
    const resetReportTurn = () => {
      if (reportAttempt === task?.attempts) return;
      reportAttempt = task?.attempts;
      stream = "";
      streamed = [];
    };
    const record = (report: Omit<OrchestraReport, "at">) => {
      if (task && task.status === "running" && !isTerminal(run.status) && !run.moving) this.report(run.id, task.id, report);
    };
    agent.onStream?.((d) => {
      if (task && d.text) this.progress(run, task);
      this.host.stream?.({ agentId, chat, ...d });
      if (!task || d.reasoning) return;
      resetReportTurn();
      stream += d.text;
      let consumed = 0;
      for (const block of stream.matchAll(WORKER_REPORT_BLOCK)) {
        for (const report of parseWorkerReports(block[0])) { record(report); streamed.push(report); }
        consumed = block.index! + block[0].length;
      }
      stream = stream.slice(consumed);
      stream = stream.slice(-20_000);
    });
    agent.onEvent((e) => {
      if (task && ["message", "tool_call", "file_edit"].includes(e.kind)) this.progress(run, task);
      const p = e.payload as Record<string, unknown>;
      if (e.kind === "message" && !p.reasoning && p.role !== "user") {
        if (task) {
          resetReportTurn();
          // The final message repeats streamed text; each occurrence counts only once.
          for (const report of parseWorkerReports(String(p.text ?? ""))) {
            const i = streamed.findIndex(r => r.kind === report.kind && r.text === report.text);
            if (i >= 0) streamed.splice(i, 1);
            else record(report);
          }
          stream = "";
          streamed = [];
        }
        const prev = this.turnText.get(key) ?? "";
        this.turnText.set(key, capTurnText(`${prev}\n${String(p.text ?? "")}`));
      }
      if (e.kind === "error") this.lastError.set(key, String(p.message ?? "error"));
      // A worker that stops mid-turn to ask (opencode's question tool, a CLI's
      // permission prompt) would wait forever for an answer nobody gives — the
      // goal hung (found by the real-product e2e run). Take the question up to
      // the orchestrator: stop the turn, and the task ends as needs_input.
      if (e.kind === "needs_input" && !key.endsWith("/orch") && !this.workerQuestion.has(key)) {
        this.workerQuestion.set(key, String(p.question ?? "the worker needs input").slice(0, 500));
        void agent.interrupt().catch(() => {});
      }
      if (e.kind === "file_edit" && !key.endsWith("/orch") && typeof p.path === "string") {
        const task = run.tasks.find((t) => `${run.id}/${t.id}` === key);
        if (task) this.host.coordinator?.()?.onEdit?.(run, task, p.path);
      }
      if (e.kind === "status" && p.state === "turn_cost" && typeof p.costUsd === "number") turnCost = p.costUsd;
      const terminal = e.kind === "run_complete" || e.kind === "error" || (e.kind === "status" && p.state === "interrupted");
      const selection = task ?? run.orchestrator;
      const event = this.host.append({
        kind: e.kind,
        agentId,
        chat,
        payload: { ...p, ...(terminal ? { adapter: selection.kind, model: p.model ?? selection.model,
          ...(turnCost !== undefined && p.costUsd === undefined ? { costUsd: turnCost } : {}) } : {}), orchestra: { runId: run.id, ...(key.endsWith("/orch") ? { role: "orchestrator" } : { taskId: key.split("/")[1] }) } },
      });
      if (e.kind === "status" && p.state === "turn_cost") {
        const usd = Number(p.costUsd ?? 0);
        if (Number.isFinite(usd) && usd >= 0) {
          run.costUsd += usd;
          const task = run.tasks.find((t) => `${run.id}/${t.id}` === key);
          if (task) task.costUsd = (task.costUsd ?? 0) + usd;
          this.save(run);
        }
      }
      if (terminal) turnCost = undefined;
      this.host.observe(event);
    });
  }

  /** A finished or aborted run's per-turn scratch (reply text, errors, questions) goes with it. */
  private forgetRun(runId: string): void {
    this.reportTokens.delete(runId);
    clearTimeout(this.reportTimers.get(runId));
    this.reportTimers.delete(runId);
    this.pendingReports.delete(runId);
    const prefix = `${runId}/`;
    for (const map of [this.turnText, this.lastError, this.workerQuestion] as Map<string, string>[])
      for (const k of [...map.keys()]) if (k.startsWith(prefix)) map.delete(k);
  }

  private async finish(run: OrchestraRun, status: "completed" | "failed", error?: string, summary?: string): Promise<void> {
    if (this.finishing.has(run.id)) return;
    this.finishing.add(run.id);
    try { await this.finishRun(run, status, error, summary); }
    finally { this.finishing.delete(run.id); }
  }

  private async finishRun(run: OrchestraRun, status: "completed" | "failed", error?: string, summary?: string): Promise<void> {
    if (status === "completed" && run.tasks.some(t => t.secrets?.length)) {
      status = "failed";
      error = "secrets in the run's changes — not applied";
      summary = undefined;
    }
    // Do the slow parts first, then flip the status and announce it in one
    // synchronous step: a client that sees "completed" must also find the
    // completed event (polling status in the gap raced this).
    await this.stopAll(run);
    this.forgetRun(run.id);
    if (run.plan) {
      // The plan's final state — statuses and results — rides the branch too.
      const final = { ...run, status, ...(error ? { error } : {}), ...(summary ? { summary } : {}) };
      await this.writePlan(final as OrchestraRun, "final");
    }
    const commits = await git(["rev-list", "--count", `${run.baseCommit}..${run.branch}`], this.host.projectDir).catch(() => "0");
    // Aborted while we were finishing up: the human's abort stands.
    if (run.status === "aborted") return;
    run.status = status;
    run.held = false;
    run.finishedAt = Date.now();
    if (error) run.error = error;
    if (summary) run.summary = summary;
    this.save(run);
    this.emit(run, status, {
      ...(summary ? { summary } : {}),
      ...(error ? { error } : {}),
      branch: run.branch,
      commits: Number(commits.trim()) || 0,
      tasks: run.tasks.map(taskSummary),
      costUsd: run.costUsd,
      ...(run.race ? { race: true } : {}),
      ...(run.compare ? { compare: true } : {}),
    });
    if (status === "completed" && run.webhookUrl && !run.webhookDelivery) {
      run.webhookDelivery = { at: Date.now(), state: "pending" };
      this.save(run);
      void sendCompletionWebhook(this.host.projectDir, this.host.projectId, run).then(() => {
        run.webhookDelivery = { at: Date.now(), state: "sent" };
      }).catch(err => {
        run.webhookDelivery = { at: Date.now(), state: "failed", error: (err as Error).message };
      }).finally(() => { this.save(run); this.emit(run, "webhook", { delivery: run.webhookDelivery }); });
    }
    if (summary && run.race) {
      // nobody led a race, so Loom says how it ended
      this.host.append({
        kind: "message",
        chat: run.chat,
        payload: { text: `🏁 Race finished — ${summary} They're side by side in the Orchestra tab.`, author: "loom", orchestra: { runId: run.id, role: "summary" } },
      });
    } else if (summary) {
      this.host.append({
        kind: "message",
        agentId: run.orchestrator.agent,
        chat: run.chat,
        payload: { text: `**Orchestra complete.** ${summary}\n\nAll work is on branch \`${run.branch}\` — apply it to merge into your branch.`, orchestra: { runId: run.id, role: "summary" } },
      });
    }
    this.host.coordinator?.()?.onRunEnd?.(run);
    // A goal that already has a PR (a fix round, an adopted goal) always goes back to that PR.
    // A race's integration branch is empty until you pick an entrant.
    if (status === "completed" && !run.race) await this.deliver(run, run.from || run.delivered?.prUrl ? "pr" : undefined);
  }

  /**
   * Do what the project's git delivery policy says with a completed run:
   * nothing, merge it in, merge and push, or push its branch and open a PR.
   * A failure here never un-completes the run — the work is safe on its
   * branch — it's reported, and the manual Apply is still there.
   */
  /**
   * D59: where a big goal's stack is cut — tasks in the order they merged into
   * the integration branch, sliced by size (cutStack). Null when unknowable.
   */
  private async stackSlices(run: OrchestraRun): Promise<MergedTask[][] | null> {
    const order = (await git(["rev-list", "--first-parent", "--reverse", `${run.baseCommit}..${run.branch}`], run.dir).catch(() => ""))
      .split("\n")
      .filter(Boolean);
    const merged = run.tasks
      .filter((t) => t.status === "done" && t.mergeCommit && order.includes(t.mergeCommit))
      .sort((a, b) => order.indexOf(a.mergeCommit!) - order.indexOf(b.mergeCommit!))
      .map((t) => ({ id: t.id, commit: t.mergeCommit!, lines: t.lines ?? 0, dependsOn: t.dependsOn }));
    return merged.length ? cutStack(merged) : null;
  }

  /**
   * Push one branch per slice and open a PR for each, each based on the one
   * below; the top slice is the goal's own branch (so fixes land on it). The
   * landing manager lands them bottom-up with the merge method.
   */
  private async deliverStack(run: OrchestraRun, slices: MergedTask[][]): Promise<string> {
    const prefix = run.branch.replace(/\/main$/, "");
    const base = run.baseBranch ?? "main";
    const stack: NonNullable<LandingState["stack"]> = [];
    let below = base;
    for (let i = 0; i < slices.length; i++) {
      const top = i === slices.length - 1;
      const branch = top ? run.branch : `${prefix}/stack-${i + 1}`;
      if (!top) await git(["push", "-q", "-f", "origin", `${slices[i]!.at(-1)!.commit}:refs/heads/${branch}`], run.dir);
      const ids = slices[i]!.map((t) => t.id);
      const out = await gh(
        ["pr", "create", "--head", branch, "--base", below,
          "--title", `${run.goal.split("\n")[0]!.slice(0, 60)} (${i + 1}/${slices.length})`,
          "--body", intakePrBody(this.host.projectDir, run.chat, prBody(run, [`Part ${i + 1} of ${slices.length} of a stacked goal — tasks ${ids.join(", ")}. Land bottom-up.`, ""]))],
        this.host.projectDir,
      );
      const url = out.match(/https:\/\/\S+/)?.[0] ?? "";
      if (url) recordOpenedPr(this.host.projectDir, url, { chat: run.chat, agentId: run.orchestrator.agent, source: "orchestra" });
      stack.push({ pr: Number(/\/pull\/(\d+)/.exec(url)?.[1] ?? 0), url, branch, base: below });
      below = branch;
    }
    const topPr = stack.at(-1)!;
    run.landing = { ...newLanding(topPr.pr, topPr.url), stack };
    this.emit(run, "stacked", { stack });
    return topPr.url;
  }

  async deliver(run: OrchestraRun, mode: GitDelivery = this.host.gitDelivery?.() ?? "none"): Promise<void> {
    if (mode === "none") return;
    // D38: a protected branch only receives PRs, whatever the project setting says.
    const intoBranch = run.baseBranch ?? "";
    if ((mode === "commit" || mode === "push") && intoBranch && this.host.coordinator?.()?.isProtected?.(intoBranch)) {
      this.emit(run, "delivery_policy", { from: mode, to: "pr", branch: intoBranch });
      mode = "pr";
    }
    try {
      if (mode === "commit" || mode === "push") {
        const { into } = await this.apply(run.id);
        let pushed: string | undefined;
        if (mode === "push") {
          const up = await git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], this.host.projectDir).catch(() => "");
          await git(up.trim() ? ["push", "-q"] : ["push", "-q", "-u", "origin", into], this.host.projectDir);
          pushed = into;
        }
        run.delivered = { mode, into, ...(pushed ? { pushed } : {}), at: Date.now() };
      } else if (mode === "pr") {
        await this.gitLock.run(() => commitAll(run.dir, `orchestra ${run.id}: final edits`));
        const target = this.prBranch(run);
        await git(["push", "-q", "-u", "origin", `${run.branch}:${target}`], run.dir);
        if (run.delivered?.prUrl || run.from) {
          // A fix to a PR that already exists (Phase 4): the push is the delivery.
          const prUrl = run.delivered?.prUrl ?? run.from!.url;
          run.delivered = { mode, pushed: target, prUrl, at: Date.now() };
        } else {
          const stack = this.host.coordinator?.()?.stackMode?.() === "auto" ? await this.stackSlices(run) : null;
          if (stack && stack.length > 1) {
            run.delivered = { mode, pushed: target, prUrl: await this.deliverStack(run, stack), at: Date.now() };
          } else {
            const out = await gh(
              ["pr", "create", "--head", run.branch, ...(run.baseBranch ? ["--base", run.baseBranch] : []),
                "--title", run.goal.split("\n")[0]!.slice(0, 70), "--body", intakePrBody(this.host.projectDir, run.chat, prBody(run))],
              this.host.projectDir,
            );
            const prUrl = out.match(/https:\/\/\S+/)?.[0];
            run.delivered = { mode, pushed: run.branch, ...(prUrl ? { prUrl } : {}), at: Date.now() };
            const n = Number(/\/pull\/(\d+)/.exec(prUrl ?? "")?.[1]);
            if (prUrl && n) {
              recordOpenedPr(this.host.projectDir, prUrl, { chat: run.chat, agentId: run.orchestrator.agent, source: "orchestra" });
              run.landing = newLanding(n, prUrl);
            }
          }
        }
      }
      run.deliveryError = undefined;
      this.save(run);
      this.emit(run, "delivered", { ...run.delivered });
    } catch (err) {
      run.deliveryError = (err as Error).message.slice(0, 500);
      this.save(run);
      this.emit(run, "delivery_failed", { mode, error: run.deliveryError });
    }
  }
}

/** A new PR's landing record. */
export function newLanding(pr: number, url: string): LandingState {
  return { pr, url, state: "open", fixAttempts: 0, reruns: [], flaky: [], reviews: 0, updatedAt: Date.now() };
}

/** The goal PR's description: the summary, the task table, the plan. */
export function prBody(run: OrchestraRun, extra: string[] = []): string {
  return [
    run.summary ?? "",
    "",
    ...extra,
    "| task | agent | status | files |",
    "|---|---|---|---|",
    ...run.tasks.map((t) => `| ${t.id} · ${t.title} | ${t.agent} | ${t.status} | ${t.files?.length ?? 0} |`),
    "",
    ...(run.plan ? [`Plan: \`${planDir(run)}/PLAN.md\``, ""] : []),
    `Orchestrated by Loom · ${run.orchestrator.agent} with ${run.workers.join(", ")}`,
  ].join("\n");
}

/**
 * Verification commands a Claude orchestrator may run while reviewing.
 *
 * Headless Claude in acceptEdits mode can't run any shell command, so a Claude
 * orchestrator could only read the workers' code and take their word that the
 * tests passed (seen on a real run: "could not run node --test, approval not
 * granted"). Codex, sandboxed, just ran them. These are the checks a reviewer
 * runs — tests, typecheck, build, and read-only git — and nothing else.
 */
export const ORCHESTRATOR_VERIFY_TOOLS = [
  "npm test", "npm run test", "npm run build", "npm run typecheck", "npm run lint",
  "pnpm test", "yarn test", "bun test", "node --test", "npx vitest run", "npx tsc --noEmit",
  "cargo test", "cargo check", "go test", "go build", "pytest", "python -m pytest",
  "git log", "git diff", "git status", "git show",
].map((c) => `Bash(${c}:*)`);

function orchestratorOptions(cfg: AgentConfig): Record<string, unknown> | undefined {
  if (cfg.kind !== "claude-code") return cfg.options;
  const extra = Array.isArray(cfg.options?.extraArgs) ? (cfg.options!.extraArgs as string[]) : [];
  return { ...(cfg.options ?? {}), extraArgs: [...extra, "--allowedTools", ORCHESTRATOR_VERIFY_TOOLS.join(",")] };
}

export function taskSummary(t: OrchestraTask): Record<string, unknown> {
  return {
    id: t.id,
    title: t.title,
    agent: t.agent,
    kind: t.kind,
    ...(t.model ? { model: t.model } : {}),
    ...(t.effort ? { effort: t.effort } : {}),
    status: t.status,
    dependsOn: t.dependsOn,
    chat: t.chat,
    attempts: t.attempts,
    files: t.files ?? [],
    ...(t.diffStat ? { diffStat: t.diffStat } : {}),
    ...(t.result !== undefined ? { result: t.result } : {}),
    ...(t.startedAt !== undefined ? { startedAt: t.startedAt } : {}),
    ...(t.finishedAt !== undefined ? { finishedAt: t.finishedAt } : {}),
    ...(t.stalledAt ? { stalledAt: t.stalledAt } : {}),
    ...(t.skippedReason ? { skippedReason: t.skippedReason } : {}),
    ...(t.timedOutAt ? { timedOutAt: t.timedOutAt, deadlineAt: t.deadlineAt } : {}),
    ...(t.checkOutput !== undefined ? { checkOutput: t.checkOutput, checkFailures: t.checkFailures } : {}),
    ...(t.lastProgressAt ? { lastProgressAt: t.lastProgressAt } : {}),
    reports: t.reports ?? [],
    lastReport: t.lastReport ?? null,
    ...(t.touches?.length ? { touches: t.touches } : {}),
    ...(t.overlap ? { overlap: t.overlap } : {}),
    ...(t.hold ? { hold: t.hold } : {}),
    ...(t.error ? { error: t.error } : {}),
    ...(t.costUsd !== undefined ? { costUsd: t.costUsd } : {}),
  };
}

export function isTerminal(s: OrchestraStatus): boolean {
  return s === "completed" || s === "failed" || s === "aborted" || s === "moved";
}

/** Where a moved goal's branches travel: hidden refs, like WIP refs (D11, D75). */
export function runRef(runId: string, name: string): string {
  return `refs/loom/run/${runId}/${name}`;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.floor(Number(n) || lo)));
}
