import { Command } from "commander";
import { afterEach, expect, it, vi } from "vitest";
import { commandText, configureOutput, costsText, emit, outputDiagnostics } from "../src/cli/output.js";
import { registerAgenticCli } from "../src/cli/r4-agentic.js";
import { registerTeamsR4Cli } from "../src/cli/r4-teams.js";
import * as daemon from "../src/daemon/client.js";

afterEach(() => { vi.restoreAllMocks(); });

it.each([false, true])("api preserves array and error bodies with json=%s", async json => {
  const body = [{ name: "fast" }];
  const api = vi.fn().mockResolvedValueOnce(body).mockRejectedValueOnce(new daemon.DaemonError("unknown project", 404, { error: "unknown project" }));
  vi.spyOn(daemon, "ensureDaemon").mockResolvedValue({ api } as any);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const previous = process.exitCode;
  try {
    for (const route of ["/array", "/missing"]) {
      const p = new Command(); registerAgenticCli(p);
      await p.parseAsync(["api", "GET", route, ...(json ? ["--json"] : [])], { from: "user" });
    }
    expect(log.mock.calls).toEqual([[JSON.stringify(body)], ['{"error":"unknown project"}']]);
    expect(process.exitCode).toBe(1);
  } finally { process.exitCode = previous; }
});

it.each(["mcp:log", "profiles list", "budget:month", "alerts list", "models:compare"])("%s falls back to compact JSON for an older daemon response", async name => {
  const p = new Command().name("loom"), parts = name.split(" ");
  const parent = parts.length > 1 ? p.command(parts[0]!) : p;
  parent.command(parts.at(-1)!).action(() => emit({ newer: "shape" }));
  configureOutput(p.commands);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  expect(() => commandText(name, null)).not.toThrow();
  await p.parseAsync(parts, { from: "user" });
  expect(log.mock.calls).toEqual([['{"newer":"shape"}']]);
});

it.each([
  ["skill:lint", { valid: false, errors: ["SKILL.md is missing or unreadable"] }, "✗ Skill validation failed:\n  SKILL.md is missing or unreadable"],
  ["agents:limit", { agents: { echo1: {} } }, "echo1: No limits configured."],
  ["agents:limit", { agents: { echo1: { maxTurnMinutes: 5 } } }, "echo1: turn limit 5.0m"],
  ["phone brief", { finishedTurns: 1, spend: 0.001, prs: [{}] }, "1 turn finished yesterday · $0.0010 spent · 1 open pull request"],
  ["hooks list", { enabled: false, hooks: [{ event: "turn-finished", executable: false }] }, "not set up"],
  ["costs:whatif", { model: "echo", turns: 1, actualUsd: 0.001, estimatedUsd: null }, "echo · 1 turn · recorded $0.0010 · estimated price not listed"],
  ["brain:pack save", { pack: "p1", memories: [{}] }, "✓ Saved memory pack p1 · 1 memory."],
  ["brain:pack install", { added: 1, known: 0 }, "✓ Installed 1 memory · 0 already known."],
  ["models:compare", { models: [{ model: "missing", turns: 0 }] }, "not listed"],
  ["budget:month", { monthly: { capUsd: 10, spentUsd: 0.001, resetsAt: 0 } }, "$0.0010 spent"],
] as const)("%s has a concrete text view", (command, value, expected) => {
  expect(commandText(command, value)).toContain(expected);
});

it("hooks test uses its result view without falling back", async () => {
  vi.spyOn(daemon, "ensureDaemon").mockResolvedValue({ project: async () => ({ project: { id: "p" } }), api: async () => ({ code: 0, timedOut: false, output: "hook output\n" }) } as any);
  const p = new Command().name("loom"); registerAgenticCli(p);
  const log = vi.spyOn(console, "log").mockImplementation(() => {}), before = outputDiagnostics.fallbacks;
  await p.parseAsync(["hooks", "test", "turn-finished", "--project", "p"], { from: "user" });
  expect(log.mock.calls).toEqual([["✓ Hook test passed\nhook output"]]);
  expect(outputDiagnostics.fallbacks).toBe(before);
});

it("shared recipes run names the started run without falling back", async () => {
  const p = new Command().name("loom"); p.command("share").action(() => {}); p.command("team").action(() => {});
  registerTeamsR4Cli(p, async () => ({ teamsR4: async () => ({ run: { id: "r1", status: "planning" } }) }) as any, async () => ({ id: "p" }) as any);
  const log = vi.spyOn(console, "log").mockImplementation(() => {}), before = outputDiagnostics.fallbacks;
  await p.parseAsync(["shared", "recipes", "run", "Plan"], { from: "user" });
  expect(log.mock.calls).toEqual([["✓ Started run r1 · planning"]]);
  expect(outputDiagnostics.fallbacks).toBe(before);
});

it.each(["day", "agent", "model", "chat"])("costs by %s aligns columns and preserves small prices", by => {
  const totals = { usd: 0.001, estUsd: 0.002, turns: 1, tokensIn: 43, tokensOut: 2, cachedIn: 20 };
  const value = { by, totals, rows: [{ ...totals, [by === "agent" ? "agentId" : by]: "sample", cacheShare: 20 / 43, cacheSavedUsd: 0.001 }] };
  expect(costsText(value)).toContain("Cost");
  expect(costsText(value)).toContain("sample");
  expect(costsText(value)).toContain("Total: $0.0010 · estimated $0.0020 · 1 turn");
  if (by === "model") { expect(costsText(value, true)).toContain("Cache share"); expect(costsText(value, true)).toContain("47%"); expect(costsText(value, true)).toContain("$0.0010"); }
});
