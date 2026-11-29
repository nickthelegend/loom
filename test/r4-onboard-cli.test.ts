import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { Command } from "commander";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { LoomDaemon } from "../src/daemon/server.js";
import { DaemonClient } from "../src/daemon/client.js";
import { readDaemonConfig, writeDaemonConfig } from "../src/core/registry.js";
import { helpGuides } from "../src/core/help/catalog.js";
import { tutorialProgress } from "../src/core/help/tutorial.js";
import { registerR4Onboard, tutorialSession } from "../src/cli/r4-onboard.js";
import { tmpDir, makeProjectDir } from "./helpers.js";
let daemon: LoomDaemon, client: DaemonClient, project: string;
beforeAll(async () => {
  process.env.LOOM_HOME = tmpDir("r4-cli-home"); process.env.LOOM_NO_NOTIFY = "1"; process.env.LOOM_DEMO_DURATION_MS = "50";
  daemon = new LoomDaemon({ host: "127.0.0.1", port: 0, setup: { agents: async () => [] } }); await daemon.listen(); client = new DaemonClient(readDaemonConfig()!);
  const cfg = readDaemonConfig()!; cfg.projectsRoot = tmpDir("r4-cli-projects"); writeDaemonConfig(cfg);
  project = (await client.addProject(makeProjectDir())).project.id;
});
afterAll(async () => { await daemon.close(); });
async function cli(...args: string[]) {
  const program = new Command(); registerR4Onboard(program, { ensureDaemon: async () => client, currentProject: async () => ({ id: project }) });
  const output: string[] = []; const log = vi.spyOn(console, "log").mockImplementation((s: unknown) => { output.push(String(s)); });
  try { await program.parseAsync(args, { from: "user" }); return output.join("\n"); } finally { log.mockRestore(); }
}
it("registers guide without replacing Commander's help, and prints installed release highlights", async () => {
  expect(await cli("guide")).toContain("getting-started"); expect(await cli("guide", "templates")).toContain("--template");
  await expect(cli("guide", "does-not-exist")).rejects.toThrow("no guide");
  expect(await cli("whatsnew")).toContain("Show me: loom guide");
});
it("prints readiness JSON and installs examples through the daemon", async () => {
  const report = JSON.parse(await cli("ready", "--json", "--fix")); expect(report.applied).toHaveLength(2); expect(report.score).toBe(60);
  expect(await cli("examples")).toContain("daily-review"); expect(await cli("examples", "install", "daily-review")).toContain("disabled");
  expect(await cli("examples", "install", "small-change")).toContain("Installed"); expect(await cli("examples", "install", "small-change")).toContain("Already installed");
});
it("runs the interactive tutorial, quits, resumes only missing lessons, and saves actual completion", async () => {
  let answer = 0; const output: string[] = [];
  await tutorialSession(client, false, async () => ++answer === 1 ? "" : "q", s => output.push(s));
  expect(tutorialProgress().completed).toEqual(["send"]);
  output.length = 0;
  await tutorialSession(client, true, async () => "", s => output.push(s));
  expect(tutorialProgress().completed).toEqual(["send", "steer", "fleet", "memory"]);
  expect(output.join("\n")).toContain("copper lantern"); expect(output.join("\n")).toContain("Steering received");
  expect(output.join("\n")).not.toContain("Send a request"); expect(output.at(-1)).toContain("Tutorial complete");
});
it("extends the existing init command with directory templates without changing its normal action", async () => {
  const source = tmpDir("r4-cli-source"); fs.writeFileSync(path.join(source, "copied.txt"), "copied");
  const destination = tmpDir("r4-cli-dest");
  // A child changes cwd without racing the daemon's other tests. This is the real CLI, pointed only at the isolated test daemon.
  fs.mkdirSync(path.join(destination, ".loom")); fs.writeFileSync(path.join(destination, ".loom", "config.json"), JSON.stringify({ name: "template-cli", agents: [{ id: "echo", kind: "echo" }], brain: { extractor: "off" } }));
  const script = path.resolve("src/cli/index.ts"); const tsx = import.meta.resolve("tsx");
  const child = spawn(process.execPath, ["--import", tsx, script, "init", "--template", source, "--gitignore"], { cwd: destination, env: { ...process.env, LOOM_AUTO_RESTART: "0" }, stdio: ["ignore", "pipe", "pipe"] });
  let output = ""; child.stdout.on("data", b => { output += b; }); child.stderr.on("data", b => { output += b; });
  const code = await new Promise<number | null>((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  expect(output).toContain("template-cli"); expect(code, output).toBe(0); expect(fs.readFileSync(path.join(destination, "copied.txt"), "utf8")).toBe("copied");
});

it("runs loom try --scenario through the existing CLI entry point with only Demo agents", async () => {
  const script = path.resolve("src/cli/index.ts"), tsx = import.meta.resolve("tsx");
  const child = spawn(process.execPath, ["--import", tsx, script, "try", "--scenario", "review", "--no-open", "--json"], { env: { ...process.env, LOOM_AUTO_RESTART: "0" }, stdio: ["ignore", "pipe", "pipe"] });
  let output = ""; child.stdout.on("data", b => { output += b; }); child.stderr.on("data", b => { output += b; });
  const code = await new Promise<number | null>((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  expect(code, output).toBe(0);
  const result = JSON.parse(output.trim().split("\n").at(-1)!);
  expect(result.scenario).toBe("review"); expect(result.review.agents).toEqual(["demo-1", "demo-2"]);
});

it("opens every listed guide id as exactly one guide, while retaining word search", async () => {
  const ids = (await cli("guide")).split("\n").map(line => line.split(" — ")[0]);
  expect(ids).toEqual(helpGuides().map(g => g.id === "templates" ? "starters" : g.id));
  for (const id of ids) expect(await cli("guide", id!)).toBe(helpGuides().find(g => (g.id === "templates" ? "starters" : g.id) === id)!.body);
  expect(await cli("guide", "offline memory")).toContain("Brain");
});

async function polishCli(args: string[], cwd?: string) {
  const { spawn: launch } = await import("../src/core/process.js");
  const child = launch(process.execPath, ["--import", import.meta.resolve("tsx"), path.resolve("src/cli/index.ts"), ...args], { cwd, env: { ...process.env, LOOM_AUTO_RESTART: "0", NO_COLOR: "1", FORCE_COLOR: "0" }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout!.on("data", b => { output += b; }); child.stderr!.on("data", b => { output += b; });
  const code = await new Promise<number | null>((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  return { code, output };
}

it("keeps the tutorial's first edit real after the main demo was used, then resumes at lesson three by default", async () => {
  const { waitUntil } = await import("./helpers.js");
  const { saveTutorialProgress } = await import("../src/core/help/tutorial.js");
  const { project: demo } = await client.tryProject({ dir: path.join(tmpDir("first-run-demo"), "demo") });
  await client.send(demo.id, "add dark mode", "demo-1");
  await waitUntil(async () => (await client.events(demo.id)).events.some(e => e.kind === "run_complete"));
  saveTutorialProgress({ completed: [] });
  let prompts = 0; const output: string[] = [];
  await tutorialSession(client, false, async () => ++prompts <= 2 ? "" : "q", text => output.push(text));
  expect(output.join("\n")).toContain("Lesson 1 of 4 · Send a request");
  expect(output.join("\n")).toContain('$ loom send "Add dark mode"');
  expect(output.join("\n")).toContain("Updated styles.css");
  const { quoteDirectory } = await import("../src/cli/common.js");
  const tutorial = (await client.listProjects()).projects.find(p => p.id === tutorialProgress().project)!;
  const text = output.join("\n"), cd = `cd ${quoteDirectory(tutorial.dir)}`;
  expect(text.split(cd)).toHaveLength(2);
  expect(text.indexOf(cd)).toBeLessThan(text.indexOf("Lesson 1 of 4"));
  expect(text).toContain("A turn lets an agent change project files and report what it did.");
  expect(text).toContain("Steering adds guidance to a running turn without starting over.");
  expect(tutorialProgress().completed).toEqual(["send", "steer"]);
  expect(tutorialProgress().project).not.toBe(demo.id);
  output.length = 0;
  await tutorialSession(client, false, async () => "q", text => output.push(text));
  expect(output.find(text => text.includes("Lesson "))).toContain("Lesson 3 of 4");
  expect(output.join("\n")).toContain("Picking up at lesson 3 of 4");
  expect(output.join("\n")).not.toContain("Lesson 1 of 4");
});

it("recreates a missing tutorial project instead of losing the next session to a stale id", async () => {
  const { saveTutorialProgress } = await import("../src/core/help/tutorial.js");
  saveTutorialProgress({ project: "missing-project", completed: ["send", "steer"] });
  const output: string[] = [];
  await tutorialSession(client, false, async () => "q", text => output.push(text));
  expect(tutorialProgress().project).not.toBe("missing-project");
  expect(output.join("\n")).toContain("Lesson 1 of 4");
});

it("prints fleet watch instructions without JSON, and prints a single object with --json", async () => {
  const plain = await polishCli(["try", "--scenario", "fleet", "--no-open", "--dir", path.join(tmpDir("plain-scenario"), "demo")]);
  expect(plain.code, plain.output).toBe(0);
  expect(plain.output).toContain("Fleet demo started: demo-1 plans, demo-2 and demo-3 build");
  expect(plain.output).toContain("loom orchestra"); expect(plain.output).not.toContain("{"); expect(plain.output).not.toContain("Next:");
  const json = await polishCli(["try", "--scenario", "review", "--json", "--no-open", "--dir", path.join(tmpDir("json-scenario"), "demo")]);
  expect(json.code, json.output).toBe(0); expect(JSON.parse(json.output).scenario).toBe("review");
});

it("explains unknown starters before contacting the daemon and keeps both listing flags", async () => {
  const result = await polishCli(["init", "--template", "nosuch"]);
  expect(result.code).toBe(1);
  expect(result.output).toContain('no starter called "nosuch" — loom init --list-starters shows: web, api, library, cli, python');
  for (const flag of ["--list-starters", "--list-templates"]) {
    const listed = await polishCli(["init", flag]); expect(listed.code).toBe(0); expect(listed.output).toContain("web —"); expect(listed.output).not.toContain("static —");
  }
});

it("initializes an API starter and finishes with five readiness checks passed", async () => {
  const dir = tmpDir("init-api-ready");
  const initialized = await polishCli(["init", "--starter", "api", "--yes"], dir);
  expect(initialized.code, initialized.output).toBe(0); expect(initialized.output).toContain('Next: loom send "Explain this project" --wait');
  expect(initialized.output).not.toContain("ready --fix"); expect(initialized.output).not.toContain("then: loom chat");
  expect(initialized.output.match(/Next:/g)).toHaveLength(1);
  expect((await polishCli(["ready", "--fix"], dir)).code).toBe(0);
  const ready = await polishCli(["ready"], dir);
  expect(ready.code, ready.output).toBe(0); expect(ready.output).toContain("5 of 5 checks passed · 100/100");
  expect(ready.output).not.toContain("{");
});

it("gives actionable example errors and opens the starters guide with the old alias hint", async () => {
  await expect(cli("examples", "install", "nope")).rejects.toThrow('no example called "nope" — choose small-change, demo-team, daily-review, explain-code');
  await expect(cli("examples", "frob")).rejects.toThrow("List examples with loom examples");
  expect(await cli("guide", "starters")).toContain("--template");
  expect(await cli("guide", "templates")).toContain("For prompt templates: loom templates");
  const fleet = await cli("guide", "fleet");
  expect(fleet).toContain("orchestra —"); expect(fleet).not.toContain("# Orchestra");
});

it("prints supported install kinds and actionable Grok installation instructions", async () => {
  const help = await polishCli(["setup", "--help"]);
  expect(help.code).toBe(0); expect(help.output).toContain("install codex, claude-code or opencode");
  expect(help.output).not.toContain("or grok-code");
  const install = await polishCli(["setup", "install", "grok-code"]);
  expect(install.code).toBe(1); expect(install.output).toContain("Loom can install codex, claude-code or opencode. Grok Code: install it from docs.x.ai, then run `grok` once to sign in.");
});

it("lists starters as the canonical guide id while retaining the templates alias", async () => {
  const output = await cli("guide");
  expect(output).toContain("starters —"); expect(output).not.toContain("templates —");
  expect(await cli("guide", "templates")).toBe((await cli("guide", "starters")) + "\nFor prompt templates: loom templates");
});

it("creates a starter noninteractively without committing existing files unless --yes is given", async () => {
  const { projectGit } = await import("../src/core/project-creation.js");
  for (const yes of [false, true]) {
    const dir = tmpDir("init-git-consent");
    fs.writeFileSync(path.join(dir, "existing.txt"), "existing work");
    const result = await polishCli(["init", "--starter", "api", ...(yes ? ["--yes"] : [])], dir);
    expect(result.code, result.output).toBe(0);
    expect(fs.existsSync(path.join(dir, "server.js"))).toBe(true);
    expect(fs.existsSync(path.join(dir, ".git"))).toBe(yes);
    expect(result.output.match(/Next:/g)).toHaveLength(1);
    expect(result.output).not.toContain("ready --fix");
    if (yes) expect(await projectGit(["show", "HEAD:existing.txt"], dir)).toBe("existing work");
    else expect(result.output).toContain('Next: git init && git add . && git commit -m "Start project", then loom ready');
  }
});

it("suggests readiness fixes once after initializing a project missing instructions and ignores", async () => {
  const result = await polishCli(["init", "--no-gitignore"], tmpDir("init-needs-fixes"));
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain("Next: loom ready --fix to draft AGENTS.md and add the Loom ignore rule, then loom ready");
  expect(result.output.match(/Next:/g)).toHaveLength(1);
  expect(result.output).not.toContain("then: loom chat");
});
