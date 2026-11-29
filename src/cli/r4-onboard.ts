import type { Command } from "commander";
import { quoteDirectory } from "./common.js";
import { projectReadiness } from "../core/help/readiness.js";
import path from "node:path";
import fs from "node:fs";
import { projectsRoot, projectGit } from "../core/project-creation.js";
import { demoDestination, resetDemoProject } from "../core/demo-project.js";
import { BUILTIN_PROVIDERS } from "../core/providers.js";
import { createInterface } from "node:readline/promises";
import { emitKeypressEvents } from "node:readline";
import type { DaemonClient } from "../daemon/client.js";
import { helpGuides, whatsNew } from "../core/help/catalog.js";
import { lessons, scenarioNames } from "../core/help/scenarios.js";
import { saveTutorialProgress, tutorialProgress } from "../core/help/tutorial.js";

interface Dependencies { ensureDaemon: () => Promise<DaemonClient>; currentProject: (client: DaemonClient) => Promise<{ id: string }> }
export function registerR4Onboard(program: Command, deps: Dependencies) {
  program.command("guide [topic]").description("read or search the bundled offline help guides").action((topic?: string) => {
    const all = helpGuides().map(g => ({ ...g, id: g.id === "templates" ? "starters" : g.id }));
    if (!all.length) return void console.log("This install has no bundled guides — see https://github.com/nickthelegend/loom/tree/main/docs/help");
    const id = topic === "starters" || topic === "templates" ? (all.some(g => g.id === "starters") ? "starters" : "templates") : topic;
    const exact = all.find(g => g.id === id);
    if (exact) return void console.log(exact.body + (topic === "templates" ? "\nFor prompt templates: loom templates" : ""));
    const guides = topic ? helpGuides(topic).map(g => ({ ...g, id: g.id === "templates" ? "starters" : g.id })) : all;
    if (!guides.length) throw new Error(`no guide matching ${topic}; run loom guide to list topics`);
    console.log(topic && guides.length === 1 ? guides[0]!.body : guides.map(g => `${g.id} — ${g.title}${topic ? `: ${g.body.replace(/^#.*\n/, "").trim().split(/\n\s*\n/)[0]?.replace(/\n/g, " ").split(/(?<=[.!?])\s/)[0]}` : ""}`).join("\n"));
  });
  program.command("whatsnew").description("highlights for this Loom release").action(() => {
    const release = whatsNew(); console.log(`Loom ${release.version}\n` + release.highlights.map(h => `• ${h.text}\n  Show me: loom guide ${h.topic}`).join("\n"));
  });
  program.command("ready").description("check this project's readiness for agents").option("--fix", "draft missing instructions and ignore Loom metadata").option("--json", "print the readiness report as JSON").action(async opts => {
    const client = await deps.ensureDaemon(), project = await deps.currentProject(client);
    const r = await client.onboard.ready(project.id, Boolean(opts.fix));
    console.log(opts.json ? JSON.stringify(r) : formatReadiness(r));
  });
  program.command("examples [action] [name]").description("list bundled examples, or install one").action(async (action?: string, name?: string) => {
    const client = await deps.ensureDaemon();
    const { examples } = await client.onboard.examples();
    if (!action) return void console.log(examples.map(e => `${e.name} (${e.kind}) — ${e.description}`).join("\n"));
    if (action !== "install" || !name) throw new Error(`List examples with loom examples, or install one with loom examples install <name>: ${examples.map(e => e.name).join(", ")}`);
    const example = examples.find(e => e.name === name); if (!example) throw new Error(`no example called "${name}" — choose ${examples.map(e => e.name).join(", ")}`);
    const result = await client.onboard.install(name, example.kind === "trigger" ? (await deps.currentProject(client)).id : undefined);
    console.log(`${result.installed ? "Installed" : "Already installed"}: ${name}${example.kind === "trigger" ? " (disabled; review before enabling)" : ""}`);
  });
  const init = program.commands.find(c => c.name() === "init");
  const templateOption = init?.options.find(o => o.long === "--template");
  if (templateOption) templateOption.description = "alias for --starter";
  init?.option("--starter <name>", "starter name, Git URL or directory").option("--list-starters", "list bundled starters");
  init?.hook("preAction", async command => {
    if (command.opts().listStarters) command.setOptionValue("listTemplates", true);
    if (command.opts().starter) command.setOptionValue("template", command.opts().starter);
    if (command.opts().listTemplates) return;
    const source = command.opts().template;
    if (!source) return;
    const { starterTemplates, starterName } = await import("../core/starter-templates.js");
    if (starterTemplates().some(t => t.name === starterName(source))) return;
    if (!/[\/\\:.]/.test(source) && !fs.existsSync(source)) throw new Error(`no starter called "${source}" — loom init --list-starters shows: ${starterTemplates().map(t => t.name).join(", ")}`);
    const { applyExternalTemplate } = await import("../core/help/templates.js");
    await applyExternalTemplate(process.cwd(), source);
    command.setOptionValue("template", undefined);
  });
  init?.hook("postAction", async command => {
    if (command.opts().listTemplates) return;
    let needsGit = false;
    if (command.opts().template || command.opts().starter) {
      const dir = process.cwd();
      const git = await projectGit(["rev-parse", "--git-dir"], dir).then(() => true).catch(() => false);
      if (!git) {
        const yes = command.opts().yes || (process.stdin.isTTY && await askYesNo("Initialize Git and create the first commit? [y/N] "));
        if (yes) {
          await projectGit(["init"], dir);
          await projectGit(["add", "--", "."], dir);
          await projectGit(["-c", "user.name=Loom", "-c", "user.email=loom@localhost", "-c", "commit.gpgsign=false", "commit", "-m", "Start project"], dir);
          console.log("Created the first Git commit.");
        } else needsGit = true;
      }
    }
    const readiness = await projectReadiness(process.cwd());
    console.log(needsGit
      ? `Next: ${readiness.checks.some(c => c.fix) ? "loom ready --fix, then " : ""}git init && git add . && git commit -m "Start project", then loom ready`
      : readinessNext(readiness));
  });
  program.command("try")
    .description("try Loom with a scripted, offline, free demo project")
    .option("--dir <path>", "demo directory (default: <projectsRoot>/loom-demo)")
    .option("--no-open", "print the URL without opening a browser")
    .option("--agents <n>", "number of demo agents in a new project (1–8)", "3")
    .option("--scenario <name>", "run fleet, review or memory with offline Demo agents")
    .option("--json", "print one demo result as JSON")
    .option("--reset", "restore the demo's first commit after confirmation")
    .action(async opts => runTry(await deps.ensureDaemon(), opts));
  program.command("tutorial").description("four interactive lessons using offline Demo agents").option("--resume", "resume saved progress (the default)").option("--restart", "start the four lessons over").action(async opts => {
    if (!process.stdin.isTTY) throw new Error("loom tutorial needs an interactive terminal");
    const client = await deps.ensureDaemon();
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try { await tutorialSession(client, Boolean(opts.resume), question => rl.question(question), text => console.log(text), Boolean(opts.restart)); }
    finally { rl.close(); }
  });
  program.command("providers:guide").description("add a key, test it, pick a default model and add a model agent").action(async () => {
    if (!process.stdin.isTTY) throw new Error("loom providers:guide needs an interactive terminal");
    const client = await deps.ensureDaemon();
    await providerSession(client, async () => deps.currentProject(client), async question => {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try { return await rl.question(question); } finally { rl.close(); }
    }, secretQuestion, chooseModel, text => console.log(text));
  });
}
export async function tutorialSession(client: DaemonClient, _resume: boolean, ask: (question: string) => Promise<string>, print: (text: string) => void, restart = false) {
  const progress = restart ? { completed: [] as string[], project: undefined as string | undefined } : tutorialProgress();
  const dir = path.join(projectsRoot(), "loom-tutorial");
  const saved = progress.project ? (await client.listProjects()).projects.find(p => p.id === progress.project && !p.missing && path.resolve(p.dir) === dir && fs.existsSync(p.dir)) : undefined;
  if (!saved) {
    progress.completed = [];
    if (fs.existsSync(dir)) {
      const existing = (await client.listProjects()).projects.find(p => path.resolve(p.dir) === dir);
      if (existing && (existing.activity?.length || existing.agents.some(a => a.busy))) throw new Error("The tutorial is still running; watch it in the app, then try again.");
      await resetDemoProject(dir);
    }
    progress.project = (await client.tryProject({ dir })).project.id;
  }
  saveTutorialProgress(progress);
  const remaining = lessons.filter(l => !progress.completed.includes(l.id));
  if (remaining.length && progress.completed.length) print(`Picking up at lesson ${lessons.indexOf(remaining[0]!) + 1} of 4 — loom tutorial --restart starts over`);
  print(`Tutorial project: ${dir}`);
  if (remaining.length) print(`Before trying the commands yourself:\n  cd ${quoteDirectory(dir)}`);
  for (const lesson of remaining) {
    print(`\nLesson ${lessons.indexOf(lesson) + 1} of 4 · ${lesson.title}\n${lesson.why}\n${lesson.instruction}\n${lesson.commands.map(c => `$ ${c}`).join("\n")}`);
    const answer = await ask("Press Enter to try it, or q to save and quit: ");
    if (answer.trim().toLowerCase() === "q") { print("Progress saved. Next: loom tutorial"); return; }
    const result = await client.onboard.lesson(progress.project!, lesson.id);
    print(await waitForLesson(client, progress.project!, result));
    const chat = result.run ? (await client.orchestraRun(progress.project!, result.run.id)).run.chat : result.chat;
    print(`Try it yourself: ${lesson.commands.at(-1)}\nInspect it at ${client.baseUrl}/app#p/${progress.project}${chat ? `/c/${chat}` : ""}`);
    progress.completed.push(lesson.id); saveTutorialProgress(progress);
  }
  print("Tutorial complete. Next: loom init in your project, then loom ready. Replay with loom tutorial --restart, or explore loom guide.");
}

export function formatReadiness(r: Awaited<ReturnType<DaemonClient["onboard"]["ready"]>>) {
  return `${r.checks.filter(c => c.ok).length} of ${r.checks.length} checks passed · ${r.score}/100${r.stack ? ` · ${r.stack}` : ""}\n`
    + r.checks.map(c => `${c.ok ? "✓" : "○"} ${c.label}: ${c.detail}${c.note ? ` (${c.note})` : ""}`).concat(r.applied).join("\n")
    + `\n${readinessNext(r)}`;
}
function readinessNext(r: Awaited<ReturnType<typeof projectReadiness>>) {
  const fixes = r.checks.flatMap(c => c.fix ? [c.fix[0]!.toLowerCase() + c.fix.slice(1)] : []);
  return fixes.length ? `Next: loom ready --fix to ${fixes.join(" and ")}, then loom ready`
    : r.score === 100 ? 'Next: loom send "Explain this project" --wait'
    : "Next: loom ready to review the remaining checks";
}
async function askYesNo(question: string) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return /^y(?:es)?$/i.test((await rl.question(question)).trim()); } finally { rl.close(); }
}
export async function runTry(client: DaemonClient, opts: { dir?: string; agents?: string; scenario?: string; open?: boolean; json?: boolean; reset?: boolean }, confirm = askYesNo) {
  const agents = Number(opts.agents ?? 3);
  if (!Number.isInteger(agents) || agents < 1 || agents > 8) throw new Error("agents must be an integer from 1 to 8");
  if (opts.scenario && !scenarioNames.includes(opts.scenario as typeof scenarioNames[number])) throw new Error("scenario must be fleet, review or memory");
  if (opts.scenario && agents < 3) throw new Error("scenarios need at least three Demo agents");
  const input = { ...(opts.dir ? { dir: path.resolve(opts.dir) } : {}), agents };
  if (opts.reset) {
    if (confirm === askYesNo && !process.stdin.isTTY) throw new Error("loom try --reset needs an interactive terminal to confirm removing demo changes.");
    const dir = demoDestination(input);
    const existing = (await client.listProjects()).projects.find(p => path.resolve(p.dir) === dir);
    if (existing && (existing.activity?.length || existing.agents.some(a => a.busy))) throw new Error("The demo is still running; watch it in the app, then reset it.");
    if (!await confirm(`Reset ${dir} to its first commit and remove new files? [y/N] `)) { console.log("Demo kept. Next: loom try --no-open"); return; }
    await resetDemoProject(dir);
  }
  const { project } = await client.tryProject(input);
  let url = `${client.baseUrl}/app?tour=1#p/${encodeURIComponent(project.id)}`;
  if (opts.scenario) {
    const result = await client.onboard.scenario(project.id, opts.scenario);
    const chat = result.chat ?? result.review?.chat ?? result.run?.chat;
    url = `${client.baseUrl}/app#p/${project.id}${chat ? `/c/${chat}` : ""}`;
    if (opts.json) console.log(JSON.stringify(result));
    else {
      console.log(opts.scenario === "fleet" ? `Fleet demo started: ${project.agents[0]!.id} plans, ${project.agents.slice(1, 3).map(a => a.id).join(" and ")} build` : `${opts.scenario === "review" ? "Review" : "Memory"} demo started`);
      console.log(`${result.run ? `Watch: loom orchestra ${result.run.id} --watch` : "Watch the demo chat"} · ${url}`);
    }
  } else if (opts.json) console.log(JSON.stringify({ project }));
  else {
    console.log(`Demo — scripted, offline, free\n${url}\nProject: ${project.dir}\nAgents: ${project.agents.map(a => `${a.id}@${a.options?.model ?? "demo-smart"}`).join(", ")}`);

    console.log(`\nNext:\n  cd ${quoteDirectory(project.dir)}\n  loom send "add dark mode" --agent ${project.agents[0]!.id} --wait\n  loom send "add a todo filter" --wait\n  loom log\n  loom tutorial   four short lessons`);
  }
  if (opts.open !== false && process.stdout.isTTY) { const { openInBrowser } = await import("../hub/supabase-client.js"); openInBrowser(url); }
}
export async function waitForLesson(client: DaemonClient, project: string, result: { run?: { id: string }; chat?: string }) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (result.run) {
      const { run } = await client.orchestraRun(project, result.run.id);
      if (run.status === "completed") return run.tasks.map(t => `${t.title}: ${t.status}`).join("\n");
      if (["failed", "aborted", "waiting_human"].includes(run.status)) throw new Error(`demo fleet ${run.status}; inspect it and resume the tutorial`);
    } else {
      const { events } = await client.events(project, undefined, 200);
      const failed = events.find(e => e.chat === result.chat && e.kind === "error");
      if (failed) throw new Error(String(failed.payload.message ?? "demo turn failed"));
      if (events.some(e => e.chat === result.chat && e.kind === "run_complete")) return events.filter(e => e.chat === result.chat && e.kind === "message" && e.agentId).map(e => String(e.payload.text ?? "")).join("\n");
    }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error("demo lesson timed out; inspect the project and run loom tutorial --resume");
}
export interface GuideModel { id: string; free?: boolean; contextLength?: number; contextWindow?: number; context?: number; inputCost?: number; outputCost?: number }
export function modelChoices(models: GuideModel[], filter = "", suggested?: string) {
  const matches = models.filter(m => m.id.toLowerCase().includes(filter.toLowerCase()));
  return [...matches].sort((a, b) => Number(b.id === suggested) - Number(a.id === suggested)).slice(0, 15);
}
export function modelMenu(models: GuideModel[], filter = "", suggested?: string, selected = 0) {
  return ["3/4 Choose a model · type to filter, ↑/↓ to select, Enter to save", ...modelChoices(models, filter, suggested).map((m, i) => {
    const context = m.contextLength ?? m.contextWindow ?? m.context;
    const price = m.free || m.inputCost === 0 && m.outputCost === 0 ? "free" : m.inputCost !== undefined || m.outputCost !== undefined ? "priced" : "price unknown";
    return `${i === selected ? ">" : " "} ${m.id} · ${price} · ${context ? `${context.toLocaleString("en-US")} context` : "context unknown"}${m.id === suggested ? " · suggested" : ""}`;
  }), `Filter: ${filter || "(all models; first 15 shown)"}`].join("\n");
}
export async function providerSession(client: DaemonClient, project: () => Promise<{ id: string }>, ask: (question: string) => Promise<string>, secret: (question: string) => Promise<string>, choose: (models: GuideModel[], suggested?: string) => Promise<string>, print: (text: string) => void) {
  const providers = (await client.providers()).providers.filter(p => BUILTIN_PROVIDERS.some(b => b.id === p.id) && !["linear", "jira", "gitlab"].includes(p.id));
  print("1/4 Choose a provider\n" + providers.map((p, i) => `${i + 1}. ${p.label}`).concat(`${providers.length + 1}. Custom (OpenAI-compatible)`).join("\n"));
  let provider = "", baseUrl = "";
  for (;;) {
    const answer = (await ask("Provider number or name: ")).trim();
    const found = providers.find((p, i) => String(i + 1) === answer || p.label.toLowerCase() === answer.toLowerCase() || p.id === answer);
    if (found) { provider = found.id; break; }
    if (answer === String(providers.length + 1) || /^custom$/i.test(answer)) {
      provider = (await ask("Custom provider name (letters, numbers and hyphens): ")).trim();
      baseUrl = (await ask("OpenAI-compatible base URL: ")).trim();
      break;
    }
    print("Choose a provider from the list, or Custom.");
  }
  const key = await secret("API key: ");
  await client.onboard.provider("key", { provider, key, ...(baseUrl ? { baseUrl } : {}) });
  print("2/4 Testing credentials and fetching models…");
  const tested = await client.onboard.provider("test", { provider }) as Awaited<ReturnType<DaemonClient["onboard"]["provider"]>> & { modelDetails?: GuideModel[]; suggestedModel?: string };
  const details = tested.modelDetails ?? (await client.api<{ models: GuideModel[] }>("GET", `/api/models?provider=${encodeURIComponent(provider)}`)).models;
  const models = (tested.models ?? []).map(id => details.find(m => m.id === id) ?? { id });
  if (!models.length) throw new Error("This provider returned no models. Check the key and try loom providers:guide again.");
  const suggested = tested.suggestedModel ?? models.find(m => m.free)?.id ?? models[0]!.id;
  const model = await choose(models, suggested);
  await client.onboard.provider("default", { provider, model });
  const projects = (await client.listProjects()).projects.filter(p => !p.missing);
  if (!projects.length) { print("Saved. Add it to a project later with loom agents:add model."); return; }
  let current = await project().catch(() => undefined);
  if (!current) {
    print("4/4 Choose a project\n" + projects.map((p, i) => `${i + 1}. ${p.name}`).join("\n"));
    const answer = (await ask("Project number (blank to add later): ")).trim();
    current = projects[Number(answer) - 1];
    if (!current) { print("Saved. Add it to a project later with loom agents:add model."); return; }
  } else if (/^n/i.test((await ask("4/4 Add a model agent to the current project? [Y/n] ")).trim())) { print("Saved. Add it later with loom agents:add model."); return; }
  const result = await client.onboard.provider("agent", { provider, project: current.id });
  print(`Added model agent ${result.agent!.id}. Next: loom send "Explain this project" --agent ${result.agent!.id} --wait`);
}
function chooseModel(models: GuideModel[], suggested?: string): Promise<string> {
  emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true); process.stdin.resume();
  return new Promise((resolve, reject) => {
    let filter = "", selected = 0, lines = 0;
    const draw = () => {
      if (lines) process.stdout.write(`\x1b[${lines - 1}A\r\x1b[J`);
      const menu = modelMenu(models, filter, suggested, selected);
      lines = menu.split("\n").length; process.stdout.write(menu);
    };
    const done = (error?: Error, model?: string) => {
      process.stdin.removeListener("keypress", input); process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write("\n");
      if (error) reject(error); else resolve(model!);
    };
    const input = (text: string, key: { name?: string; ctrl?: boolean }) => {
      if (key.ctrl && key.name === "c" || key.name === "escape") return done(new Error("Model selection cancelled. Run loom providers:guide to continue."));
      const choices = modelChoices(models, filter, suggested);
      if (key.name === "return") { if (choices[selected]) done(undefined, choices[selected]!.id); return; }
      if (key.name === "up") selected = Math.max(0, selected - 1);
      else if (key.name === "down") selected = Math.min(Math.max(0, choices.length - 1), selected + 1);
      else if (key.name === "backspace") { filter = filter.slice(0, -1); selected = 0; }
      else if (text && !key.ctrl && !/[\x00-\x1f\x7f]/.test(text)) { filter += text; selected = 0; }
      draw();
    };
    process.stdin.on("keypress", input); draw();
  });
}
function secretQuestion(prompt: string): Promise<string> {
  process.stdout.write(prompt); process.stdin.setRawMode(true); process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = "";
    const done = (err?: Error) => { process.stdin.removeListener("data", input); process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write("\n"); err ? reject(err) : resolve(value); };
    const input = (data: Buffer) => { for (const c of data.toString()) { if (c === "\u0003") return done(new Error("cancelled")); if (c === "\r" || c === "\n") return done(); if (c === "\u007f") value = value.slice(0, -1); else if (c >= " ") value += c; } };
    process.stdin.on("data", input);
  });
}
