import { AsyncLocalStorage } from "node:async_hooks";
import type { Command } from "commander";
import { fmtUsd } from "./ui.js";

export { fmtUsd };
export const fmtDuration = (ms: number) => ms < 1000 ? `${Math.round(ms)}ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : ms < 3_600_000 ? `${(ms / 60_000).toFixed(1)}m` : `${(ms / 3_600_000).toFixed(1)}h`;
const context = new AsyncLocalStorage<{ json?: boolean; command: string }>();
export const count = (n: number, singular: string, plural = singular + "s") => `${n} ${n === 1 ? singular : plural}`;
// Exposed for coverage: expected command views must never use the fallback.
export const outputDiagnostics = { fallbacks: 0 };

export function table(headers: string[], rows: unknown[][], empty = "Nothing recorded yet."): string {
  if (!rows.length) return empty;
  const cells = rows.map(row => row.map(value => value == null ? "—" : String(value).replace(/\s*\n\s*/g, " ")));
  const widths = headers.map((h, i) => Math.max(h.length, ...cells.map(row => row[i]?.length ?? 0)));
  return [headers, ...cells].map(row => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd()).join("\n");
}

/** Compact views for common records; structured details remain available through --json. */
export function commandText(command: string, v: any): string | undefined {
  try { return renderCommand(command, v); } catch { return undefined; }
}

function renderCommand(command: string, v: any): string | undefined {
  const money = (n: number | null | undefined) => n == null ? "not reported" : fmtUsd(n);
  if (command === "profiles list") return table(["Name", "Kind", "Model", "Access"], v.profiles.map((p: any) => [p.name, p.kind, p.model ?? "default", p.mode ?? "default"]), "No profiles saved. Save one with loom profiles save <name>.");
  if (command === "profiles save") return `✓ Saved profile ${v.profile.name}.`;
  if (command === "prices") {
    const prices = v.prices?.models ?? v.overrides;
    const factor = v.prices ? 1e6 : 1;
    return table(["Model", "Input / M", "Output / M", "Cached input / M"], Object.entries(prices ?? {}).map(([id, p]: [string, any]) => [id, money(p.in * factor), money(p.out * factor), p.cacheRead == null ? "not listed" : money(p.cacheRead * factor)]), "No prices cached or overridden. Set one with loom prices set <model> --in <usd/M> --out <usd/M>.");
  }
  if (command === "budget:month") return `✓ monthly budget ${fmtUsd(v.monthly.capUsd)} · ${fmtUsd(v.monthly.spentUsd)} spent · resets ${new Date(v.monthly.resetsAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  if (command === "chat:budget") return table(["Chat", "Budget", "Spent"], Object.entries(v.chats).map(([id, b]: [string, any]) => [id, money(b.capUsd), money(b.spentUsd)]));
  if (command === "budget:alerts") return v.settings.alerts.length ? `Budget alerts: ${v.settings.alerts.join(", ")}` : "Budget alerts are off. Choose channels with loom budget:alerts <channels>.";
  if (command === "budget:saver") return v.saver ? `Budget saver: ${v.saver.alias} at ${Math.round(v.saver.share * 100)}% of the ${v.saver.period} limit · ${v.saver.active ? "active" : "not active"}` : "Budget saver is off. Choose a model alias with loom budget:saver <alias>.";
  if (command === "costs:whatif") return `${v.model} · ${count(v.turns, "turn")} · recorded ${money(v.actualUsd)} · estimated ${v.estimatedUsd == null ? "price not listed" : money(v.estimatedUsd)}`;
  if (command === "models:compare") return table(["Model", "Input / M", "Output / M", "Turns", "Finish rate"], v.models.map((m: any) => [m.model, m.inputUsdPerMillion == null ? "not listed" : money(m.inputUsdPerMillion), m.outputUsdPerMillion == null ? "not listed" : money(m.outputUsdPerMillion), m.turns, m.finishRate == null ? "not measured" : `${Math.round(m.finishRate * 100)}%`]));
  if (command === "fleets:suggest") return [v.picks.length ? v.picks.map((p: any) => `${p.spec} · ${p.reason}`).join("\n") : "No fleet suggestion yet.", v.note].join("\n");
  if (command === "review:inbox") return table(["Project", "Chat / run", "Unreviewed files"], v.items.map((i: any) => [i.projectName, i.run ?? i.chat, i.total - i.viewed]), "No unreviewed changes.") + (v.errors?.length ? `\n${v.errors.length} project(s) could not be checked.` : "");
  if (command === "review:summary") return v.files?.map((f: any) => f.summary).join("\n") || "No recorded changes to summarize.";
  if (command === "blame") return v.agent ? `${v.path}:${v.line} · ${v.agent} · chat ${v.chat} · turn ${v.turn}\n${v.prompt}` : `${v.path}:${v.line} · ${v.reason}`;
  if (command === "git:verify" && !Object.keys(v).length) return "No verification command configured. Set one with loom git:verify --command <command>.";
  if (command === "git:split" && v.groups) return v.groups.length ? v.groups.map((g: any) => `${g.subject}\n  ${g.files.join(", ")}`).join("\n") : "No changes to split.";
  if (command === "brain:ask") return v.answer;
  if (command === "brain:pack save") return `✓ Saved memory pack ${v.pack} · ${count(v.memories.length, "memory", "memories")}.`;
  if (command === "brain:pack install") return `✓ Installed ${count(v.added, "memory", "memories")} · ${v.known} already known.`;
  if (command === "brain:stats") return `${count(v.total, "memory", "memories")} · ${v.expired} expired · briefed ${v.timesBriefed} times · ${v.inbox} waiting for review`;
  if (command === "brain:teach") return `✓ Saved ${count(v.memories.length, "project memory", "project memories")}.`;
  if (command === "brain:feedback") return "✓ Memory feedback saved.";
  if (command === "brain:tag") return `✓ Memory ${v.memory.id} tags: ${v.memory.tags.join(", ")}.`;
  if (command === "brain:pack list") return table(["Pack", "Installed memories", "Saved"], v.packs.map((p: any) => [p.name, p.installed, p.saved ? "yes" : "no"]), "No memory packs. Save one with loom brain:pack save <name>.");
  if (command === "brain:inbox" && v.proposals) return v.proposals.length ? v.proposals.map((p: any) => `${p.id} · ${p.input?.text ?? "Memory proposal"}\n  → loom brain:inbox approve ${p.id}`).join("\n") : "No memories waiting for review.";
  if (command === "brain:diff") return v.changes.length ? v.changes.map((c: any) => `${c.action} ${c.id}${c.text ? ` · ${c.text}` : ""}`).join("\n") : "No memory changes in this period.";
  if (command === "brain:sources" && v.sources) return table(["Source", "Chunks"], v.sources.map((s: any) => [s.pattern, s.chunks]), "No document sources. Add one with loom brain:sources add <glob>.");
  if (command === "agents:env") return v.names.length ? `Environment names: ${v.names.join(", ")}` : "No private environment variables configured.";
  if (command === "agents:clone") return `✓ Created ${v.agents.map((a: any) => typeof a === "string" ? a : a.id).join(", ")}.`;
  if (command === "chat:archive") return `✓ ${v.chat.archived ? "Archived" : "Restored"} chat ${v.chat.id}.`;
  if (command === "chat:label") return `✓ Chat ${v.chat.id} labels: ${v.chat.labels?.map((l: any) => typeof l === "string" ? l : l.name).join(", ") || "none"}.`;
  if (command === "alerts list") return table(["Rule", "Expression", "State"], v.rules.map((r: any) => [r.id, r.expression, r.paused ? "paused" : r.firing ? "firing" : "watching"]), "No alert rules. Add one with loom alerts add <expression>.");
  if (command === "webhooks list") return table(["Webhook", "URL", "Events"], v.webhooks.map((w: any) => [w.id, w.url, w.events.join(", ")]), "No outgoing webhooks configured.");
  if (command === "triggers:pause") return `✓ Automation paused.${v.control.resumeAt ? ` Resumes ${new Date(v.control.resumeAt).toLocaleString()}.` : " Run loom triggers:resume to continue."}`;
  if (command === "triggers:resume") return "✓ Automation resumed.";
  if (command === "quiet") return v.control.quiet ? `✓ Quiet hours ${v.control.quiet.range.replace("-", "–")}, ${formatDays(v.control.quiet.days)}` : "✓ Quiet hours are off.";
  if (command === "phone brief") return `${count(v.finishedTurns, "turn")} finished yesterday · ${money(v.spend)} spent · ${count(v.prs.length, "open pull request")}${v.prError ? "\nPull requests could not be checked." : ""}`;
  if (command === "phone notify") return `✓ Chat notifications: ${v.level}.`;
  if (command === "phone now") return table(["Project", "Chat", "State", "Activity"], v.rows.map((r: any) => [r.project, r.chat, r.kind, r.title]), "Nothing running or waiting for you.") + (v.errors?.length ? `\n${v.errors.length} project(s) could not be checked.` : "");
  if (command === "mcp:log") return table(["Caller", "Tool", "Result"], v.calls.map((c: any) => [c.actor, c.tool, c.ok ? "succeeded" : "failed"]), "No Loom tool calls recorded.");
  if (command.startsWith("hooks ") && v.hooks) return `Hooks ${v.enabled ? "enabled" : "disabled"}.\n` + table(["Event", "Executable"], v.hooks.map((h: any) => [h.event, h.executable ? "yes" : "not set up"]));
  if (command.startsWith("shared ") && command.endsWith(" list") && v.entries) return table(["Name", "Path"], v.entries.map((e: any) => [e.name, e.path]), "Nothing shared in this repository yet.");
  if (command === "webhooks add") return `✓ Added webhook ${v.webhook.id} → ${v.webhook.url} · ${v.webhook.events.join(", ")}`;
  if (["alerts add", "alerts pause", "alerts resume"].includes(command)) return `✓ ${{ "alerts add": "Added", "alerts pause": "Paused", "alerts resume": "Resumed" }[command]} alert ${v.rule.id} · ${v.rule.expression}`;
  if (command === "alerts test") return `Test: value ${v.value}, ${!v.enoughData ? "not enough data" : v.breached ? "would fire" : "would not fire"}`;
  if (command === "agents:limit") return Object.entries(v.agents).map(([id, limits]: [string, any]) => {
    const parts = [limits.maxTurnMinutes == null ? null : `turn limit ${limits.maxTurnMinutes ? fmtDuration(limits.maxTurnMinutes * 60_000) : "off"}`, limits.idleSleepMinutes == null ? null : `idle sleep ${limits.idleSleepMinutes ? fmtDuration(limits.idleSleepMinutes * 60_000) : "off"}`, limits.retries ? `${count(limits.retries.count, "retry", "retries")} · wait ${fmtDuration(limits.retries.waitSeconds * 1000)}` : null].filter(Boolean);
    return `${id}: ${parts.join(" · ") || "No limits configured."}`;
  }).join("\n");
  if (command === "git:resolve") return `✓ Sent conflicts to ${v.agent} · chat ${v.chat}`;
  if (command === "review:pr") return v.draft ? `Review ${v.review.reviewId} · ${v.review.status}\n${v.draft}` : `✓ Started review ${v.review.reviewId}`;
  if (command === "git:verify" && v.chat) return `✓ Sent verification failure to chat ${v.chat}`;
  if (command === "git:verify") {
    const result = v.result ?? v.last;
    const summary = v.result ? `${v.result.ok ? "✓ Verification passed" : "✗ Verification failed"}: ${v.result.command}` : v.verify ? `Verification command: ${v.verify}` : "No verification command configured. Set one with loom git:verify --command <command>.";
    return summary + (result ? `\nLast run: ${new Date(result.at).toLocaleString()} · ${result.ok ? "passed" : "failed"}${result.output ? `\n${result.output.trimEnd()}` : ""}` : "");
  }
  if (command === "skill:lint") return v.valid ? "✓ SKILL.md is valid." : `✗ Skill validation failed:\n${v.errors.map((e: string) => `  ${e}`).join("\n")}`;
  if (command === "skill:from-chat") return `✓ Drafted skill ${v.file} · disabled until reviewed and enabled`;
  if (command === "hooks test") return `${v.timedOut ? "✗ Hook timed out" : v.code === 0 ? "✓ Hook test passed" : `✗ Hook test failed (exit ${v.code})`}${v.output ? `\n${v.output.trimEnd()}` : ""}`;
  if (command === "shared recipes run") return `✓ Started run ${v.run.id} · ${v.run.status}`;
  if (command === "phone quiet") return `Quiet hours: ${v.quiet.enabled ? `${v.quiet.start}–${v.quiet.end} (${v.quiet.timeZone})` : "off"} · approvals ${v.quiet.allowApprovals ? "allowed" : "muted"}${v.quiet.snoozeUntil ? ` · snoozed until ${new Date(v.quiet.snoozeUntil).toLocaleString()}` : ""}`;
  if (command === "orchestra:diff") return table(["Run", "State", "Cost", "Time", "Files"], [v.a, v.b].map(r => [r.id, r.status, money(r.costUsd), fmtDuration(r.durationMs), r.files.length])) + "\n" + table(["Task", v.a.id, v.b.id], v.tasks.map((t: any) => [t.id, t.a?.status ?? "absent", t.b?.status ?? "absent"]), "No tasks to compare.");
  return undefined;
}

function formatDays(days: number[]): string {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  if (days.length === 7) return "every day";
  if (days.length > 2 && days.every((d, i) => !i || d === days[i - 1]! + 1)) return `${names[days[0]!]}–${names[days.at(-1)!]}`;
  return days.map(d => names[d]).join(", ");
}

export function costsText(v: any, cache = false): string {
  const money = (n: number | null | undefined) => n == null ? "not listed" : fmtUsd(n);
  const key = v.by === "agent" ? "agentId" : v.by;
  const body = cache
    ? table(["Model", "Input tokens", "Cached tokens", "Cache share", "Saved"], v.rows.map((r: any) => [r.model, r.tokensIn, r.cachedIn, `${Math.round((r.cacheShare ?? 0) * 100)}%`, money(r.cacheSavedUsd)]))
    : table([v.by[0].toUpperCase() + v.by.slice(1), "Cost", "Estimated", "Turns", "Input tokens", "Output tokens"], v.rows.map((r: any) => [r[key], money(r.usd), money(r.estUsd), r.turns, r.tokensIn, r.tokensOut]));
  return `${body}\nTotal: ${money(v.totals.usd)} · estimated ${money(v.totals.estUsd)} · ${count(v.totals.turns, "turn")} · ${v.totals.tokensIn} input tokens · ${v.totals.tokensOut} output tokens · ${v.totals.cachedIn} cached tokens`;
}

/** Preserve unexpected daemon responses without guessing at their meaning. */
export function textView(value: unknown): string {
  outputDiagnostics.fallbacks++;
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function emit(value: unknown, options: { json?: boolean; text?: string | (() => string) } = {}): void {
  const state = context.getStore();
  if (options.json ?? state?.json) {
    // A command always emits a single object, even when its API returns a list or text.
    const object = value !== null && typeof value === "object" && !Array.isArray(value) ? value : Array.isArray(value) ? { items: value } : { result: value };
    console.log(JSON.stringify(object));
    return;
  }
  const text = typeof options.text === "function" ? options.text() : options.text;
  const view = text ?? (state && value != null ? commandText(state.command, value) : undefined);
  if (view !== undefined) console.log(view);
  else console.log(textView(value));
}

/** Scope output to an invocation, so concurrent parses cannot change each other's format. */
export function configureOutput(commands: readonly Command[]): void {
  for (const command of commands) {
    if (command.commands.length) {
      if (!(command as Command & { _actionHandler?: unknown })._actionHandler) command.action(() => { command.outputHelp(); });
      configureOutput(command.commands);
      continue;
    }
    if (!command.options.some(o => o.long === "--json")) command.option("--json", "print one compact JSON object");
    type Action = Command & { _actionHandler?: (args: unknown[]) => unknown; outputConfigured?: boolean };
    const target = command as Action;
    if (target._actionHandler && !target.outputConfigured) {
      const action = target._actionHandler;
      const names: string[] = [];
      for (let node: Command | null = command; node?.parent; node = node.parent) names.unshift(node.name());
      target._actionHandler = args => context.run({ json: !!command.opts().json, command: names.join(" ") }, () => action.call(command, args));
      target.outputConfigured = true;
    }
  }
}

/** Add script output to an existing command while preserving its text action. */
export function addJsonOutput(command: Command | undefined, read: (args: unknown[], options: Record<string, any>) => Promise<unknown>): void {
  if (!command || command.options.some(option => option.long === "--json")) return;
  const target = command as Command & { _actionHandler: (args: unknown[]) => unknown };
  const textAction = target._actionHandler;
  command.option("--json", "print one compact JSON object");
  target._actionHandler = args => command.opts().json
    ? read(args, command.opts()).then(value => emit(value, { json: true }))
    : textAction.call(command, args);
}
