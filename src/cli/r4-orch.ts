import { emit, configureOutput } from "./output.js";
import fs from "node:fs";
import type { Command } from "commander";
import { DaemonClient } from "../daemon/client.js";
import type { OrchestraRun } from "../core/orchestra.js";
import type { runReport } from "../core/orchestra-r4/model.js";

export function registerR4Orchestra(program: Command, connect: () => Promise<DaemonClient>, project: (c: DaemonClient) => Promise<{ id: string }>): void {
  const existingCommands = new Set(program.commands);
  const request = async <T>(path: string, body?: Record<string, unknown>) => {
    const c = await connect(), p = await project(c);
    return c.r4Orchestra<T>(p.id, path, body);
  };
  const post = async (run: string, action: string, body: Record<string, unknown> = {}) => {
    const result = await request<{ run: OrchestraRun }>(`${encodeURIComponent(run)}/${action}`, body);
    if (action === "say") {
      const workers = result.run.tasks.filter(t => t.status === "running").length;
      emit(result, { text: `✓ note sent to ${workers} worker${workers === 1 ? "" : "s"}; saved for future workers.` });
      return;
    }
    if (action === "tasks") {
      const task = result.run.tasks.at(-1)!;
      emit(result, { text: `✓ added ${task.id} "${task.title}" → ${task.agent}` });
      return;
    }
    emit(result, { text: `${result.run.id} · ${result.run.held && !["completed", "failed", "aborted", "moved"].includes(result.run.status) ? "held" : result.run.status}` });
  };
  program.command("orchestra:add <run> <task...>").description("add a task to an active run")
    .option("--agent <agent>", "worker agent@model").option("--after <task>", "dependency task id")
    .action((run: string, text: string[], opts: { agent?: string; after?: string }) => post(run, "tasks", { text: text.join(" "), agent: opts.agent, after: opts.after }));
  program.command("orchestra:skip <run> <task>").description("skip a task and its dependent tasks")
    .action((run: string, task: string) => post(run, `tasks/${encodeURIComponent(task)}/skip`));
  for (const action of ["hold", "release"]) program.command(`orchestra:${action} <run>`).description(action === "hold" ? "pause task dispatch for an active run" : "resume task dispatch for a held run").action((run: string) => post(run, action));
  program.command("orchestra:say <run> <note...>").description("send a note to current and future workers").action((run: string, text: string[]) => post(run, "say", { text: text.join(" ") }));
  program.command("orchestra:rerun <run>").description("run a saved plan again")
    .option("-w, --workers <fleet>", "replacement comma-separated fleet or @saved fleet").option("--only-failed", "repeat unsuccessful tasks on the source integration branch")
    .action((run: string, opts: { workers?: string; onlyFailed?: boolean }) => post(run, "rerun", { onlyFailed: !!opts.onlyFailed, ...(opts.workers ? { workers: opts.workers.split(",").map(s => s.trim()) } : {}) }));
  program.command("orchestra:diff <a> <b>").description("compare saved run outcomes, cost, time and files")
    .action(async (a: string, b: string) => emit(await request(`compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`)));
  program.command("orchestra:report <run>").description("read or save the run report").option("--md <file>", "save Markdown")
    .action(async (run: string, opts: { md?: string }) => {
      const report = await request<ReturnType<typeof runReport>>(`${encodeURIComponent(run)}/report`);
      const markdown = report.markdown;
      if (opts.md) { fs.writeFileSync(opts.md, markdown); emit({ ...report, path: opts.md }, { text: `✓ Report saved to ${opts.md}` }); }
      else emit(report, { text: markdown });
    });
  program.commands.find(c => c.name() === "orchestra:approve")?.option("--plan <file>", "edited plan JSON (task array or { tasks })")
    .action(async (run: string, opts: { plan?: string }) => {
      const result = await request(`${encodeURIComponent(run)}/approve`, opts.plan ? { plan: JSON.parse(fs.readFileSync(opts.plan, "utf8")) } : {});
      emit(result, { text: "✓ plan approved" });
    });
  const approve = program.commands.find(c => c.name() === "orchestra:approve");
  if (approve) configureOutput([approve]);
  const start = program.commands.find(c => c.name() === "orchestrate");
  start?.option('--check <command>', 'command that must pass in each worker worktree')
    .option('--check-rounds <n>', 'worker repair rounds for failed checks (default 2)')
    .option('--task-minutes <n>', 'task time limit before asking you');
  // Keep the existing start/watch/apply action and its output contract intact.
  start?.hook("preAction", () => {
    const original = DaemonClient.prototype.startOrchestra;
    const opts = start.opts();
    DaemonClient.prototype.startOrchestra = function(id, body) {
      return original.call(this, id, { ...body, ...(opts.check !== undefined ? { check: opts.check } : {}),
        ...(opts.checkRounds !== undefined ? { checkRounds: Number(opts.checkRounds) } : {}),
        ...(opts.taskMinutes !== undefined ? { taskMinutes: Number(opts.taskMinutes) } : {}) });
    };
    start.hook("postAction", () => { DaemonClient.prototype.startOrchestra = original; });
  });
  configureOutput(program.commands.filter(command => !existingCommands.has(command)));
}
