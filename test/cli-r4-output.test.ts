import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { LoomDaemon } from "../src/daemon/server.js";
import { DaemonClient } from "../src/daemon/client.js";
import { readDaemonConfig } from "../src/core/registry.js";
import * as common from "../src/cli/common.js";
import { execFileSync } from "../src/core/process.js";
import { outputDiagnostics } from "../src/cli/output.js";
import { r4Program } from "./cli-r4-helpers.js";
import { makeProjectDir, tmpDir } from "./helpers.js";
let daemon: LoomDaemon, client: DaemonClient, id: string, dir: string, memoryId: string, deviceId: string, injection: string;
let sequence = 0;
beforeAll(async () => {
  vi.stubEnv("LOOM_HOME", tmpDir("cli-r4-output")); vi.stubEnv("LOOM_NO_NOTIFY", "1");
  daemon = new LoomDaemon({ host: "127.0.0.1", port: 0 }); await daemon.listen();
  client = new DaemonClient(readDaemonConfig()!); dir = makeProjectDir({ name: "Output fixture" });
  execFileSync("git", ["init", "-q"], { cwd: dir });
  fs.writeFileSync(path.join(dir, "a.txt"), "hello\n");
  execFileSync("git", ["add", "a.txt"], { cwd: dir });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "fixture"], { cwd: dir });
  id = (await client.addProject(dir)).project.id;
  memoryId = (await client.remember(id, "fact", "Use npm test.")).memory.id;
  const rt = await (daemon as any).runtime(id);
  injection = String(rt.log.append({ kind: "status", payload: { state: "memory_injection", turn: 1, memories: [{ id: memoryId, text: "Use npm test." }] } }).id);
  const pairing = await client.newPairingToken();
  const claim = await fetch(client.baseUrl + "/api/pair/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: pairing.token, name: "output fixture" }) });
  deviceId = ((await claim.json()) as any).clientId;
  await client.saveTemplate("Explain", "Explain {{topic}}");
  const pack = await client.api("POST", `/api/projects/${id}/brain/packs`, { name: "fixture" });
  fs.writeFileSync(path.join(dir, "pack.json"), JSON.stringify(pack));
  fs.mkdirSync(path.join(dir, "skill")); fs.writeFileSync(path.join(dir, "skill", "SKILL.md"), "---\nname: fixture\ndescription: Fixture skill\n---\nUse npm test.\n");
  vi.spyOn(common, "resolveCurrentProject").mockImplementation(async () => (await client.project(id)).project);
}, 30_000);
afterAll(async () => { await daemon?.close(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const cases = [
  ["quiet", "22:00-07:00", "--days", "mon-fri"],
  ...["day", "agent", "model", "chat"].map(by => ["costs", "--by", by]),
  ["webhooks", "add", "https://example.com/hook", "--events", "run_completed,needs_you"], ["webhooks", "remove", "WEBHOOK"],
  ["brain:sources", "add", "docs/**/*.md"], ["brain:sources", "refresh", "docs/**/*.md"], ["brain:sources", "rm", "docs/**/*.md"],
  ["brain:inbox", "approve", "PROPOSAL"], ["brain:inbox", "reject", "PROPOSAL"],
  ["prices", "set", "fixture-model", "--in", "1", "--out", "2"], ["prices", "rm", "fixture-model"],
  ["agents:limit", "execbot"], ["agents:limit", "execbot", "--turn-minutes", "5"],
  ["git:verify", "--run"], ["git:verify", "--command", ""],
  ["skill:from-chat", "DRAFT_CHAT", "DRAFT"],
  ["triggers"], ["triggers:add", "fixture", "--every", "2h"], ["triggers:add", "scheduled fixture", "--when", "every weekday at 9"],
  ["skill:lint", "SKILL"], ["wait", "main", "--project", "PROJECT"], ["catchup", "main"],
  ["profiles", "rm", "REMOVE_PROFILE"], ["chat:archive", "ARCHIVE_CHAT"],
  ["brain:tag", "MEMORY", "test"], ["brain:feedback", "MEMORY", "helpful", "--injection", "INJECTION"],
  ["brain:pack", "save", "saved"], ["brain:pack", "install", "PACK_FILE"], ["brain:pack", "rm", "REMOVE_PACK"],
  ["phone", "quiet", "--device", "DEVICE"], ["phone", "notify", "PROJECT", "main", "needs-you", "--device", "DEVICE"],
  ["shared", "templates", "publish", "Explain"], ["shared", "templates", "render", "Explain", "--values", '{"topic":"CLI"}'],
  ["alerts", "add", "queue_depth > 999"], ...["pause", "resume", "test", "remove"].map(action => ["alerts", action, "ALERT"]),
  ["profiles", "list"], ["profiles", "save", "sample", "--kind", "echo"],
  ["prices"], ["chat:budget", "main", "10"], ["budget:month", "10"], ["budget:alerts"], ["budget:saver"], ["costs", "--cache"], ["costs:whatif", "--model", "echo"], ["models:compare", "echo", "demo"], ["fleets:suggest", "fix", "bug"],
  ["review:inbox"], ["review:summary"], ["blame", "a.txt"], ["git:verify"], ["git:split"],
  ["hooks", "list"], ["hooks", "enable"], ["hooks", "disable"], ["mcp:log", "--project", "PROJECT"],
  ["webhooks", "list"], ["triggers:pause"], ["triggers:resume"], ["quiet", "off"],
  ["phone", "now"], ["phone", "brief", "PROJECT"],
  ["brain:ask", "what", "is", "this"], ["brain:stats"], ["brain:inbox"], ["brain:diff"], ["brain:pack", "list"], ["brain:sources", "list"], ["brain:teach", "--tests", "npm test"],
  ["chat:label", "main", "sample"], ["agents:limit", "execbot", "--sleep-minutes", "0"], ["agents:env", "execbot", "list"], ["agents:clone", "execbot"],
  ["shared", "templates", "list"], ["shared", "recipes", "list"],
  ["alerts", "list"], ...["tools", "latency", "approvals", "errors", "compare", "files", "hours"].map(name => ["insights", name]),
  ["events"], ["triggers:preview", "--schedule", "every weekday at 9"],
  ["inbox"], ["mission"], ["notes"], ["chat-files"],
];
function expectedText(args: string[]): RegExp | undefined {
  const key = args.slice(0, 2).join(" ");
  if (args[0] === "costs") return /Total: \$[\d.]+ · estimated/;
  if (args[0] === "agents:limit") return /execbot: (No limits configured\.|.*(?:turn limit|idle sleep))/;
  return ({
    "quiet 22:00-07:00": /^✓ Quiet hours 22:00–07:00, Mon–Fri$/,
    "webhooks add": /^✓ Added webhook .+ → https:\/\/example.com\/hook · run_completed, needs_you$/,
    "webhooks remove": /^✓ Removed webhook /,
    "brain:sources add": /^✓ Added source docs\/\*\*\/\*.md · 0 chunks$/,
    "brain:sources refresh": /^✓ Refreshed source docs\/\*\*\/\*.md · 0 chunks$/,
    "brain:sources rm": /^✓ Removed source docs\/\*\*\/\*.md$/,
    "brain:inbox approve": /^✓ Approved memory proposal /, "brain:inbox reject": /^✓ Rejected memory proposal /,
    "prices set": /^✓ Set price override fixture-model$/, "prices rm": /^✓ Removed price override fixture-model$/,
    "git:verify --run": /^✓ Verification passed:.*\nLast run:.* · passed\nverified$/,
    "git:verify --command": /^No verification command configured\./,
    "skill:from-chat DRAFT_CHAT": /^✓ Drafted skill .*SKILL.md · disabled until reviewed and enabled$/,
    "skill:lint SKILL": /^✓ SKILL.md is valid\.$/,
    "phone quiet": /^Quiet hours: off · approvals allowed$/,
    "alerts add": /^✓ Added alert .+ · queue_depth > 999$/,
    "alerts pause": /^✓ Paused alert .+ · queue_depth > 999$/,
    "alerts resume": /^✓ Resumed alert .+ · queue_depth > 999$/,
    "alerts test": /^Test: value 0, would not fire$/,
    "alerts remove": /^✓ Removed alert /,
    "profiles rm": /^✓ Removed profile /,
  } as Record<string, RegExp | undefined>)[key] ?? (key === "brain:pack rm" ? /^✓ Removed memory pack .+ · 0 installed memories forgotten$/ : undefined);
}
it.each(cases.map(args => [args.join(" "), args] as const))("%s prints text or one compact object", async (_name, args) => {
  for (const json of [false, true]) {
    const replacements: Record<string, string> = { PROJECT: id, MEMORY: memoryId, INJECTION: injection, DEVICE: deviceId, PACK_FILE: path.join(dir, "pack.json"), SKILL: path.join(dir, "skill") };
    const rt = await (daemon as any).runtime(id);
    if (args.includes("PROPOSAL")) replacements.PROPOSAL = rt.brain.knowledge.propose({ kind: "fact", text: `Proposal ${++sequence}`, provenance: { agentId: "execbot", eventId: 1, ts: Date.now() } }).id;
    if (args.includes("DRAFT")) {
      replacements.DRAFT = `draft-${++sequence}`;
      replacements.DRAFT_CHAT = (await client.createChat(id, "Skill draft")).chat.id;
      rt.log.append({ chat: replacements.DRAFT_CHAT, kind: "message", payload: { text: "Use npm test." } });
      rt.log.append({ chat: replacements.DRAFT_CHAT, kind: "run_complete", agentId: "execbot", payload: {} });
    }
    if (args[0] === "git:verify" && args.includes("--run")) await client.api("PUT", `/api/projects/${id}/git/verify`, { command: `node -e "console.log('verified')"` });
    if (args.includes("WEBHOOK")) replacements.WEBHOOK = (await client.api<any>("POST", `/api/projects/${id}/automation/webhooks`, { url: "https://example.com/hook", events: ["run_completed"] })).webhook.id;
    if (args[0] === "prices" && args[1] === "rm") await client.api("PUT", "/api/prices", { overrides: { "fixture-model": { in: 1, out: 2 } } });
    if (args[0] === "brain:sources" && args[1] !== "list") await client.api("POST", `/api/projects/${id}/brain/sources`, { action: "add", pattern: args[2] });
    if (args.includes("REMOVE_PROFILE")) { replacements.REMOVE_PROFILE = `remove-${++sequence}`; await client.api("PUT", `/api/profiles/${replacements.REMOVE_PROFILE}`, { kind: "echo" }); }
    if (args.includes("REMOVE_PACK")) { replacements.REMOVE_PACK = `pack-${++sequence}`; await client.api("POST", `/api/projects/${id}/brain/packs`, { name: replacements.REMOVE_PACK }); }
    if (args.includes("ARCHIVE_CHAT")) replacements.ARCHIVE_CHAT = (await client.createChat(id, "Archive fixture")).chat.id;
    if (args.includes("ALERT")) replacements.ALERT = (await client.api<any>("POST", `/api/projects/${id}/alerts`, { expression: "queue_depth > 999" })).rule.id;
    const fallbackCount = outputDiagnostics.fallbacks;
    const out: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((...values) => { out.push(values.join(" ") + "\n"); });
    const write = vi.spyOn(process.stdout, "write").mockImplementation((value: any) => { out.push(String(value)); return true; });
    try {
      await r4Program(client, id).parseAsync([...args.map(a => replacements[a] ?? a), ...(json ? ["--json"] : [])], { from: "user" });
      const text = out.join("").trim();
      if (json) { expect(JSON.parse(text)).toBeTypeOf("object"); expect(Array.isArray(JSON.parse(text))).toBe(false); expect(text.split("\n")).toHaveLength(1); }
      else { expect(outputDiagnostics.fallbacks).toBe(fallbackCount); expect(text).not.toMatch(/^[{[]/); expect(text.length).toBeGreaterThan(0);
        const expected = expectedText(args);
        if (expected) expect(text).toMatch(expected);
      }
    } finally { log.mockRestore(); write.mockRestore(); }
  }
});
it("schedule preview returns five strictly increasing weekday runs", async () => {
  const out: string[] = []; const log = vi.spyOn(console, "log").mockImplementation(s => { out.push(s); });
  try {
    await r4Program(client, id).parseAsync(["triggers:preview", "--schedule", "every weekday at 9", "--json"], { from: "user" });
    const result = JSON.parse(out.join("")); expect(result.cron).toBe("0 9 * * 1-5"); expect(result.next).toHaveLength(5);
    result.next.forEach((at: number, i: number) => { const date = new Date(at); expect(date.getHours()).toBe(9); expect(date.getDay()).toBeGreaterThan(0); expect(date.getDay()).toBeLessThan(6); if (i) expect(at).toBeGreaterThan(result.next[i - 1]); });
  } finally { log.mockRestore(); }
});
it.each(["insights", "hooks", "alerts", "profiles", "webhooks", "shared", "phone", "brain:pack"])("bare %s prints help successfully", async name => {
  const program = r4Program(client, id), output: string[] = [];
  program.commands.find(c => c.name() === name)!.configureOutput({ writeOut: value => output.push(value) });
  await program.parseAsync([name], { from: "user" });
  expect(output.join("")).toContain("Usage:");
});
it("prints specific budget, review, blame and empty-state text", async () => {
  const { commandText } = await import("../src/cli/output.js");
  expect(commandText("budget:month", { monthly: { capUsd: 10, spentUsd: 0, resetsAt: new Date(2026, 11, 1).getTime() } })).toBe("✓ monthly budget $10.00 · $0.0000 spent · resets Dec 1");
  expect(commandText("review:inbox", { items: [], errors: [] })).toBe("No unreviewed changes.");
  expect(commandText("blame", { path: "a.txt", line: 1, reason: "No recorded Loom turn attributes this line" })).toBe("a.txt:1 · No recorded Loom turn attributes this line");
  expect(commandText("profiles list", { profiles: [] })).toContain("loom profiles save");
  expect(commandText("alerts list", { rules: [] })).toContain("No alert rules");
  expect(commandText("brain:ask", { answer: "Use npm test.", citations: [] })).toBe("Use npm test.");
});
it("keeps webhook template previews available with unquoted words", async () => {
  const file = path.join(dir, "payload.json"); fs.writeFileSync(file, JSON.stringify({ name: "Loom" }));
  const output: string[] = []; const log = vi.spyOn(console, "log").mockImplementation(s => { output.push(s); });
  try {
    await r4Program(client, id).parseAsync(["triggers:preview", "hello", "{{name}}", "--payload", file, "--json"], { from: "user" });
    expect(JSON.parse(output.join("")).prompt).toContain("hello");
  } finally { log.mockRestore(); }
});

it("events includes error messages from either payload field", async () => {
  const rt = await (daemon as any).runtime(id);
  rt.log.append({ kind: "error", agentId: "execbot", payload: { message: "Message failure" } });
  rt.log.append({ kind: "error", agentId: "execbot", payload: { error: "Error failure" } });
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    await r4Program(client, id).parseAsync(["events", "--type", "error"], { from: "user" });
    expect(log.mock.calls.flat().join("\n")).toContain("Message failure");
    expect(log.mock.calls.flat().join("\n")).toContain("Error failure");
  } finally { log.mockRestore(); }
});
it("refreshing an unchanged document reports the indexed chunk count", async () => {
  fs.mkdirSync(path.join(dir, "docs"), { recursive: true });
  fs.writeFileSync(path.join(dir, "docs", "guide.md"), "Use npm test.\n");
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    for (const action of ["add", "refresh"]) await r4Program(client, id).parseAsync(["brain:sources", action, "docs/**/*.md"], { from: "user" });
    expect(log.mock.calls).toEqual([["✓ Added source docs/**/*.md · 1 chunk"], ["✓ Refreshed source docs/**/*.md · 1 chunk"]]);
  } finally { log.mockRestore(); }
});
