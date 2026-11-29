import fs from "node:fs";
import path from "node:path";
import type { ProjectRuntime } from "../../daemon/runtime.js";

export const scenarioNames = ["fleet", "review", "memory"] as const;
export const demoMemory = "Use copper lantern as the demo release codename.";
export function assertDemo(rt: ProjectRuntime) {
  if (!fs.existsSync(path.join(rt.info.dir, ".loom", "demo.json")) || rt.config.agents.length < 3 || rt.config.agents.some(a => a.kind !== "demo")) throw new Error("scenarios require a Loom demo project with at least three Demo agents");
}
export async function runScenario(rt: ProjectRuntime, scenario: string) {
  if (!scenarioNames.includes(scenario as typeof scenarioNames[number])) throw new Error("scenario must be fleet, review or memory");
  assertDemo(rt);
  if (rt.anyBusy() || rt.orchestra?.active()) {
    const run = rt.orchestra?.active();
    const prompt = run?.goal ?? rt.log?.list({ kinds: ["message"] }).filter(e => !e.agentId).at(-1)?.payload.text ?? "a demo turn";
    throw new Error(`the demo is still running "${prompt}" — ${run ? `loom orchestra ${run.id} --watch` : "loom log"}, then try again`);
  }
  const agents = rt.config.agents.map(a => a.id);
  if (scenario === "fleet") return { scenario, run: await rt.orchestra.start({ goal: "Add dark mode and write tests", orchestrator: agents[0]!, workers: agents.slice(1, 3), plan: true }) };
  if (scenario === "review") return { scenario, review: await rt.startReview({ agents: agents.slice(0, 2), text: "Offline demo example: function first(items) { return items[0].title; }", focus: "Check empty input. This is a scripted example." }) };
  const memory = rt.brain.list().find(m => m.text === demoMemory) ?? (() => {
    const event = rt.log.append({ kind: "decision", payload: { text: demoMemory, source: "demo-scenario" } });
    return rt.brain.add({ kind: "decision", text: demoMemory, provenance: { agentId: agents[0]!, eventId: event.id, ts: event.ts } });
  })();
  const chat = rt.createChat("Demo · memory learned and reused");
  await rt.handoff(agents[1]!, { chat: chat.id });
  const turn = await rt.sendMessage("What is our demo release codename? Explain which shared decision you reused.", agents[1]!, { chat: chat.id });
  return { scenario, memory, chat: chat.id, turn };
}

export const lessons = [
  { id: "send", why: "A turn lets an agent change project files and report what it did.", title: "Send a request", commands: ['loom send "Add dark mode" --agent demo-1 --wait'], instruction: 'Send "Add dark mode" to a Demo agent. Watch the real styles.css edit.' },
  { id: "steer", why: "Steering adds guidance to a running turn without starting over.", title: "Steer a running turn", commands: ['loom send "Write tests" --agent demo-1', 'loom steer "Also cover an empty list"'], instruction: 'Send "Write tests", then steer with "Also cover an empty list" before the turn finishes.' },
  { id: "fleet", why: "A fleet splits one goal into coordinated work across agents.", title: "Run a fleet", commands: ['loom orchestrate "Add dark mode and write tests" --orchestrator demo-1 --workers demo-2,demo-3 --plan'], instruction: "Run an Orchestra goal with one Demo orchestrator and two workers." },
  { id: "memory", why: "Shared decisions let another agent reuse context from earlier work.", title: "Teach a memory", commands: ['loom decision "Use copper lantern as the demo release codename."', 'loom send "What is our demo release codename? Explain which shared decision you reused." --agent demo-2 --handoff --wait'], instruction: "Save a release codename, then ask a different Demo agent to reuse it." },
];
