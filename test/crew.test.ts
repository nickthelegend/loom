/**
 * Agent Teams, Phase 1 — a crew works a goal: the Lead plans, you approve,
 * builders build in the goal's worktree, the reviewer and tester gate each
 * card, and the branch is yours to apply.
 *
 * Teammates are a scripted adapter answering per teammate (the model is the
 * only thing faked); the worktree, commits, board cards, threads and the
 * channel are all real.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { registerAgentKind } from "../src/adapters/index.js";
import { AdapterBase } from "../src/adapters/base.js";
import { parseCrewReply, protocolFor } from "../src/core/crew-protocol.js";
import { teammatesFromTemplate, type CrewHost } from "../src/core/crew.js";
import { parsePolicy } from "../src/core/team-policy.js";
import { writeProjectConfig } from "../src/core/registry.js";
import { ProjectRuntime } from "../src/daemon/runtime.js";
import { retrieve } from "../src/core/brain-index.js";
import type { SendInput } from "../src/types.js";
import { tmpDir, waitUntil } from "./helpers.js";

const git = (dir: string, ...args: string[]): string => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
const loom = (actions: unknown[]) => "Sure.\n```loom\n" + JSON.stringify({ actions }) + "\n```";

/** What each teammate says, by teammate id: a function of its turn. */
type Script = (input: SendInput, dir: string, n: number) => string | { text: string; ask?: string } | { silent: true };
let scripts: Record<string, Script> = {};
let seatCharges: Record<string, number> = {};
/** How long an interrupt takes to land: a slow machine's Stop. */
let interruptDelayMs = 0;
const turns: Array<{ teammate: string; text: string; briefing: string; instance: string }> = [];

class CrewBot extends AdapterBase {
  private n = 0;
  private stopped = false;
  async available() { return true; }
  async start() {}
  async stop() {}
  async interrupt() { if (interruptDelayMs) await new Promise((r) => setTimeout(r, interruptDelayMs)); this.stopped = true; }
  async diff() { return ""; }
  async send(input: SendInput): Promise<void> {
    this._busy = true;
    const teammate = this.id.split(".")[0]!.split("-").slice(2).join("-"); // crew-<crew>-<teammate>.<agent>
    turns.push({ teammate, text: input.text, briefing: input.briefing ?? "", instance: this.id });
    const defaultReply = () => loom(teammate === "reviewer" ? [{ type: "review", verdict: "approve", notes: "checked" }]
      : teammate === "tester" ? [{ type: "test", result: "pass", log: "checked" }] : [{ type: "done", summary: "ok" }]);
    const out = (scripts[teammate] ?? defaultReply)(input, this.projectDir, this.n++);
    if (typeof out === "object" && "silent" in out) {
      // a model that never answers: nothing until interrupted
      this.stopped = false;
      while (!this.stopped) await new Promise((r) => setTimeout(r, 10));
      this.emit({ kind: "run_complete", payload: {} });
      this._busy = false;
      return;
    }
    const reply = typeof out === "string" ? { text: out } : out;
    if (seatCharges[teammate]) this.emit({ kind: "status", payload: { state: "turn_cost", costUsd: seatCharges[teammate] } });
    if (reply.ask) this.emit({ kind: "needs_input", payload: { question: reply.ask } });
    else if (reply.text.startsWith("fail:")) this.emit({ kind: "error", payload: { message: reply.text.slice(5) } });
    else this.emit({ kind: "message", payload: { text: reply.text } });
    this.emit({ kind: "run_complete", payload: {} });
    this._busy = false;
  }
}
registerAgentKind("crewbot", (cfg, dir) => new CrewBot(cfg.id, "crewbot", dir));

let rt: ProjectRuntime | undefined;
afterEach(async () => { await rt?.close(); rt = undefined; scripts = {}; seatCharges = {}; turns.length = 0; interruptDelayMs = 0; });

async function project(crew = true) {
  const dir = tmpDir("crew");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@t");
  git(dir, "config", "user.name", "t");
  fs.writeFileSync(path.join(dir, "README.md"), "# app\n");
  fs.writeFileSync(path.join(dir, ".gitignore"), ".loom/\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "seed");
  writeProjectConfig(dir, {
    name: "crewapp",
    agents: [{ id: "big", kind: "crewbot" }, { id: "small", kind: "crewbot" }],
    brain: { extractor: "off" },
  });
  rt = await ProjectRuntime.open({ id: `crew-${path.basename(dir)}`, name: "crewapp", dir });
  const view = crew
    ? rt.crews.create({
        name: "Ship",
        teammates: [
          { id: "lead", agent: "big", role: "lead" },
          { id: "builder", agent: "small", role: "builder" },
          { id: "reviewer", agent: "big", role: "reviewer" },
          { id: "tester", agent: "small", role: "tester" },
        ],
      })
    : null;
  return { dir, rt, crew: view };
}

const write = (dir: string, file: string, body: string) => fs.writeFileSync(path.join(dir, file), body);

beforeAll(() => {
  process.env.LOOM_HOME = tmpDir("home-crew");
  process.env.LOOM_NO_NOTIFY = "1";
});

describe("crew protocol", () => {
  it("lets each role take only its own actions", () => {
    const reply = loom([{ type: "plan", cards: [{ title: "a" }] }, { type: "review", verdict: "lgtm", notes: "fine" }]);
    expect(parseCrewReply(reply, "lead")).toMatchObject({ found: true, allowed: [{ type: "plan" }], refused: [{ type: "review" }] });
    expect(parseCrewReply(reply, "reviewer").allowed).toEqual([{ type: "review", verdict: "approve", notes: "fine" }]);
    expect(parseCrewReply("no block here", "builder").found).toBe(false);
    expect(protocolFor("tester")).toContain('"type":"test"');
    expect(protocolFor("tester")).not.toContain('"type":"plan"');
  });

  it("fills a template from the roster, with a reviewer off the builders' vendor", () => {
    const tms = teammatesFromTemplate("ship", [{ id: "cx", kind: "codex" }, { id: "oc", kind: "opencode" }, { id: "cc", kind: "claude-code" }]);
    expect(tms.map((t) => [t.id, t.agent])).toEqual([
      ["lead", "cc"], ["builder-1", "cx"], ["builder-2", "oc"], ["reviewer", "cc"], ["tester", "oc"],
    ]);
  });
});

describe("a crew works a goal", () => {
  it("lists a crew's channel without recursively decorating the chat list", async () => {
    const { rt, crew } = await project();
    const list = vi.spyOn(rt.crews, "list");
    const chats = rt.chats();
    expect(chats.filter(c => c.id === crew!.state.channel)).toHaveLength(1);
    expect(list).toHaveBeenCalledTimes(1);
    list.mockRestore();
  });
  it("plans, waits for approval, builds, reviews (with one round of changes), tests and finishes", async () => {
    const { dir, rt, crew } = await project();
    scripts = {
      lead: (input) =>
        input.text.startsWith("New goal")
          ? loom([{ type: "plan", cards: [
              { title: "Add greeting", detail: "hello.txt says hello", touches: ["hello.txt"] },
              { title: "Add farewell", detail: "bye.txt", blockedBy: ["Add greeting"] },
            ] }])
          : loom([{ type: "done", summary: "Greeting and farewell, reviewed and tested." }]),
      builder: (input, wd) => {
        if (/Your card: Add greeting/.test(input.text)) write(wd, "hello.txt", "helo\n");
        if (/Back to you on "Add greeting"/.test(input.text)) write(wd, "hello.txt", "hello\n");
        if (/Your card: Add farewell/.test(input.text)) write(wd, "bye.txt", "bye\n");
        return loom([{ type: "done", summary: "made the file" }, { type: "post", to: "@tester", text: "it's a plain text file" }]);
      },
      reviewer: (input) =>
        /helo/.test(input.text) && !/\+hello/.test(input.text)
          ? loom([{ type: "review", verdict: "changes", notes: "hello.txt:1 typo — helo" }])
          : loom([{ type: "review", verdict: "approve", notes: "good" }]),
      tester: () => loom([{ type: "test", result: "pass", log: "2 passed" }]),
    };
    const goal = await rt.crews.goal(crew!.id, "Greet and say goodbye");
    expect(goal.branch).toBe(`loom/crew/ship/${goal.id}`);
    await waitUntil(() => rt.crews.get(crew!.id).state.goal?.status === "awaiting_approval", { timeoutMs: 20_000 });
    const planned = rt.crews.get(crew!.id).state.goal!;
    expect(planned.cards.map((c) => c.title)).toEqual(["Add greeting", "Add farewell"]);
    expect(planned.cards[1]!.blockedBy).toEqual([planned.cards[0]!.id]);
    // the plan is on the board, as crew cards
    expect(rt.boardTasks().filter((t) => t.crew === "ship").map((t) => [t.title, t.stage])).toEqual([["Add greeting", "planned"], ["Add farewell", "planned"]]);
    // nobody builds before you OK it
    expect(turns.map((t) => t.teammate)).toEqual(["lead"]);
    // the Lead's briefing carries its role, the crew, and the protocol
    expect(turns[0]!.briefing).toMatch(/You are lead, the lead on Ship/);
    expect(turns[0]!.briefing).toContain('"type":"plan"');

    rt.crews.approve(crew!.id);
    await waitUntil(() => rt.crews.get(crew!.id).state.goal?.status === "completed", { timeoutMs: 60_000 });
    const g = rt.crews.get(crew!.id).state.goal!;
    expect(g.summary).toBe("Greeting and farewell, reviewed and tested.");
    expect(g.cards.map((c) => [c.title, c.stage, c.rounds])).toEqual([["Add greeting", "done", 1], ["Add farewell", "done", 0]]);
    expect(turns.map((t) => t.teammate)).toEqual([
      "lead", "builder", "reviewer", "builder", "reviewer", "tester", "builder", "reviewer", "tester", "lead",
    ]);
    // the review went back to the same builder with the reviewer's notes
    expect(turns[3]!.text).toMatch(/hello\.txt:1 typo/);
    // a post to a teammate reaches them on their next turn
    expect(turns[5]!.briefing).toMatch(/builder \(builder\) says: it's a plain text file/);
    // the work is on the goal's branch, not yours, with crew trailers
    expect(fs.existsSync(path.join(dir, "hello.txt"))).toBe(false);
    expect(git(dir, "show", `${g.branch}:hello.txt`)).toBe("hello\n");
    expect(git(dir, "log", "--format=%B", "-n", "1", g.branch)).toMatch(/Loom-Crew: ship\nLoom-Goal: .+\nLoom-Card: .+\nLoom-Teammate: builder/);
    expect(rt.boardTasks().filter((t) => t.crew === "ship").every((t) => t.stage === "done")).toBe(true);
    // the channel tells the story
    const phases = rt.log.list({ kinds: ["crew"] }).map((e) => e.payload.phase);
    expect(phases).toEqual(expect.arrayContaining(["goal_started", "planned", "plan_approved", "claimed", "reviewed", "tested", "card_done", "completed"]));

    // apply merges the goal into the branch you're on
    const applied = await rt.crews.apply(crew!.id);
    expect(applied.into).toBe("main");
    expect(fs.readFileSync(path.join(dir, "bye.txt"), "utf8")).toBe("bye\n");
    expect(fs.existsSync(g.dir)).toBe(false);
  });

  it("a teammate's question waits in the channel and your answer carries the goal on", async () => {
    const { rt, crew } = await project();
    rt.crews.update(crew!.id, { planApproval: false });
    scripts = {
      lead: (input) => (input.text.startsWith("New goal") ? loom([{ type: "plan", cards: [{ title: "Make the file" }] }]) : loom([{ type: "done", summary: "done" }])),
      builder: (input, wd) => {
        if (!/The answer: (\S+)/.test(input.briefing ?? "")) return { text: "", ask: "Which file name?" };
        write(wd, /The answer: (\S+)/.exec(input.briefing!)![1]!, "x\n");
        return loom([{ type: "done", summary: "made it" }]);
      },
    };
    await rt.crews.goal(crew!.id, "Make a file");
    await waitUntil(() => rt.crews.get(crew!.id).state.goal?.status === "waiting_human", { timeoutMs: 20_000 });
    expect(rt.crews.get(crew!.id).state.goal!.question).toMatchObject({ teammate: "builder", text: "Which file name?" });
    expect(await rt.crews.say(crew!.id, "out.txt")).toMatchObject({ routed: "answer" });
    await waitUntil(() => rt.crews.get(crew!.id).state.goal?.status === "completed", { timeoutMs: 20_000 });
    const g = rt.crews.get(crew!.id).state.goal!;
    expect(git(rt.info.dir, "show", `${g.branch}:out.txt`)).toBe("x\n");
  });

  it("feedback on the plan sends the Lead back to planning; a failing test returns the card, then gives up", async () => {
    const { rt, crew } = await project();
    let planned = 0;
    scripts = {
      lead: (input) => {
        if (!input.text.startsWith("New goal")) return loom([{ type: "done", summary: "x" }]);
        planned++;
        return loom([{ type: "plan", cards: [{ title: planned === 1 ? "Too big" : "Small step" }] }]);
      },
      builder: (_i, wd, n) => { write(wd, `f${n}.txt`, "x\n"); return loom([{ type: "done", summary: "did" }]); },
      reviewer: () => loom([{ type: "review", verdict: "approve", notes: "" }]),
      tester: () => loom([{ type: "test", result: "fail", log: "1 failed: expected 2" }]),
    };
    await rt.crews.goal(crew!.id, "Do a thing");
    await waitUntil(() => rt.crews.get(crew!.id).state.goal?.status === "awaiting_approval", { timeoutMs: 20_000 });
    expect(await rt.crews.say(crew!.id, "smaller please")).toMatchObject({ routed: "replan", to: "lead" });
    await waitUntil(() => rt.crews.get(crew!.id).state.goal?.cards[0]?.title === "Small step" && rt.crews.get(crew!.id).state.goal?.status === "awaiting_approval", { timeoutMs: 20_000 });
    expect(turns.filter((t) => t.teammate === "lead").at(-1)!.briefing).toMatch(/Feedback on your plan: smaller please/);
    rt.crews.approve(crew!.id);
    await waitUntil(() => rt.crews.get(crew!.id).state.goal?.status === "failed", { timeoutMs: 60_000 });
    const card = rt.crews.get(crew!.id).state.goal!.cards[0]!;
    expect(card).toMatchObject({ stage: "failed", rounds: 2 });
    expect(card.error).toMatch(/tests still fail/);
    // the builder heard the failure each time
    expect(turns.filter((t) => t.teammate === "builder" && /The tests fail/.test(t.text))).toHaveLength(2);
  });

  // Timing-heavy (two runtimes, a resume): reliable alone, slow under the full parallel suite.
  it("stop interrupts the goal; a new runtime finds a mid-turn goal interrupted and resume carries on", { retry: 2, timeout: 90_000 }, async () => {
    const { dir, rt: first, crew } = await project();
    first.crews.update(crew!.id, { planApproval: false });
    scripts = { lead: () => loom([{ type: "plan", cards: [{ title: "One" }] }]) };
    await first.crews.goal(crew!.id, "Something");
    await waitUntil(() => first.crews.get(crew!.id).state.goal?.status !== "planning", { timeoutMs: 25_000 });
    await first.crews.stop(crew!.id).catch(() => {});
    expect(["stopped", "completed"]).toContain(first.crews.get(crew!.id).state.goal!.status);
    // a goal left "running" on disk reads as interrupted when Loom comes back
    const file = path.join(dir, ".loom", "crews", "ship.json");
    const st = JSON.parse(fs.readFileSync(file, "utf8"));
    st.goal.status = "running";
    st.goal.finishedAt = undefined;
    await first.close();
    fs.writeFileSync(file, JSON.stringify(st));
    rt = await ProjectRuntime.open({ id: `crew-${path.basename(dir)}`, name: "crewapp", dir });
    expect(rt.crews.get("ship").state.goal!.status).toBe("interrupted");
    scripts = { builder: (_i, wd) => { write(wd, "one.txt", "1\n"); return loom([{ type: "done", summary: "one" }]); } };
    await rt.crews.resume("ship");
    await waitUntil(() => rt!.crews.get("ship").state.goal?.status === "completed", { timeoutMs: 25_000 });
  });

  it("a teammate that goes silent is interrupted and retried once; silent twice fails the card — never a free approval", async () => {
    const { rt, crew } = await project();
    rt.crews.update(crew!.id, { planApproval: false, stallMinutes: 0.005 }); // 300ms
    scripts = {
      lead: (input) => (input.text.startsWith("New goal") ? loom([{ type: "plan", cards: [{ title: "Card" }] }]) : loom([{ type: "done", summary: "x" }])),
      builder: (_i, wd, n) => (n === 0 ? { silent: true } : (write(wd, "a.txt", "a\n"), loom([{ type: "done", summary: "made a.txt" }]))),
      reviewer: () => ({ silent: true }),
    };
    await rt.crews.goal(crew!.id, "Something small");
    await waitUntil(() => rt.crews.get(crew!.id).state.goal?.status === "failed", { timeoutMs: 60_000 });
    const g = rt.crews.get(crew!.id).state.goal!;
    // the builder's silent first try was retried, and the retry built it
    expect(turns.filter((t) => t.teammate === "builder")).toHaveLength(2);
    expect(turns.filter((t) => t.teammate === "builder")[1]!.briefing).toMatch(/produced nothing and was stopped/);
    expect(g.cards[0]!.commits).toHaveLength(1);
    // the reviewer was silent twice: the card fails, it is not approved
    expect(turns.filter((t) => t.teammate === "reviewer")).toHaveLength(2);
    expect(g.cards[0]).toMatchObject({ stage: "failed" });
    expect(g.cards[0]!.error).toMatch(/review didn't happen: reviewer went silent twice/);
    expect(turns.some((t) => t.teammate === "tester")).toBe(false);
    const stalls = rt.log.list({ kinds: ["crew"] }).filter((e) => e.payload.phase === "stalled").map((e) => [e.payload.teammate, e.payload.retrying]);
    expect(stalls).toEqual([["builder", true], ["reviewer", true], ["reviewer", false]]);
  });

  it("a turn that errors is tried once more before the card fails", async () => {
    const { rt, crew } = await project();
    rt.crews.update(crew!.id, { planApproval: false });
    let testerTurns = 0;
    scripts = {
      lead: (input) => (input.text.startsWith("New goal") ? loom([{ type: "plan", cards: [{ title: "Card" }] }]) : loom([{ type: "done", summary: "x" }])),
      builder: (_i, wd) => (write(wd, "b.txt", "b\n"), loom([{ type: "done", summary: "b" }])),
      reviewer: () => loom([{ type: "review", verdict: "approve", notes: "" }]),
      tester: () => (++testerTurns === 1 ? "fail:Invalid stream event" : loom([{ type: "test", result: "pass", log: "ok" }])),
    };
    await rt.crews.goal(crew!.id, "b");
    await waitUntil(() => ["completed", "failed"].includes(rt.crews.get(crew!.id).state.goal?.status ?? ""), { timeoutMs: 20_000 });
    expect(rt.crews.get(crew!.id).state.goal!.status).toBe("completed");
    expect(testerTurns).toBe(2);
    expect(rt.log.list({ kinds: ["crew"] }).some((e) => e.payload.phase === "retrying" && e.payload.teammate === "tester")).toBe(true);
  });

  it("swapping a failed teammate's agent and resuming seats a fresh instance, not the old one's session", async () => {
    const { rt, crew } = await project();
    rt.crews.update(crew!.id, { planApproval: false });
    scripts = {
      lead: (input) => (input.text.startsWith("New goal") ? loom([{ type: "plan", cards: [{ title: "Card" }] }]) : loom([{ type: "done", summary: "x" }])),
      builder: (_i, wd) => (write(wd, "c.txt", "c\n"), loom([{ type: "done", summary: "c" }])),
      reviewer: () => loom([{ type: "review", verdict: "approve", notes: "" }]),
      tester: (input) => (/crew-ship-tester\.small/.test(String(turns.at(-1)?.instance)) ? "fail:provider down" : loom([{ type: "test", result: "pass", log: "ok" }])),
    };
    await rt.crews.goal(crew!.id, "c");
    await waitUntil(() => rt.crews.get(crew!.id).state.goal?.status === "failed", { timeoutMs: 20_000 });
    expect(rt.crews.get(crew!.id).state.goal!.cards[0]!.error).toMatch(/tests didn't run: provider down/);
    // put the other agent in the tester's seat, and carry on
    const tms = rt.crews.get(crew!.id).teammates.map((t) => (t.id === "tester" ? { ...t, agent: "big" } : t));
    rt.crews.update(crew!.id, { teammates: tms });
    await rt.crews.resume(crew!.id);
    await waitUntil(() => rt.crews.get(crew!.id).state.goal?.status === "completed", { timeoutMs: 20_000 });
    const testers = [...new Set(turns.filter((t) => t.teammate === "tester").map((t) => t.instance))];
    expect(testers).toEqual(["crew-ship-tester.small", "crew-ship-tester.big"]);
  });

  it("a teammate's remember keeps a crew-scoped memory — said in the channel, private to the crew until promoted", async () => {
    const { rt } = await project(false);
    const made = rt.crews.create({ name: "Mem", teammates: [{ id: "lead", agent: "big", role: "lead" }, { id: "builder", agent: "small", role: "builder" }], planApproval: false });
    scripts = {
      lead: (input) => (input.text.startsWith("New goal") ? loom([{ type: "plan", cards: [{ title: "Pick the queue" }] }]) : loom([{ type: "done", summary: "x" }])),
      builder: () => loom([{ type: "remember", kind: "decision", text: "The queue uses Postgres LISTEN, not Redis." }, { type: "remember", kind: "nonsense", text: "Ports below 1024 need root." }, { type: "done", summary: "did" }]),
    };
    await rt.crews.goal(made.id, "decide the queue");
    await waitUntil(() => ["completed", "failed"].includes(rt.crews.get(made.id).state.goal?.status ?? ""), { timeoutMs: 20_000 });
    expect(rt.crews.get(made.id).state.goal!.status).toBe("completed");
    const mine = rt.brain.list({ crew: made.id });
    expect(mine.map((m) => [m.kind, m.text]).sort()).toEqual([["decision", "The queue uses Postgres LISTEN, not Redis."], ["fact", "Ports below 1024 need root."]]);
    expect(mine.every((m) => m.scope.crew === made.id && m.provenance.agentId === "small")).toBe(true);
    // crew memories stay out of everyone else's retrieval until a human promotes them
    const found = (crew?: string) => retrieve(rt.brain, { query: "queue Postgres LISTEN Redis", ...(crew ? { crew } : {}) }).some((h) => h.memory.text.includes("Postgres LISTEN"));
    expect(found()).toBe(false);
    expect(found(made.id)).toBe(true);
    const channel = rt.crews.get(made.id).state.channel;
    expect(rt.log.list({ chat: channel }).some((e) => String(e.payload.text ?? "").includes("builder remembers (decision)"))).toBe(true);
    expect(parseCrewReply(loom([{ type: "remember", text: "x" }]), "tester").allowed).toEqual([{ type: "remember", kind: "fact", text: "x" }]);
  });

  it("with a test command, Loom runs the tests itself and the exit code decides — no tester agent needed", async () => {
    const { rt } = await project(false);
    const made = rt.crews.create({ name: "Cmd", teammates: [{ id: "lead", agent: "big", role: "lead" }, { id: "builder", agent: "small", role: "builder" }], planApproval: false, testCommand: `node -e "require('fs').accessSync('done.txt'); console.log('all-green')"` });
    scripts = {
      lead: (input) => (input.text.startsWith("New goal") ? loom([{ type: "plan", cards: [{ title: "Make done.txt" }] }]) : loom([{ type: "done", summary: "x" }])),
      // first try forgets the file; the failure output sends it back
      builder: (input, wd) => {
        if (/The tests fail \(loom:/.test(input.text)) write(wd, "done.txt", "ok\n");
        else write(wd, "other.txt", "x\n");
        return loom([{ type: "done", summary: "did" }]);
      },
    };
    await rt.crews.goal(made.id, "make it");
    await waitUntil(() => ["completed", "failed"].includes(rt.crews.get(made.id).state.goal?.status ?? ""), { timeoutMs: 20_000 });
    const g = rt.crews.get(made.id).state.goal!;
    expect(g.status).toBe("completed");
    expect(g.cards[0]).toMatchObject({ stage: "done", rounds: 1 });
    const tested = rt.log.list({ kinds: ["crew"] }).filter((e) => e.payload.phase === "tested").map((e) => [e.payload.teammate, e.payload.result]);
    expect(tested).toEqual([["loom", "fail"], ["loom", "pass"]]);
    expect(rt.log.list({ kinds: ["crew"] }).find((e) => e.payload.phase === "tested" && e.payload.result === "pass")!.payload.log).toContain("all-green");
  });

  it("a goal said while Stop is still settling waits for it, and only the stopped goal is announced as stopped", async () => {
    const { rt, crew } = await project();
    scripts = { lead: (input) => (input.text.includes("pick a palette") ? { text: "", ask: "which colour?" } : { silent: true }) };
    const first = await rt.crews.goal(crew!.id, "think it over");
    await waitUntil(() => turns.some((t) => t.teammate === "lead"));
    interruptDelayMs = 400;
    const stopping = rt.crews.stop(crew!.id);
    expect(first.status).toBe("stopped"); // already reads as stopped, before the turn has settled
    expect(await rt.crews.say(crew!.id, "pick a palette")).toMatchObject({ routed: "goal" });
    await stopping;
    await waitUntil(() => rt.crews.get(crew!.id).state.goal?.status === "waiting_human", { timeoutMs: 20_000 });
    const second = rt.crews.get(crew!.id).state.goal!;
    expect(second.id).not.toBe(first.id);
    const stopped = rt.log.list({ kinds: ["crew"] }).filter((e) => e.payload.phase === "stopped").map((e) => e.payload.goalId);
    expect(stopped).toEqual([first.id]);
  });

  it("refuses a crew that can't work, and a goal while one is running", async () => {
    const { rt } = await project(false);
    expect(() => rt.crews.create({ name: "x", teammates: [{ id: "r", agent: "big", role: "reviewer" }] })).toThrow(/does the work/);
    expect(() => rt.crews.create({ name: "x", teammates: [{ id: "a", agent: "ghost", role: "builder" }] })).toThrow(/roster/);
    const made = rt.crews.create({ name: "Fixers", template: "fix" });
    expect(made.teammates.map((t) => t.role)).toEqual(["lead", "builder", "tester"]);
    scripts = { lead: () => ({ text: "", ask: "hmm?" }) };
    await rt.crews.goal(made.id, "one");
    await expect(rt.crews.goal(made.id, "two")).rejects.toThrow(/already on a goal/);
  });

  it("pauses at a turn boundary and preserves plan approval when resumed", async () => {
    const { rt, crew } = await project();
    scripts.lead = () => { rt.crews.pause(crew!.id); return loom([{ type: "plan", cards: [{ title: "Card" }] }]); };
    const goal = await rt.crews.goal(crew!.id, "pause planning");
    await waitUntil(() => !rt.crews.get(crew!.id).busy);
    expect(goal.status).toBe("paused"); expect(turns).toHaveLength(1);
    await rt.crews.resume(crew!.id); expect(goal.status).toBe("awaiting_approval");
    expect(turns).toHaveLength(1);
  });
  it("starts no new turn when the crew daily budget is exhausted", async () => {
    const { rt, crew } = await project();
    const host = (rt.crews as unknown as { host: CrewHost }).host;
    host.policy = () => parsePolicy({ crews: { reviewerMustDifferFromBuilders: false, budgets: { perCrewDailyUsd: 20 } } });
    host.spentToday = () => 20;
    const goal = await rt.crews.goal(crew!.id, "budget hold");
    await waitUntil(() => !rt.crews.get(crew!.id).busy);
    expect(goal.status).toBe("paused"); expect(goal.pauseReason).toMatch(/daily budget/); expect(turns).toEqual([]);
  });
  it("accounts real turn costs per seat and pauses before the next turn exceeds the goal budget", async () => {
    const { rt: runtime, crew } = await project();
    runtime.crews.update(crew!.id, { planApproval: false, budgetUsd: 2 }); seatCharges.lead = 2;
    scripts.lead = () => loom([{ type: "plan", cards: [{ title: "Card" }] }]);
    const goal = await runtime.crews.goal(crew!.id, "budget accounting");
    await waitUntil(() => !runtime.crews.get(crew!.id).busy);
    expect(goal.status).toBe("paused"); expect(goal.costUsd).toBe(2); expect(goal.spendBySeat).toEqual({ lead: 2 });
    expect(runtime.crews.get(crew!.id).spentToday).toBe(2); expect(turns.map(t => t.teammate)).toEqual(["lead"]);
    await runtime.close();
    const reopened = await ProjectRuntime.open({ id: runtime.info.id, name: runtime.info.name, dir: runtime.info.dir });
    expect(reopened.crews.get(crew!.id).spentToday).toBe(2); rt = reopened;
  });
  it("recreates a warm teammate under tightened role permissions before its next card", async () => {
    const { rt: runtime, crew } = await project();
    const host = (runtime.crews as unknown as { host: CrewHost }).host;
    const made = vi.spyOn(host, "makeAgent");
    runtime.config.agents.find(agent => agent.id === "small")!.options = { permissions: "bypass" };
    runtime.teamPolicy = parsePolicy({ crews: { reviewerMustDifferFromBuilders: false, planApproval: "optional", roles: { builder: { permissions: "auto" } } } });
    runtime.crews.update(crew!.id, { planApproval: false });
    scripts.lead = input => input.text.startsWith("New goal") ? loom([{ type: "plan", cards: [{ title: "One" }, { title: "Two" }] }]) : loom([{ type: "done", summary: "done" }]);
    scripts.builder = () => {
      runtime.teamPolicy = parsePolicy({ crews: { reviewerMustDifferFromBuilders: false, planApproval: "optional", roles: { builder: { permissions: "ask" } } } });
      return loom([{ type: "done", summary: "done" }]);
    };
    const goal = await runtime.crews.goal(crew!.id, "tightened permissions");
    await waitUntil(() => goal.status === "completed" && !runtime.crews.get(crew!.id).busy);
    expect(made.mock.calls.filter(([cfg]) => cfg.role === "builder").map(([cfg]) => cfg.options?.permissions)).toEqual(["auto", "ask"]);
  });

  it("refuses an unsupported team role cap before any teammate starts", async () => {
    const { rt: runtime } = await project(false);
    runtime.config.agents.push({ id: "oc", kind: "opencode", options: { permissions: "bypass" } });
    runtime.teamPolicy = parsePolicy({ crews: { reviewerMustDifferFromBuilders: false } });
    expect(() => runtime.crews.create({ name: "Blocked", teammates: [
      { id: "builder", agent: "small", role: "builder" }, { id: "reviewer", agent: "oc", role: "reviewer" },
    ] })).toThrow(/requires ask.*cannot enforce/);
    expect(turns).toEqual([]);
  });

});

describe("crew stop and start races", () => {
  it("resumes only after the interrupted turn and Stop have settled", async () => {
    const { rt, crew } = await project();
    let n = 0;
    scripts = { lead: () => n++ === 0 ? { silent: true } : { text: "", ask: "which colour?" } };
    const goal = await rt.crews.goal(crew!.id, "think it over");
    await waitUntil(() => turns.some(t => t.teammate === "lead"));
    const before = git(goal.dir, "rev-parse", "HEAD");
    interruptDelayMs = 400;
    const stopping = rt.crews.stop(crew!.id);
    const resuming = rt.crews.resume(crew!.id);
    expect(goal.status).toBe("stopped");
    await stopping;
    await resuming;
    await waitUntil(() => goal.status === "waiting_human");
    expect(git(goal.dir, "rev-parse", "HEAD")).toBe(before);
    expect(rt.log.list({ kinds: ["crew"] }).filter(e => e.payload.phase === "stopped")).toHaveLength(1);
  });

  it("reserves a goal before asynchronous setup starts", async () => {
    const { rt, crew, dir } = await project();
    scripts = { lead: () => ({ text: "", ask: "which colour?" }) };
    const results = await Promise.allSettled([rt.crews.say(crew!.id, "a"), rt.crews.say(crew!.id, "b")]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find(r => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason.message).toMatch(/already starting a goal/);
    expect(rt.log.list({ kinds: ["crew"] }).filter(e => e.payload.phase === "goal_started")).toHaveLength(1);
    expect(git(dir, "worktree", "list", "--porcelain").split("\n").filter(s => s.startsWith("worktree "))).toHaveLength(2);
  });
});

class StructuredCrewBot extends AdapterBase {
  private release?: () => void;
  private request = 0;
  static answered: string[] = [];
  async available() { return true; }
  async start() {}
  async stop() { this.release?.(); }
  async interrupt() { this.release?.(); }
  async diff() { return ""; }
  async respondToUserInput(_chat: string, requestId: string) {
    StructuredCrewBot.answered.push(requestId);
    this.emit({ kind: "status", payload: { state: "question_answered", requestId } });
    this.release?.();
  }
  async send(): Promise<void> {
    this._busy = true;
    const wait = new Promise<void>(resolve => { this.release = resolve; });
    this.emit({ kind: "needs_input", payload: { requestId: `q${++this.request}`, question: "which colour?", questions: [{ id: "colour" }] } });
    await wait;
    this.emit({ kind: "message", payload: { text: loom([{ type: "done", summary: "answered" }]) } });
    this.emit({ kind: "run_complete", payload: {} });
    this._busy = false;
  }
}
registerAgentKind("structured-crewbot", (cfg, dir) => new StructuredCrewBot(cfg.id, "structured-crewbot", dir));

it("clears a structured question when Stop ends its turn, and answers the next request", async () => {
  const { dir } = await project(false);
  await rt!.close();
  writeProjectConfig(dir, { name: "questions", agents: [{ id: "asker", kind: "structured-crewbot" }], brain: { extractor: "off" } });
  rt = await ProjectRuntime.open({ id: "questions", name: "questions", dir });
  StructuredCrewBot.answered = [];
  const crew = rt.crews.create({ name: "Questions", teammates: [{ id: "lead", agent: "asker", role: "lead" }] });
  const goal = await rt.crews.goal(crew.id, "pick a colour");
  await waitUntil(() => goal.status === "waiting_human");
  await rt.crews.stop(crew.id);
  const internals = rt.crews as unknown as { waiting: Map<string, unknown> };
  expect(internals.waiting.size).toBe(0);
  await rt.crews.resume(crew.id);
  await waitUntil(() => goal.status === "waiting_human");
  await rt.crews.say(crew.id, "blue");
  expect(StructuredCrewBot.answered).toHaveLength(1);
  await waitUntil(() => goal.status !== "waiting_human");
  expect(internals.waiting.size).toBe(0);
});

it("waits for a settling Stop before deciding whether a card can be accepted", async () => {
  const { rt, crew } = await project();
  scripts = { lead: () => ({ silent: true }) };
  await rt.crews.goal(crew!.id, "wait for the planner");
  await waitUntil(() => turns.some(t => t.teammate === "lead"));
  interruptDelayMs = 400;
  const stopping = rt.crews.stop(crew!.id);
  let settled = false;
  const accepting = rt.crews.accept(crew!.id, "missing").then(() => { settled = true; }, error => { settled = true; return error; });
  // A microtask is enough for a premature validation rejection to arrive.
  await Promise.resolve();
  await Promise.resolve();
  expect(settled).toBe(false);
  await stopping;
  expect((await accepting as Error).message).toMatch(/no goal to change/);
});
