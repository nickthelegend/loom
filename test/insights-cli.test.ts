import { expect, it } from "vitest";
import { formatInsight } from "../src/cli/r4-insights.js";
const context = { baseUrl: "http://127.0.0.1:12345", projectName: "Loom Demo" };
const samples = { p50: 3011, p95: 3012, samples: 1 };
const unknown = { p50: null, p95: null, samples: 0 };
const fixture: Record<string, any> = {
  tools: { byTool: [{ name: "Read", calls: 6, failureRate: 0, averageMs: 20 }], byAgent: [{ name: "demo", calls: 6, failureRate: 0, averageMs: null }] },
  latency: { byAgent: [{ name: "demo", firstOutputMs: unknown, durationMs: samples }], byModel: [{ name: "unknown", firstOutputMs: unknown, durationMs: samples }] },
  approvals: { commands: [{ count: 2, command: "npm test", tool: "shell", totalWaitMs: 6011 }], waitMs: samples },
  errors: [{ count: 2, error: "Build failed", lastSeen: 0, examples: [{ href: "/app#p/demo/c/main/m/23" }] }],
  compare: { current: { turns: 6, finishRate: 66.6667, spend: 0.004, lines: 8 }, previous: { turns: 0, finishRate: 0, spend: 0, lines: 0 }, changes: Object.fromEntries(["turns", "finishRate", "spend", "lines"].map(k => [k, { direction: "up" }])) },
  files: { rows: [{ path: "a.txt", edits: 2, reEdits: 1, rewinds: 0 }], unavailableRewinds: 1 },
  hours: { entries: [{ day: "2026-11-29", project: "demo-id", agent: "demo", activeMs: 3011 }] },
};
const empty: Record<string, any> = {
  tools: { byTool: [], byAgent: [] }, latency: { byAgent: [], byModel: [] }, approvals: { commands: [], waitMs: unknown }, errors: [],
  compare: { current: { turns: 0, finishRate: 0, spend: 0, lines: 0 }, previous: { turns: 0, finishRate: 0, spend: 0, lines: 0 }, changes: Object.fromEntries(["turns", "finishRate", "spend", "lines"].map(k => [k, { direction: "same" }])) },
  files: { rows: [], unavailableRewinds: 0 }, hours: { entries: [] },
};
it.each(Object.keys(fixture))("formats %s with data and when empty", name => {
  expect(formatInsight(name, fixture, context)).toMatchSnapshot("recorded");
  expect(formatInsight(name, empty, context)).toMatchSnapshot("empty");
});
it("uses integer counts, percentages and precise small costs", () => {
  const text = formatInsight("compare", fixture, context);
  expect(text).toContain("turns 6 ↑ (was 0)"); expect(text).toContain("finish rate 67%"); expect(text).toContain("$0.0040");
});

it("keeps relative links without a configured daemon and formats subsecond hours", () => {
  expect(formatInsight("errors", fixture)).toContain("\n  /app#p/demo");
  expect(formatInsight("errors", fixture, context)).toContain("http://127.0.0.1:12345/app#p/demo");
  expect(formatInsight("hours", { hours: { entries: [{ day: "today", project: "p", agent: "a", activeMs: 290 }] } })).toContain("290ms");
  expect(formatInsight("latency", { latency: { byAgent: [{ name: "a", firstOutputMs: samples, durationMs: samples }], byModel: [] } })).toContain("1 first-output sample)");
});
