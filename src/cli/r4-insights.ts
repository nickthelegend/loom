import { emit, configureOutput, fmtUsd, fmtDuration, count } from "./output.js";
import type { Command } from "commander";
import { ensureDaemon, type DaemonClient } from "../daemon/client.js";
import { resolveCurrentProject } from "./common.js";
import { readDaemonConfig } from "../core/registry.js";
import { hoursCsv, type agentHours } from "../observability/r4/analytics.js";

export async function insightsRequest(client: DaemonClient, project: string, route: string, method = "GET", body?: unknown): Promise<Record<string, any>> {
  const config = readDaemonConfig();
  if (!config) throw new Error("daemon is not configured");
  const response = await fetch(`${client.baseUrl}/api/projects/${encodeURIComponent(project)}${route}`, {
    method, headers: { authorization: `Bearer ${config.adminToken}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
  });
  const result = await response.json() as Record<string, any>;
  if (!response.ok) throw new Error(String(result.error ?? response.status));
  return result;
}
export function formatInsight(name: string, result: Record<string, any>, context: { baseUrl?: string; projectName?: string } = {}): string {
  const d = result[name], empty = "Nothing recorded yet.";
  const measured = (value: number | null) => value == null ? "not measured" : fmtDuration(value);
  const pair = (p: { p50: number | null; p95: number | null }) => p.p50 == null && p.p95 == null ? "not measured" : `${measured(p.p50)} / ${measured(p.p95)}`;
  if (name === "compare") return Object.keys(d.current).map(k => {
    const format = (value: number) => k === "finishRate" ? `${Math.round(value)}%` : k === "spend" ? fmtUsd(value) : String(Math.round(value));
    return `${k === "finishRate" ? "finish rate" : k} ${format(d.current[k])} ${d.changes[k].direction === "up" ? "↑" : d.changes[k].direction === "down" ? "↓" : "→"} (was ${format(d.previous[k])})`;
  }).join("\n");
  if (name === "tools") {
    const line = (r: any) => `${r.name}: ${r.calls} calls · ${r.failureRate === null ? "outcomes unknown" : Math.round(r.failureRate) + "% failed"} · ${r.averageMs === null ? "duration not measured" : fmtDuration(r.averageMs) + " average"}`;
    return d.byTool.length || d.byAgent.length ? ["Per tool", ...d.byTool.map(line), "Per agent", ...d.byAgent.map(line)].join("\n") : empty;
  }
  if (name === "latency") {
    const line = (r: any) => `${r.name === "unknown" ? "Model not reported" : r.name}: first output p50/p95 ${pair(r.firstOutputMs)} · turn p50/p95 ${pair(r.durationMs)} (${r.durationMs.samples} turn sample${r.durationMs.samples === 1 ? "" : "s"}; ${count(r.firstOutputMs.samples, "first-output sample")})`;
    return d.byAgent.length || d.byModel.length ? ["Per agent", ...d.byAgent.map(line), "Per model", ...d.byModel.map(line)].join("\n") : empty;
  }
  if (name === "approvals") return d.commands.length ? [
    `Answered wait p50/p95 ${pair(d.waitMs)} (${count(d.waitMs.samples, "sample")})`,
    ...d.commands.map((r: any) => `${r.count} × ${r.command} (${r.tool}) · ${measured(r.totalWaitMs)} total wait`),
  ].join("\n") : empty;
  if (name === "errors") return d.map((r: any) => `${r.count} × ${r.error} · last seen ${new Date(r.lastSeen).toISOString()}${r.examples.map((e: any) => `\n  ${context.baseUrl ? new URL(e.href, context.baseUrl).href : e.href}`).join("")}`).join("\n") || empty;
  if (name === "files") return [d.rows.map((r: any) => `${r.path}: ${count(r.edits, "edit")} · ${count(r.reEdits, "re-edit")} · ${count(r.rewinds, "rewind")}`).join("\n") || empty,
    ...(d.unavailableRewinds ? [`${count(d.unavailableRewinds, "older rewind")} no longer ${d.unavailableRewinds === 1 ? "has" : "have"} checkpoint trees.`] : []),
  ].join("\n");
  if (name === "hours") return d.entries.map((r: any) => `${r.day} UTC · ${context.projectName ?? r.project} · ${r.agent}: ${fmtDuration(r.activeMs)}`).join("\n") || "No measured working time yet.";
  return empty;
}
export function registerR4Insights(program: Command): void {
  const existingCommands = new Set(program.commands);
  const run = async (route: string, method = "GET", body?: unknown) => { const client = await ensureDaemon(); const project = await resolveCurrentProject(client); return insightsRequest(client, project.id, route, method, body); };
  const insights = program.command("insights").description("project reliability, speed and working time");
  insights.action(() => { insights.outputHelp(); });
  for (const name of ["tools", "latency", "approvals", "errors", "compare", "files", "hours"]) insights.command(name).description({"tools": "show tool calls, failures and duration", "latency": "show first output and turn duration", "approvals": "show approval wait times and commands", "errors": "group failures and link to their turns", "compare": "compare activity with the previous period", "files": "show frequently edited and rewound files", "hours": "show measured working time by day and agent"}[name]!)
    .option("--json", "print JSON").option("--period <duration>", "comparison window", "7d").option("--agent <agent>", "filter by agent")
    .option("--since <when>", "ISO date, epoch milliseconds or lookback such as 7d").option("--csv", "export agent hours as CSV")
    .action(async opts => {
      if (opts.csv && opts.json) throw new Error("choose --csv or --json");
      if (opts.csv && name !== "hours") throw new Error("--csv is only supported for hours");
      const query = new URLSearchParams({ period: opts.period }); if (opts.agent) query.set("agent", opts.agent); if (opts.since) query.set("since", opts.since);
      const client = await ensureDaemon(), project = await resolveCurrentProject(client);
      const result = await insightsRequest(client, project.id, `/insights/${name}?${query}`);
      process.stdout.write((opts.csv ? hoursCsv(result.hours as ReturnType<typeof agentHours>) : opts.json ? JSON.stringify(result) : formatInsight(name, result, { baseUrl: client.baseUrl, projectName: project.name })) + (opts.csv ? "" : "\n"));
    });
  program.command("events").description("query the project event log, newest first")
    .option("--type <type>", "event type (or comma-separated types)").option("--agent <agent>", "agent id").option("--since <when>", "ISO date or lookback")
    .option("--limit <count>", "maximum events, 1–500", "100").option("--before <id>", "page before event id").option("--json", "print one JSON object")
    .action(async opts => { const query = new URLSearchParams(); for (const k of ["type", "agent", "since", "limit", "before"]) if (opts[k]) query.set(k, opts[k]); const result = await run(`/events/query?${query}`); console.log(opts.json ? JSON.stringify(result) : result.events.map((e: any) => `${e.id} ${new Date(e.ts).toISOString()} ${e.kind} ${e.agentId ?? "—"} ${String(e.payload.text ?? e.payload.question ?? e.payload.state ?? e.payload.message ?? e.payload.error ?? "")}`).join("\n") || "No matching events."); });
  const alerts = program.command("alerts").description("project reliability and speed alerts");
  alerts.command("add <expression>").description("add a rule, e.g. \"finish_rate < 70% over 20 turns\"").action(async expression => { emit(await run("/alerts", "POST", { expression })); });
  alerts.command("list").description("list alert rules and whether they are paused or firing").action(async () => { emit(await run("/alerts")); });
  for (const action of ["pause", "resume", "test", "remove"]) alerts.command(`${action} <id>`).description({ pause: "pause an alert rule until resumed", resume: "resume evaluation of an alert rule", test: "evaluate an alert once without changing its saved state", remove: "remove an alert rule" }[action]!).action(async id => {
    emit(await run(`/alerts/${encodeURIComponent(id)}${action === "test" ? "/test" : ""}`, action === "test" ? "POST" : action === "remove" ? "DELETE" : "PATCH", action === "pause" || action === "resume" ? { paused: action === "pause" } : undefined), action === "remove" ? { text: `✓ Removed alert ${id}` } : {});
  });
  configureOutput(program.commands.filter(command => !existingCommands.has(command)));
}
