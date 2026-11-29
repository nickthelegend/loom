import { emit, configureOutput, addJsonOutput, costsText } from "./output.js";
import type { Command } from "commander";
import type { DaemonClient } from "../daemon/client.js";
import { readDaemonConfig } from "../core/registry.js";
import { resolveCurrentProject } from "./common.js";

export function registerCostCommands(program: Command, ensureDaemon: () => Promise<DaemonClient>): void {
  const existingCommands = new Set(program.commands);
  const request = async (route: string, method = "GET", body?: unknown) => {
    const client = await ensureDaemon(), cfg = readDaemonConfig()!;
    const r = await fetch(client.baseUrl + route, { method, headers: { authorization: `Bearer ${cfg.adminToken}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await r.text(); if (!r.ok) { let message = `Request failed (${r.status})`; try { message = JSON.parse(text).error ?? message; } catch {} throw new Error(message); }
    return r.headers.get("content-type")?.includes("application/json") ? JSON.parse(text) : text;
  };
  program.commands.find(c => c.name() === "budget")?.hook("preAction", async (_command, action) => {
    const id = action.args[0];
    if (id !== "all" && !(await resolveCurrentProject(await ensureDaemon())).agents.some(a => a.id === id)) throw new Error(`no such agent: ${id}`);
  });
  addJsonOutput(program.commands.find(c => c.name() === "budgets"), async () => {
    const c = await ensureDaemon(); return c.budgets((await resolveCurrentProject(c)).id);
  });
  const base = async () => `/api/projects/${encodeURIComponent((await resolveCurrentProject(await ensureDaemon())).id)}`;
  const print = emit;
  program.command("prices [action] [model]").description("list or override model prices per million tokens").option("--in <usd/M>", "input price in USD per million tokens").option("--out <usd/M>", "output price in USD per million tokens").option("--cache <usd/M>", "cached input price in USD per million tokens").action(async (action = "list", model, opts) => {
    const result = await request("/api/prices");
    if (action === "list") return print(result);
    if (!model || !["set", "rm"].includes(action)) throw new Error("use prices set <model> --in <usd/M> --out <usd/M> or prices rm <model>");
    const { modelKey } = await import("../core/prices.js"), key = modelKey(model);
    if (action === "rm") delete result.overrides[key];
    else result.overrides[key] = { in: Number(opts.in), out: Number(opts.out), ...(opts.cache === undefined ? {} : { cacheRead: Number(opts.cache) }) };
    print(await request("/api/prices", "PUT", { overrides: result.overrides }), { text: `✓ ${action === "rm" ? "Removed" : "Set"} price override ${model}` });
  });
  // Extend the existing command without changing its default output or --series contract.
  const costs = program.commands.find(c => c.name() === "costs")!;
  costs.option("--by <group>", "agent, model, chat or day").option("--since <date>", "start date in ISO 8601 format").option("--csv", "export CSV").option("--json", "print one compact JSON object").option("--cache", "show cache usage and savings");
  configureOutput([costs]);
  costs.hook("preAction", async (_command, action) => {
    const o = action.opts();
    if (!o.by && !o.since && !o.csv && !o.json && !o.cache) return;
    if (o.csv && o.json) throw new Error("choose --csv or --json");
    const q = new URLSearchParams({ by: o.cache ? "model" : o.by ?? "agent", format: o.csv ? "csv" : "json", ...(o.since ? { since: o.since } : {}) });
    const result = await request(await base() + "/costs/export?" + q);
    emit(o.cache && !o.csv ? { ...result, rows: result.rows.map((r: Record<string, unknown>) => ({ model: r.model, tokensIn: r.tokensIn, cachedIn: r.cachedIn, cacheShare: r.cacheShare, cacheSavedUsd: r.cacheSavedUsd })) } : result, { json: o.json, text: () => o.csv ? result : costsText(result, o.cache) });
    // Commander invokes the existing action after hooks; install a no-op for this invocation only.
    action.action(() => {});
  });
  program.command("chat:budget <chat> <usd>").description("set a chat's spend limit in USD").action(async (chat, usd) => print(await request(await base() + `/chats/${encodeURIComponent(chat)}/budget`, "PUT", { usd: Number(usd) })));
  program.command("budget:month <usd>").description("set the project's monthly spend limit in USD").action(async usd => print(await request(await base() + "/costs/settings", "PUT", { monthlyUsd: Number(usd) })));
  program.command("budget:alerts [channels]").description("comma-separated slack,discord,email,push; none disables").action(async channels => print(await request(await base() + "/costs/settings", channels === undefined ? "GET" : "PUT", channels === undefined ? undefined : { alerts: channels === "none" ? [] : channels.split(",") })));
  program.command("budget:saver [alias]").description("choose a cheaper model near the daily or monthly limit").option("--share <fraction>", "share of cap", "0.8").option("--period <period>", "day or month", "month").option("--daily <usd>", "daily spend limit in USD").action(async (alias, o) => print(await request(await base() + "/costs/settings", alias ? "PUT" : "GET", alias ? { saver: alias === "off" ? null : { alias, share: Number(o.share), period: o.period }, ...(o.daily === undefined ? {} : { dailyUsd: Number(o.daily) }) } : undefined)));
  program.command("costs:whatif").description("estimate recorded token costs with another model").requiredOption("--model <id>", "model id").option("--chat <chat>", "chat id").option("--since <date>", "start date in ISO 8601 format").action(async o => print(await request(await base() + "/costs/whatif?" + new URLSearchParams(Object.entries(o).filter(([key]) => key !== "json").map(([key, value]) => [key, String(value)])))));
  program.command("models:compare <models...>").description("compare model prices and capabilities").action(async models => print(await request("/api/models/compare?" + new URLSearchParams({ models: models.join(",") }))));
  program.command("fleets:suggest <goal...>").description("suggest workers for a goal and budget").option("--budget <usd>", "maximum spend in USD").option("--size <n>", "number of workers").action(async (goal, o) => print(await request("/api/fleets/suggest", "POST", { goal: goal.join(" "), ...(o.budget === undefined ? {} : { budget: Number(o.budget) }), ...(o.size === undefined ? {} : { size: Number(o.size) }) })));
  configureOutput(program.commands.filter(command => !existingCommands.has(command)));
}
