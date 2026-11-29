import { emit, configureOutput, addJsonOutput } from "./output.js";
import type { Command } from "commander";
import type { DaemonClient } from "../daemon/client.js";
import type { ProjectStatus } from "../types.js";
import { readDaemonConfig } from "../core/registry.js";

export async function agentsRequest<T = any>(client: DaemonClient, route: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch(client.baseUrl + route, { method, headers: { authorization: `Bearer ${readDaemonConfig()!.adminToken}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await r.json() as T & { error?: string };
  if (!r.ok) throw new Error(result.error ?? `HTTP ${r.status}`);
  return result;
}
export function registerR4Agents(program: Command, daemon: () => Promise<DaemonClient>, project: (client: DaemonClient) => Promise<ProjectStatus>): void {
  const existingCommands = new Set(program.commands);
  addJsonOutput(program.commands.find(c => c.name() === "agents:add"), async (args, opts) =>
    createAgent(args[0] as string | undefined, opts as Parameters<typeof addFromProfile>[1], daemon, project));
  const run = async (route: string, method = "GET", body?: unknown) => { const c = await daemon(); const p = await project(c); return agentsRequest(c, `/api/projects/${encodeURIComponent(p.id)}${route}`, method, body); };
  const show = emit;
  const profiles = program.command("profiles").description("save and reuse an agent's kind, model, effort, access and instructions");
  profiles.command("list").description("list saved agent profiles").action(async () => show(await agentsRequest(await daemon(), "/api/profiles")));
  profiles.command("save <name>").description("save a profile from flags, or copy an agent with --agent").option("--agent <id>", "copy an existing agent").option("--kind <kind>", "agent kind").option("--model <model>", "model id").option("--effort <effort>", "reasoning effort").option("--mode <mode>", "access mode: ask, auto or bypass").option("--instructions <text>", "standing agent instructions").action(async (name, opts) => {
    const c = await daemon(); let body = Object.fromEntries(Object.entries(opts).filter(([key]) => key !== "json"));
    if (opts.agent || !opts.kind) {
      const p = await project(c), a = p.agents.find(a => a.id === (opts.agent ?? p.holder)) ?? (!opts.agent ? p.agents[0] : undefined);
      if (!a) throw new Error("unknown agent");
      const options = await c.agentOptions(p.id, a.id) as { effort?: string };
      body = { kind: a.kind, model: a.model, mode: a.permissions, instructions: a.instructions ?? "", effort: options.effort, ...body };
    }
    show(await agentsRequest(c, "/api/profiles/" + encodeURIComponent(name), "PUT", body));
  });
  profiles.command("rm <name>").description("remove a saved agent profile").action(async name => show(await agentsRequest(await daemon(), "/api/profiles/" + encodeURIComponent(name), "DELETE"), { text: `✓ Removed profile ${name}` }));
  program.command("chat:archive <chat>").description("archive a chat or restore it").option("--restore", "restore an archived chat").action(async (chat, opts) => show(await run(`/chats/${encodeURIComponent(chat)}`, "PATCH", { archived: !opts.restore })));
  program.command("chat:label <chat> [labels...]").description("replace chat labels; no labels clears them").action(async (chat, labels) => show(await run(`/chats/${encodeURIComponent(chat)}/labels`, "PUT", { labels })));
  program.command("agents:clone <id>").description("copy an agent's settings into new agents").option("--count <n>", "copies (1–8)", "1").option("--model <model>", "model id").action(async (id, opts) => show(await run(`/agents/${encodeURIComponent(id)}/clone`, "POST", { count: Number(opts.count), ...(opts.model ? { model: opts.model } : {}) })));
  program.command("agents:limit <id>").description("set turn, idle sleep and retry limits").option("--turn-minutes <n>", "maximum minutes per turn; 0 disables").option("--sleep-minutes <n>", "idle minutes before sleeping; 0 disables").option("--retries <n>", "retry count, 0\u201310").option("--retry-wait <seconds>", "seconds between retry attempts", "5").action(async (id, opts) => show(await run(`/agents/${encodeURIComponent(id)}/limits`, "PUT", { ...(opts.turnMinutes !== undefined ? { maxTurnMinutes: Number(opts.turnMinutes) } : {}), ...(opts.sleepMinutes !== undefined ? { idleSleepMinutes: Number(opts.sleepMinutes) } : {}), ...(opts.retries !== undefined ? { retries: { count: Number(opts.retries), waitSeconds: Number(opts.retryWait) } } : {}) })));
  program.command("agents:env <id> <action> [entry]").description("set KEY=VALUE, unset KEY, or list names (values never leave the daemon)").action(async (id, action, entry) => {
    const route = `/agents/${encodeURIComponent(id)}/env`;
    if (action === "list") return show(await run(route));
    if (action === "unset" && entry) return show(await run(route, "DELETE", { key: entry }));
    const at = String(entry ?? "").indexOf("=");
    if (action !== "set" || at < 1) throw new Error("use set KEY=VALUE, unset KEY, or list");
    show(await run(route, "PUT", { key: entry.slice(0, at), value: entry.slice(at + 1) }));
  });
  program.command("catchup [chat]").description("summarize what happened in a chat").option("--since <event>", "start after this event id").option("--model <provider/model>", "opt in to a helper model").option("--json", "print one compact JSON object").action(async (chat, opts) => {
    const result = await run(`/chats/${encodeURIComponent(chat ?? "main")}/catchup`, "POST", { ...(opts.since !== undefined ? { since: Number(opts.since) } : {}), ...(opts.model ? { model: opts.model } : {}) });
    if (opts.json) show(result); else console.log(result.summary);
  });
  configureOutput(program.commands.filter(command => !existingCommands.has(command)));
}

/** Profile dispatch is called by the public agents:add action. */
export async function addFromProfile(kind: string | undefined, opts: {
  profile?: string; json?: boolean; count: string; as?: string; model?: string; role?: string; account?: string;
  provider?: string; tools?: boolean; write?: boolean; run?: string; preset?: string; cmd?: string;
}, daemon: () => Promise<DaemonClient>, project: (client: DaemonClient) => Promise<ProjectStatus>): Promise<void> {
  const result = await createAgent(kind, opts, daemon, project);
  emit(result, { json: opts.json, text: () => (result.agents ?? [result]).map((a: any) => `+ ${a.id} (${a.kind} · ${a.model ?? a.options?.model ?? a.role})`).join("\n") });
}

async function createAgent(kind: string | undefined, opts: Parameters<typeof addFromProfile>[1], daemon: () => Promise<DaemonClient>, project: (client: DaemonClient) => Promise<ProjectStatus>) {
  if (!kind && !opts.profile) throw new Error("specify a kind or --profile");
  const count = Number(opts.count);
  if (!Number.isInteger(count) || count < 1 || count > 8) throw new Error("--count must be an integer from 1 to 8");
  if (!opts.profile && kind === "model" && !opts.model) throw new Error('a model agent needs a model: --model "<id>" (see loom models)');
  if (!opts.profile && kind === "acp") {
    const { ACP_PRESETS } = await import("../adapters/acp.js");
    if (!opts.preset && !opts.cmd) throw new Error('an ACP agent needs --preset or --cmd');
    if (opts.preset && !ACP_PRESETS[opts.preset]) throw new Error(`no ACP preset "${opts.preset}"`);
  }
  const allowed = (opts.run ?? "").split(",").map(s => s.trim()).filter(Boolean);
  if ((opts.write || allowed.length) && !opts.tools) throw new Error("--write and --run need --tools as well — they're the writing half of it");
  const c = await daemon(), p = await project(c);
  return agentsRequest(c, `/api/projects/${encodeURIComponent(p.id)}/agents`, "POST", {
    ...(kind ? { kind } : {}), profile: opts.profile, count: Number(opts.count),
    ...(opts.as ? { id: opts.as } : {}), ...(opts.model ? { model: opts.model } : {}),
    ...(opts.role ? { role: opts.role } : {}), ...(opts.account ? { account: opts.account } : {}),
    options: { ...(opts.provider ? { provider: opts.provider } : {}), ...(opts.tools ? { tools: true } : {}),
      ...(opts.write ? { write: true } : {}), ...(allowed.length ? { run: allowed } : {}),
      ...(opts.preset ? { preset: opts.preset } : {}), ...(opts.cmd ? { command: opts.cmd.trim().split(/\s+/) } : {}) },
  });
}
