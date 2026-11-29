const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
import assert from "node:assert/strict";
import { briefLine, nowRow } from "../src/r4-phone/model.ts";

test("empty morning briefs and repositories without remotes stay quiet", () => {
  const zero = { turns: 0, spend: 0, prs: 0, errors: [] as string[] };
  assert.equal(briefLine(zero).visible, false);
  assert.deepEqual(briefLine({ ...zero, errors: ["Laptop: no git remotes found"] }), { visible: false, errors: [], unavailable: 0 });
  for (const metric of ["turns", "spend", "prs"]) assert.equal(briefLine({ ...zero, [metric]: 1 }).visible, true);
});
test("brief errors count computers rather than projects", () => {
  const brief = briefLine({ turns: 0, spend: 0, prs: 0, errors: ["A · One: offline", "A · Two: offline", "B: offline", "C: no git remotes found"] });
  assert.equal(brief.unavailable, 2); assert.equal(brief.errors.length, 3); assert.equal(brief.visible, false);
});
test("Needs you rows format old and new responses without ISO dates or duplicate held text", () => {
  const now = Date.parse("2026-11-29T10:00:00Z"), expiresAt = now + 240000;
  const row = nowRow({ kind: "approval", title: "echo: shell · held during quiet hours · answer by 2026-11-29T10:04:00.000Z", expiresAt, held: true }, now);
  assert.deepEqual(row, { label: "Approval", tone: "warn", title: "echo: shell", deadline: "answer in 4 min", held: "held during quiet hours" });
  assert.equal(nowRow({ kind: "approval", title: "old wording", agent: "echo", tool: "shell" }, now).title, "echo: shell");
  assert.equal(nowRow({ kind: "running", title: "Working" }, now).label, "Running");
  assert.equal(nowRow({ kind: "needs-you", title: "Continue?" }, now).label, "Needs you");
  assert.equal(nowRow({ kind: "approval", title: "Approve", expiresAt: now - 1 }, now).deadline, "Time to answer has ended");
  assert.equal(nowRow({ kind: "approval", title: "Approve", expiresAt: now + 1 }, now).deadline, "answer in 1 min");
});

test("the real Tasks card saves its destination before opening the project", async () => {
  const { nativeHost, find, settle, theme } = await import("./phone-test-host.mts");
  const order: any[] = []; let finish!: () => void;
  const project = { id: "p", name: "Project", agents: [] }, creds = { url: "http://computer", token: "token" };
  const host = nativeHost("screens.tsx", { "./theme": { ...theme, usd: () => "$0.00" }, "./components": { Btn: "Btn" }, "./cache-model": { scopeOf: () => "scope" },
    "./cache": { loadProjects: async () => null, saveProjects: async () => {} },
    "./api": { getActivity: async () => ({ approvals: 0 }), getProjects: async () => ({ projects: [project] }), kv: { set: (key: string, value: string) => { order.push([key, JSON.parse(value)]); return new Promise<void>(resolve => { finish = resolve; }); } } } });
  const props = { creds, onOpen: (p: any) => order.push(p.id), onFleet: () => {}, onUnpair: () => {} };
  host.render("BoardScreen", props); await settle(); const tree = host.render("BoardScreen", props);
  find(tree, n => n.props.accessibilityLabel === "Open the board: issues and pull requests").props.onPress();
  assert.deepEqual(order, [["loom.location.scope", { project: "p", chat: "main", tab: "tasks" }]]);
  finish(); await settle(); assert.equal(order[1], "p"); host.close();
});

test("Needs you uses chat names and routes approvals to an answer sheet", async () => {
  const { nativeHost, find, nodes, settle, theme } = await import("./phone-test-host.mts");
  const model = await import("../src/r4-phone/model.ts"), shell = await import("../src/shell-chrome-model.ts");
  const creds = { url: "http://computer", token: "token" }, machine = { id: "m", name: "Laptop", ...creds };
  const rows = [
    { id: "a", kind: "approval", projectId: "p", project: "Project", chat: "main", title: "Allow?" },
    { id: "q", kind: "needs-you", projectId: "p", project: "Project", chat: "uuid", title: "Continue?" },
    { id: "u", kind: "needs-you", projectId: "p", project: "Project", chat: "unknown-id", title: "Question" },
  ];
  const opened: any[] = [];
  const host = nativeHost("r4-phone/board.tsx", {
    "../screens": { BoardScreen: "BoardScreen" }, "../theme": { ...theme, usd: () => "$0.00" }, "./model": model, "../shell-chrome-model": shell,
    "../observatory": { Sheet: "Sheet" }, "../approvals": { ApprovalsSheet: "ApprovalsSheet" }, "../components": { Panel: "Panel", SectionLabel: "SectionLabel", Btn: "Btn", MetricCard: "MetricCard" },
    "./replies": { useLastReplyError: () => "" }, "./preferences": { Text: "Text" }, "../machines-model": { credsOf: () => creds },
    "react-native": { View: "View", TouchableOpacity: "TouchableOpacity", AppState: { addEventListener: () => ({ remove() {} }) } },
    "../api": { listMachines: async () => ({ machines: [machine] }), switchMachine: async () => creds,
      phoneApi: async (_c: any, path: string) => {
        if (path === "/api/phone/now") return { rows, errors: [] };
        if (path.endsWith("/chats?all=1")) return { chats: [{ id: "uuid", title: "Release review" }] };
        if (path === "/api/projects/p") return { project: { id: "p", name: "Project" } };
        if (path === "/api/projects") return { projects: [] };
        return { quiet: null };
      } },
  });
  const props = { creds, onMachineOpen: (...args: any[]) => opened.push(args) };
  host.render("PhoneBoard", props); await settle(); let tree = host.render("PhoneBoard", props);
  const board = find(tree, n => n.type === "BoardScreen");
  const attention = board.props.needsYou;
  const labels = nodes(attention).filter(n => n.type === "TouchableOpacity").map(n => n.props.accessibilityLabel);
  assert.ok(labels.some(l => l.includes("Main"))); assert.ok(labels.some(l => l.includes("Release review")));
  assert.ok(labels.every(l => !/uuid|unknown-id/.test(l)));
  find(attention, n => n.props.accessibilityLabel?.startsWith("Approval:")).props.onPress(); await settle();
  tree = host.render("PhoneBoard", props);
  const approval = find(tree, n => n.type === "ApprovalsSheet"); assert.equal(approval.props.creds, creds); assert.deepEqual(approval.props.projects, [{ id: "p", name: "Project" }]); assert.equal(opened.length, 0);
  find(attention, n => n.props.accessibilityLabel?.includes("Release review")).props.onPress(); await settle();
  assert.deepEqual(opened[0][2], { id: "uuid", title: "Release review" });
  rows.length = 0; host.tick(15000); await settle(); tree = host.render("PhoneBoard", props);
  const header = find(tree, n => n.type === "BoardScreen").props.headerActions;
  assert.ok(!nodes(header).some(n => n.type === "Text" && n.props.children === 0));
  host.close();
});

test("approval pushes bypass Needs you and the Board keeps its connection badge", async () => {
  const { nativeHost, find, nodes, settle, theme } = await import("./phone-test-host.mts");
  let needs = 0, handled = 0;
  const host = nativeHost("screens.tsx", { "./theme": { ...theme, usd: () => "$0.00" }, "./brand": { ConnectionBadge: "ConnectionBadge" }, "./approvals": { ApprovalsSheet: "ApprovalsSheet" },
    "./cache": { loadProjects: async () => null, saveProjects: async () => {} }, "./api": { getActivity: async () => ({ approvals: 0 }), getProjects: async () => ({ projects: [] }) } });
  const props = { creds: {}, initialApprovals: true, onNeedsYou: () => needs++, onApprovalsOpened: () => handled++ };
  host.render("BoardScreen", props); await settle(); const tree = host.render("BoardScreen", props);
  assert.equal(find(tree, n => n.type === "ApprovalsSheet").props.visible, true); assert.equal(needs, 0); assert.equal(handled, 1);
  assert.ok(find(tree, n => n.type === "ConnectionBadge")); assert.ok(!nodes(tree).some(n => n.props.text === "Review")); host.close();
});
