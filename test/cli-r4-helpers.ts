import { Command } from "commander";
import type { DaemonClient } from "../src/daemon/client.js";
import { registerAgenticCli } from "../src/cli/r4-agentic.js";
import { registerR4Agents } from "../src/cli/r4-agents.js";
import { registerAutomationCli } from "../src/cli/r4-auto.js";
import { registerR4Brain } from "../src/cli/r4-brain.js";
import { registerCostCommands } from "../src/cli/r4-cost.js";
import { registerR4Insights } from "../src/cli/r4-insights.js";
import { registerR4Orchestra } from "../src/cli/r4-orch.js";
import { registerPhoneCommands } from "../src/cli/r4-phone.js";
import { registerR4Review } from "../src/cli/r4-review.js";
import { registerTeamsR4Cli } from "../src/cli/r4-teams.js";
import { registerWorkspaceCommands } from "../src/cli/r4-workspace.js";
export function r4Program(client?: DaemonClient, id = "project") {
  const p = new Command().name("loom").exitOverride();
  for (const name of ["agents", "costs", "share", "team", "orchestra:approve <run>", "budget <id> [usd]"]) p.command(name).description("existing command").action(() => {});
  p.command("triggers").description("list triggers").option("--json", "print JSON");
  p.command("triggers:add <prompt>").description("add a trigger").option("--every <duration>", "repeat interval").option("--cron <expression>", "cron expression");
  p.command("triggers:preview <prompt>").requiredOption("--payload <file>", "sample JSON payload").option("--event <event>", "webhook event");
  const connect = async () => client!;
  const current = async () => (await client!.project(id)).project;
  registerAgenticCli(p); registerR4Agents(p, connect, current); registerAutomationCli(p, connect, current);
  registerR4Brain(p, connect, current); registerCostCommands(p, connect); registerR4Insights(p);
  registerR4Orchestra(p, connect, current); registerPhoneCommands(p); registerR4Review(p);
  registerTeamsR4Cli(p, connect, current); registerWorkspaceCommands(p);
  return p;
}
