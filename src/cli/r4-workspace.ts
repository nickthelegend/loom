import { addJsonOutput } from "./output.js";
import fs from "node:fs";
import type { Command } from "commander";
import { ensureDaemon } from "../daemon/client.js";
import { resolveCurrentProject } from "./common.js";

export function registerWorkspaceCommands(program: Command): void {
  const existing = (name: string) => program.commands.find(c => c.name() === name);
  addJsonOutput(existing("queue"), async () => {
    const c = await ensureDaemon(); return c.queue((await resolveCurrentProject(c)).id);
  });
  addJsonOutput(existing("digest"), async (_args, opts) => {
    const c = await ensureDaemon(), p = await resolveCurrentProject(c);
    return opts.scoreboard ? c.scoreboard(p.id, "7d") : c.digest(p.id, Date.now() - Math.max(0.1, Number(opts.since) || 12) * 3_600_000);
  });
  addJsonOutput(existing("version"), async () => {
    const { BUILD_REV } = await import("../daemon/system.js");
    try { const daemon = await (await ensureDaemon()).version(); return { cli: BUILD_REV, daemon, stale: daemon.rev !== BUILD_REV }; }
    catch (error) { return { cli: BUILD_REV, daemon: null, error: error instanceof Error ? error.message : String(error) }; }
  });
  addJsonOutput(existing("clients"), async (_args, opts) => {
    const c = await ensureDaemon();
    if (opts.prune) {
      const { clients } = await c.pairedClients(), cutoff = Date.now() - Math.max(1, Number(opts.days) || 30) * 86_400_000;
      const candidates = clients.filter(device => !device.push && !(device as typeof device & { owner?: boolean }).owner && (device.lastSeen ?? device.createdAt) < cutoff);
      if (!opts.dryRun) for (const device of candidates) await c.revokeClient(device.id);
      return { candidates, revoked: opts.dryRun ? [] : candidates.map(device => device.id), dryRun: !!opts.dryRun };
    }
    if (opts.revoke) { await c.revokeClient(opts.revoke); return { revoked: opts.revoke }; }
    if (opts.ping) return c.pushTest();
    return c.pairedClients();
  });
  addJsonOutput(existing("stats"), async (_args, opts) => {
    const c = await ensureDaemon(), days = Math.max(1, Math.min(90, Number(opts.days) || 1)), since = new Date();
    since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1));
    const { projects } = await c.listProjects(), rows = [], errors = [], byAgent = new Map<string, number>();
    let turns = 0, failed = 0, costUsd = 0;
    for (const p of projects) {
      try {
        const stats = await c.turnStats(p.id, { since: since.getTime(), days: 7 });
        const count = stats.leaderboard.reduce((n, a) => n + a.turns, 0), failures = stats.leaderboard.reduce((n, a) => n + a.errors, 0), cost = stats.leaderboard.reduce((n, a) => n + a.totalCostUsd, 0);
        turns += count; failed += failures; costUsd += cost;
        for (const a of stats.leaderboard) byAgent.set(a.agentId, (byAgent.get(a.agentId) ?? 0) + a.turns);
        rows.push({ project: p.id, name: p.name, turns: count, failed: failures, costUsd: cost });
      } catch (error) { errors.push({ project: p.id, error: error instanceof Error ? error.message : String(error) }); }
    }
    const busiest = [...byAgent].sort((a, b) => b[1] - a[1])[0];
    return { since: since.getTime(), days, turns, failed, costUsd, finishRate: turns ? (turns - failed) / turns * 100 : null, busiest: busiest ? { agent: busiest[0], turns: busiest[1] } : null, projects: rows, errors };
  });
  program.command('inbox').description('Needs-you inbox across projects').option('--json', 'print JSON').action(async (opts: { json?: boolean }) => {
    const result = await (await ensureDaemon()).workspace.inbox();
    if (opts.json) console.log(JSON.stringify(result));
    else console.log(result.items.length ? result.items.map(i => `${i.kind}\t${i.projectName}/${i.chat}\t${i.title}`).join('\n') : 'Nothing needs you.');
  });
  program.command('mission').description('Every running chat across projects').option('--json', 'print JSON').action(async (opts: { json?: boolean }) => {
    const result = await (await ensureDaemon()).workspace.mission();
    if (opts.json) console.log(JSON.stringify(result));
    else console.log(result.chats.length ? result.chats.map(c => `${c.projectName}/${c.title}\t${Math.floor(c.elapsedMs / 1000)}s\t${c.costUsd == null ? 'cost unknown' : '$' + c.costUsd.toFixed(4)}\t${c.lastLine}`).join('\n') : 'No chats running.');
  });
  program.command('notes').description('Read or replace project Markdown notes').option('-p, --project <id>', 'project id or name').option('--set <text>', 'replace the notes').option('--file <path>', 'read notes from a file; - for stdin').option('--json', 'print JSON').action(async (opts: { project?: string; set?: string; file?: string; json?: boolean }) => {
    if (opts.set !== undefined && opts.file !== undefined) throw new Error('Use either --set or --file');
    const client = await ensureDaemon();
    const project = opts.project ? (await client.project(opts.project)).project : await resolveCurrentProject(client);
    const current = await client.workspace.notes(project.id);
    const text = opts.file !== undefined ? fs.readFileSync(opts.file === '-' ? 0 : opts.file, 'utf8') : opts.set;
    const result = text === undefined ? current : await client.workspace.saveNotes(project.id, text, current.revision);
    if (opts.json) console.log(JSON.stringify(result)); else process.stdout.write(result.text ? result.text + (result.text.endsWith('\n') ? '' : '\n') : 'No project notes. Add some with loom notes --set <text>.\n');
  });
  program.command('chat-files').description('List files produced or received in a chat').option('-p, --project <id>', 'project id or name').option('--chat <id>', 'chat id', 'main').option('--json', 'print JSON').action(async (opts: { project?: string; chat: string; json?: boolean }) => {
    const client = await ensureDaemon(), project = opts.project ? (await client.project(opts.project)).project : await resolveCurrentProject(client);
    const result = await client.workspace.files(project.id, opts.chat);
    console.log(opts.json ? JSON.stringify(result) : (result.files.map(f => `${f.path}\t${f.direction}\tmessage ${f.eventId}`).join('\n') || 'No files in this chat yet.'));
  });
}
