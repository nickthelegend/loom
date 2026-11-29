import { afterEach, expect, it, vi } from "vitest";
import * as daemonModule from "../src/daemon/client.js";
import * as common from "../src/cli/common.js";
import { outputDiagnostics } from "../src/cli/output.js";
import { r4Program } from "./cli-r4-helpers.js";
const cases = [
  ["hooks", "test", "turn-finished"], ["skill:from-chat", "main", "saved-steps"],
  ["webhooks", "add", "https://example.invalid/hook", "--events", "pr_merged"], ["webhooks", "remove", "hook"],
  ["git:resolve", "--agent", "echo"], ["review:pr", "1", "echo"],
  ["shared", "recipes", "publish", "Plan"], ["shared", "recipes", "run", "Plan"], ["pass", "fixture-person"],
];
afterEach(() => { vi.restoreAllMocks(); process.exitCode = 0; });
it.each(cases.map(args => [args.join(" "), args] as const))("%s formats text and JSON without invoking an external service", async (_name, args) => {
  const fake = {
    project: async () => ({ project: { id: "p", name: "Fixture", agents: [] } }),
    api: vi.fn(async (_method, route) => route.endsWith("/test") ? { code: 0, timedOut: false, output: "Hook finished" } : { dir: "saved-steps", file: "saved-steps/SKILL.md", draft: true, enabled: false }),
    automation: vi.fn(async (_route, method) => method === "DELETE" ? { removed: true } : { webhook: { id: "hook", url: "https://example.invalid/hook", events: ["pr_merged"] } }),
    reviewR4: vi.fn(async route => route.endsWith("/git/resolve") ? { chat: "resolve", agent: "echo" } : { review: { reviewId: "review", status: "done" }, draft: "Review draft" }),
    teamsR4: vi.fn(async (_id, route) => route === "/shares" ? { url: "http://127.0.0.1/share/fixture" } : route.endsWith("/publish") ? { path: ".loom/shared/recipes/Plan.json", entry: { name: "Plan" } } : { run: { id: "run", status: "running" } }),
  } as unknown as daemonModule.DaemonClient;
  vi.spyOn(daemonModule, "ensureDaemon").mockResolvedValue(fake);
  vi.spyOn(common, "resolveCurrentProject").mockImplementation(async () => (await fake.project("p")).project);
  for (const json of [false, true]) {
    const fallbackCount = outputDiagnostics.fallbacks;
    const out: string[] = []; const log = vi.spyOn(console, "log").mockImplementation(s => { out.push(s); });
    try {
      await r4Program(fake, "p").parseAsync([...args, ...(json ? ["--json"] : [])], { from: "user" });
      expect(out).toHaveLength(1);
      if (json) expect(JSON.parse(out[0]!)).toBeTypeOf("object");
      else { expect(outputDiagnostics.fallbacks).toBe(fallbackCount); expect(out[0]).not.toMatch(/^[{[]/); expect(out[0]!.length).toBeGreaterThan(0);
        if (args[0] === "git:resolve") expect(out[0]).toBe("✓ Sent conflicts to echo · chat resolve");
        if (args[0] === "review:pr") expect(out[0]).toBe("Review review · done\nReview draft"); }
    } finally { log.mockRestore(); }
  }
});
