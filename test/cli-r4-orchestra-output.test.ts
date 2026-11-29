import { Command } from "commander";
import { expect, it, vi } from "vitest";
import { registerR4Orchestra } from "../src/cli/r4-orch.js";
import { runReport } from "../src/core/orchestra-r4/model.js";
const run = { id: "run", status: "running", held: true, goal: "Fixture", costUsd: 0, createdAt: 0, updatedAt: 1000, tasks: [{ id: "h1", title: "write docs", agent: "demo-2", status: "running", files: [] }, { id: "h2", title: "check docs", agent: "demo-3", status: "running", files: [] }] } as any;
const cases = [["orchestra:add", "run", "write", "docs"], ["orchestra:say", "run", "check", "spelling"], ["orchestra:skip", "run", "h1"], ["orchestra:hold", "run"], ["orchestra:release", "run"], ["orchestra:rerun", "run"], ["orchestra:diff", "run", "other"], ["orchestra:report", "run"], ["orchestra:approve", "run"]];
it.each(cases.map(args => [args.join(" "), args] as const))("%s prints text or one JSON object", async (_name, args) => {
  for (const json of [false, true]) {
    const out: string[] = [];
    const request = vi.fn(async (_id, path) => path.endsWith("/report") ? runReport(run, 1000) : path.startsWith("compare?") ? { a: runReport(run, 1000), b: runReport({ ...run, id: "other" }, 1000), tasks: [] } : { run });
    const program = new Command(); program.command("orchestra:approve <run>").description("approve a plan");
    registerR4Orchestra(program, async () => ({ r4Orchestra: request }) as any, async () => ({ id: "p" }));
    const log = vi.spyOn(console, "log").mockImplementation(s => { out.push(s); });
    try {
      await program.parseAsync([...args, ...(json ? ["--json"] : [])], { from: "user" });
      expect(out).toHaveLength(1);
      if (json) expect(JSON.parse(out[0]!)).toBeTypeOf("object");
      else expect(out[0]).not.toMatch(/^[{[]/);
      if (args[0] === "orchestra:diff" && !json) { expect(out[0]).toContain("Run"); expect(out[0]).toContain("$0.0000"); expect(out[0]).toContain("No tasks to compare."); }
      if (args[0] === "orchestra:say") { expect(request.mock.calls[0]![2]).toEqual({ text: "check spelling" }); if (!json) expect(out[0]).toContain("note sent to 2 workers"); }
      if (args[0] === "orchestra:add") expect(request.mock.calls[0]![2]).toMatchObject({ text: "write docs" });
      if (args[0] === "orchestra:report" && !json) { expect(out[0]).toBe(runReport(run, 1000).markdown); }
    } finally { log.mockRestore(); }
  }
});
