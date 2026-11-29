const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
import assert from "node:assert/strict";
import { headerItems, threadChrome, pendingLabel, nightShiftTasks, boardSections, visibleTabs, shouldRefetchComposer, chatMenuItems, menuItems } from "../src/shell-chrome-model.ts";
import { Outbox } from "../src/phone-batch-model.ts";

test("stop stays visible at phone and tablet widths, idle or running", () => {
  for (const width of [320, 360, 375, 744, 1024]) {
    const items = headerItems(width);
    assert.ok(items.visible.includes("stop")); assert.ok(items.visible.length <= 4);
    assert.deepEqual(items.overflow, ["Costs and budget", "Project tools", "Notes", "Delivery", "Copy chat"]);
  }
});
test("quiet threads have only the title row; draft and focus suppress replies", () => {
  const plain = threadChrome({ unread: null, text: "" });
  assert.deepEqual(plain.rows, ["title"]); assert.equal(plain.catchUp, false); assert.equal(plain.quickReplies, true);
  assert.equal(threadChrome({ unread: 42 }).catchUp, true);
  assert.equal(threadChrome({ text: "Do not lose this draft" }).quickReplies, false);
  assert.equal(threadChrome({ text: "", focused: true }).quickReplies, false);
});
test("a pending bubble is sending until five seconds or a failure", () => {
  assert.equal(pendingLabel({}, 0), "Sending…"); assert.equal(pendingLabel({}, 4999), "Sending…");
  assert.equal(pendingLabel({}, 5000), "Not sent"); assert.equal(pendingLabel({ error: "private server detail" }, 1), "Not sent");
});
test("multiline night shift drafts preserve each task and remove list markers", () => {
  assert.deepEqual(nightShiftTasks("- Run tests\n\n2. Fix the warning\n• Review changes\nplain task"), ["Run tests", "Fix the warning", "Review changes", "plain task"]);
  assert.deepEqual(nightShiftTasks("\n \n"), []);
});
test("board sections put attention before running, review and projects", () => {
  assert.deepEqual(boardSections({ needsYou: 2, running: 3 }), ["Needs you", "Running", "Review", "Projects"]);
  assert.deepEqual(boardSections({ needsYou: 0, running: 0 }), ["Review", "Projects"]);
});
test("primary tabs keep their order and overflow holds secondary destinations once", () => {
  const available = ["sharing", "tools", "terminal", "files", "changes", "tasks", "crew", "orchestra", "thread", "observatory"];
  assert.deepEqual(visibleTabs({ available, current: "sharing" }), { primary: ["thread", "orchestra", "crew", "tasks", "changes", "files", "terminal"], more: ["sharing", "tools", "observatory"] });
  assert.deepEqual(visibleTabs({ available: ["thread", "tools"] }).primary, ["thread"]);
});
test("tool bursts do not request composer metadata", () => {
  const events = [{ kind: "message" }, ...Array.from({ length: 200 }, () => ({ kind: "tool" })), { kind: "run_complete" }];
  assert.equal(events.filter(shouldRefetchComposer).length, 2);
  for (const kind of ["approval", "stream", "status", "delta"]) assert.equal(shouldRefetchComposer({ kind }), false);
});
test("one chat menu covers capabilities, read status and notifications without duplicates", () => {
  const items = chatMenuItems({ id: "c", pinned: true, archived: true, unread: true }, { share: true, move: true });
  assert.deepEqual(items, ["Rename", "Share live", "PR feedback", "Move to another computer", "Unpin", "Mark read", "Notifications", "Unarchive", "Delete chat"]);
  assert.equal(new Set(items).size, items.length);
  const main = chatMenuItems({ id: "main" }, { move: true });
  assert.ok(!main.includes("Delete chat")); assert.ok(!main.includes("Rename")); assert.ok(!main.includes("Archive")); assert.ok(main.includes("Mark unread"));
});
test("action sheets retain every choice and provide their own cancel", () => {
  const choices = Array.from({ length: 8 }, (_, i) => ({ text: `Agent ${i}` }));
  assert.deepEqual(menuItems([...choices, { text: "Cancel", style: "cancel" }]), choices);
});
test("outbox emits durable changes, retries the same delivery ID and stops notifying after unsubscribe", async () => {
  let disk: string | null = null, fail = true; const sent: string[] = [], snapshots: string[][] = [];
  const box = new Outbox(async () => disk, async value => { disk = value; }, async item => { sent.push(item.id); if (fail) throw Object.assign(new Error("denied"), { status: 403 }); });
  await box.load(); const off = box.subscribe(() => { snapshots.push(box.items.map(i => i.id)); assert.deepEqual(JSON.parse(disk!), box.items); });
  await box.add({ id: "stable", project: "p", chat: "c", text: "Full\nmessage" }); await box.flush();
  assert.equal(box.items[0]?.error, "denied"); await box.retry("stable"); fail = false; await box.flush();
  assert.deepEqual(sent, ["stable", "stable"]); assert.deepEqual(box.items, []); assert.equal(snapshots.length, 4);
  off(); await box.add({ id: "later", project: "p", chat: "c", text: "Later" }); assert.equal(snapshots.length, 4);
});

test("chat actions remain usable while the notification request is unresolved", async () => {
  const { nativeHost, find, nodes, theme } = await import("./phone-test-host.mts");
  const model = await import("../src/shell-chrome-model.ts"), phone = await import("../src/r4-phone/model.ts");
  let reads = 0; const flags: any[] = [], seen: any[] = [];
  const host = nativeHost("screens.tsx", { "./theme": theme, "./components": { field: {} }, "./shell-chrome-model": model, "./r4-phone/model": phone,
    "./observatory": { Sheet: "Sheet" }, "./action-menu": { useActionMenu: () => ({ showMenu: () => {}, actionMenu: null }) },
    "./api": { api: () => { reads++; return new Promise(() => {}); } } }, "\nexports.ChatMenu = ChatMenu;");
  const props = { chat: { id: "c", title: "Chat", lastReplyId: 5 }, creds: {}, projectId: "p", seen: { c: 0 }, onSeen: (s: any) => seen.push(s), onFlags: (f: any) => flags.push(f), onClose: () => {}, onRename: () => {}, onDelete: () => {} };
  const tree = host.render("ChatMenu", props); assert.equal(reads, 1); assert.equal(find(tree, n => n.type === "Sheet").props.visible, true);
  assert.ok(find(tree, n => n.type === "ActivityIndicator"));
  const button = (label: string) => find(tree, n => n.type === "TouchableOpacity" && nodes(n).some(c => c.type === "Text" && c.props.children === label));
  button("Pin").props.onPress(); button("Mark read").props.onPress(); assert.deepEqual(flags, [{ pinned: true }]); assert.deepEqual(seen, [{ c: 5 }]); host.close();
});
test("ActionMenu exposes every option and closes before calling the selected action", async () => {
  const { nativeHost, nodes, theme } = await import("./phone-test-host.mts");
  const model = await import("../src/shell-chrome-model.ts"); const calls: string[] = [];
  const host = nativeHost("action-menu.tsx", { "./theme": theme, "./observatory": { Sheet: "Sheet" }, "./shell-chrome-model": model });
  const props = { title: "Choose agent", items: Array.from({ length: 8 }, (_, i) => ({ text: `Agent ${i}`, onPress: () => calls.push(String(i)) })), onClose: () => calls.push("close") };
  let tree = host.render("ActionMenu", props);
  const buttons = nodes(tree).filter(n => n.type === "TouchableOpacity"); assert.equal(buttons.length, 9); buttons[7].props.onPress(); assert.deepEqual(calls, []);
  tree = host.render("ActionMenu", props); assert.equal(tree.props.visible, false);
  tree.props.onDismiss(); assert.deepEqual(calls, ["close", "7"]);
  tree.props.onDismiss(); assert.deepEqual(calls, ["close", "7"]); host.close();
});

test("the real thread coalesces metadata after 200 tools, applies live queues, and reads tab colours at render", async () => {
  const { nativeHost, find, nodes, settle, theme } = await import("./phone-test-host.mts");
  const model = await import("../src/shell-chrome-model.ts"), phone = await import("../src/r4-phone/model.ts"), live = await import("../src/live-model.ts"), seenModel = await import("../src/seen-model.ts");
  let layout = { width: 375, height: 812 };
  const sent: any[] = [], flags: any[] = [], alerts: string[] = []; let draft = "";
  const queued = { id: "pending", project: "p", chat: "main", text: "Recovered draft", agentId: "codex", plan: true };
  const calls: string[] = []; let receive!: (frame: any) => void;
  const project = { id: "p", name: "A long project name", agents: [] }, creds = { url: "http://computer", token: "token" };
  const colours = { thread: "dark-cyan" };
  const host = nativeHost("screens.tsx", {
    "./theme": { ...theme, T: colours, usd: () => "$0.00" }, "./shell-chrome-model": model, "./r4-phone/model": phone,
    "./components": { Btn: "Btn", ThreadCtx: { Provider: "Provider" }, field: {} }, "./observatory": { Sheet: "Sheet" },
    "./action-menu": { useActionMenu: () => ({ showMenu: () => {}, actionMenu: null }) },
    "./r4-phone/chats": { PhoneChats: "PhoneChats" }, "./prompts": { PromptsSheet: "PromptsSheet" },
    "./r4-onboard": { R4ProjectTools: "R4ProjectTools" }, "./r4-agents": { R4AgentSessions: "R4AgentSessions" },
    "react-native": { ...Object.fromEntries(["View", "Text", "TextInput", "TouchableOpacity", "ScrollView", "Switch", "FlatList", "KeyboardAvoidingView"].map(k => [k, k])), Platform: { OS: "ios" }, Alert: { alert: (title: string) => alerts.push(title) }, StyleSheet: { create: (x: any) => x }, useWindowDimensions: () => layout },
    "./r4-phone/project-rail": { useProjectRail: () => {}, UnifiedChatsContext: { Provider: "Provider" } },
    "./attach": { useAttachments: () => ({ items: [], refs: () => [] }) }, "./chat-composer": { useDaemonDraft: () => ({ text: draft, setText: (t: any) => { draft = typeof t === "function" ? t(draft) : t; } }) },
    "./cache-model": { scopeOf: () => "scope" }, "./shell-model": { parseLocation: () => null },
    "./cache": { loadThread: async () => null, saveThread: async () => {} }, "./chat-composer-model": { firstUnread: () => null },
    "./outbox": { outbox: async () => ({ items: [queued], subscribe: () => () => {} }) },
    "./team-brain": { useBrainSummary: () => ({ summary: { shared: false, hidden: true } }) },
    "./team-landing": { useLandingSummary: () => ({ summary: { hidden: true } }) },
    "./team-runners": { useRunnersSummary: () => ({ summary: { hidden: true } }) }, "./team-runners-model": { runnersTabVisible: () => false },
    "./stt": { useStt: () => ({ available: false }) }, "./approvals": { approvalDecisions: () => new Map() }, "./question": { answeredQuestions: () => new Map() },
    "./seen-model": seenModel, "./live-model": live, "./fold-model": { foldedEvents: () => new Set(), groupToolRuns: (e: any) => e },
    "./forecast-model": { forecastLine: () => null }, "./haptics": { haptic: { success: () => {} } },
    "./api": { setChatFlags: async (...args: any[]) => { flags.push(args[3]); }, sendMessage: async (...args: any[]) => { sent.push(args); }, kv: { get: async () => null, set: async () => {} },
      getChats: async () => ({ chats: [{ id: "main", title: "Main" }, { id: "group-chat", title: "Worker", createdAt: 1, group: { kind: "race", id: "r", title: "Race run", at: 1 } }] }), getEvents: async () => ({ events: [], live: [] }), getApprovals: async () => ({ approvals: [] }),
      getQueue: async () => { calls.push("queue"); return { queue: [], paused: false }; },
      openLiveStream: (_c: any, _p: any, listener: any) => { receive = listener; return () => {}; },
      api: async (_c: any, path: string) => { calls.push(path); return path.endsWith("/pins") ? { pins: [] } : { expanded: {}, costUsd: 0, tokens: 0, turns: 0 }; },
      getBranches: async () => { calls.push("branches"); return { branches: [], active: null }; },
    },
  });
  const props = { creds, project, onBack: () => {} }; host.render("ProjectScreen", props); await settle(); host.render("ProjectScreen", props); host.tick(1000); await settle(); host.render("ProjectScreen", props); calls.length = 0;
  for (let id = 1; id <= 200; id++) { receive({ type: "event", event: { id, kind: "tool", chat: "main", payload: {} } }); host.render("ProjectScreen", props); }
  host.tick(1000); await settle(); assert.deepEqual(calls, []);
  receive({ type: "event", event: { id: 201, kind: "message", chat: "main", payload: { text: "Done" } } }); host.render("ProjectScreen", props);
  receive({ type: "event", event: { id: 202, kind: "run_complete", chat: "main", payload: {} } }); host.render("ProjectScreen", props);
  host.tick(1000); await settle(); let tree = host.render("ProjectScreen", props);
  assert.deepEqual(calls.sort(), ["/api/projects/p/chats/main/pins", "/api/projects/p/chats/main/presentation", "branches"].sort()); calls.length = 0;
  receive({ type: "queue", queue: [{ id: "q", text: "Queued by another client", target: { kind: "auto" }, chat: "main", at: 1 }], paused: false });
  tree = host.render("ProjectScreen", props); assert.deepEqual(calls, []); assert.ok(nodes(tree).some(n => n.props?.children === "Queued by another client"));
  const tab = () => find(tree, n => n.props.accessibilityRole === "tab" && n.props.accessibilityState?.selected);
  assert.equal(tab().props.style.borderBottomColor, "dark-cyan"); colours.thread = "light-violet"; tree = host.render("ProjectScreen", props); assert.equal(tab().props.style.borderBottomColor, "light-violet");
  const input = () => find(tree, n => n.type === "TextInput" && n.props.multiline);
  assert.equal(input().props.submitBehavior, "newline"); assert.equal(input().props.onSubmitEditing, undefined);
  const send = find(tree, n => n.props.accessibilityLabel === "Send"); assert.equal(send.props.style.width, 44); assert.equal(send.props.style.height, 44);
  layout = { width: 744, height: 1133 }; tree = host.render("ProjectScreen", { ...props, hideChats: true });
  assert.equal(input().props.submitBehavior, "submit"); assert.equal(typeof input().props.onSubmitEditing, "function");
  const chatsSheet = find(tree, n => n.type === "Sheet" && n.props.title === "Chats");
  assert.equal(nodes(chatsSheet).filter(n => n.type === "PhoneChats").length, 1);
  assert.ok(find(chatsSheet, n => n.props.accessibilityLabel === "Race run, 1 chats"));
  assert.ok(!find(chatsSheet, n => n.props.accessibilityRole === "tab"));
  const projectMenu = find(tree, n => n.type === "Sheet" && n.props.title === "Project menu");
  assert.ok(!find(projectMenu, n => n.type === "R4ProjectTools"));
  const tools = find(tree, n => n.type === "R4ProjectTools"); tools.props.onPrompt("Starter prompt");
  tree = host.render("ProjectScreen", props); assert.equal(input().props.value, "Starter prompt");
  assert.equal(find(tree, n => n.type === "Sheet" && n.props.title === "Project menu").props.visible, false);
  receive({ type: "event", event: { id: 203, kind: "needs_input", agentId: "codex", chat: "main", payload: { reason: "turn_time_limit" } } });
  receive({ type: "event", event: { id: 204, kind: "status", agentId: "codex", chat: "main", payload: { state: "turn_retry", text: "Retrying in 5 seconds" } } });
  tree = host.render("ProjectScreen", props);
  find(tree, n => n.props.label === "Needs you · Continue").props.onPress(); await settle();
  assert.deepEqual(sent[0].slice(1), ["p", "Continue from where you stopped.", "codex", "main"]);
  assert.ok(nodes(tree).some(n => n.props.children === "Retrying in 5 seconds"));
  const footer = find(tree, n => n.type === "FlatList").props.ListFooterComponent;
  find(footer, n => n.props.item?.id === "pending").props.onEdit(queued);
  tree = host.render("ProjectScreen", props);
  assert.equal(input().props.value, "Starter prompt\nRecovered draft");
  assert.equal(find(tree, n => n.props.accessibilityLabel === "Message options").props.label, "codex · Plan ▾");
  const chat = { id: "main", title: "Main", pinned: false };
  find(tree, n => n.type === "PhoneChats").props.onMenu(chat); tree = host.render("ProjectScreen", props);
  find(tree, n => n.props.chat === chat && n.props.onFlags).props.onFlags({ pinned: true }); await settle();
  tree = host.render("ProjectScreen", props); find(tree, n => n.props.label === "Undo").props.onPress(); await settle();
  assert.deepEqual(flags, [{ pinned: true }, { pinned: false }]);
  find(tree, n => n.type === "PhoneChats").props.onMenu(chat); tree = host.render("ProjectScreen", props);
  find(tree, n => n.props.chat === chat && n.props.onFlags).props.onFlags({ pinned: true }); await settle();
  tree = host.render("ProjectScreen", props); host.tick(8000); tree = host.render("ProjectScreen", props);
  assert.ok(!find(tree, n => n.props.label === "Undo"));
  find(tree, n => n.props.accessibilityLabel === "Message options").props.onPress(); tree = host.render("ProjectScreen", props);
  find(tree, n => n.props.accessibilityLabel === "Prompts: saved and recent").props.onPress(); tree = host.render("ProjectScreen", props);
  assert.equal(find(tree, n => n.type === "PromptsSheet").props.visible, false);
  find(tree, n => n.type === "Sheet" && n.props.title === "Message options").props.onDismiss(); tree = host.render("ProjectScreen", props);
  assert.equal(find(tree, n => n.type === "PromptsSheet").props.visible, true);
  find(tree, n => n.type === "PromptsSheet").props.onClose();
  find(tree, n => n.props.accessibilityLabel === "Message options").props.onPress(); tree = host.render("ProjectScreen", props);
  find(tree, n => n.props.accessibilityLabel?.startsWith("Night shift:")).props.onPress(); tree = host.render("ProjectScreen", props);
  assert.deepEqual(alerts, []); find(tree, n => n.type === "Sheet" && n.props.title === "Message options").props.onDismiss();
  assert.deepEqual(alerts, ["Start a night shift?"]);
  host.close();
});

test("pending bubbles keep the full message, retry after the grace period, and confirm discard", async () => {
  const { nativeHost, find, nodes, settle, theme } = await import("./phone-test-host.mts");
  const model = await import("../src/shell-chrome-model.ts"); const actions: string[] = [], edited: string[] = []; let confirm: any[] = [];
  const queue = { retry: async (id: string) => { actions.push(`retry:${id}`); }, flush: async () => { actions.push("flush"); }, remove: async (id: string) => { actions.push(`remove:${id}`); } };
  const host = nativeHost("screens.tsx", { "./theme": theme, "./components": { Btn: "Btn" }, "./shell-chrome-model": model, "./outbox": { outbox: async () => queue },
    "react-native": { View: "View", Text: "Text", Alert: { alert: (_title: string, _body: string, buttons: any[]) => { confirm = buttons; } } } }, "\nexports.PendingBubble = PendingBubble;");
  const text = "A long draft\n" + "keep all of this ".repeat(30), props = { item: { id: "one", project: "p", chat: "c", text, agentId: "codex", plan: true }, creds: {}, onEdit: (t: string) => edited.push(t), onError: (e: unknown) => { throw e; } };
  let tree = host.render("PendingBubble", props); assert.ok(nodes(tree).some(n => n.props.children === text)); assert.ok(nodes(tree).some(n => n.props.children === "Sending…")); assert.ok(!find(tree, n => n.props.label === "Discard"));
  host.tick(5000); tree = host.render("PendingBubble", props); find(tree, n => n.props.label === "Retry").props.onPress(); await settle();
  assert.deepEqual(actions, ["retry:one", "flush"]); tree = host.render("PendingBubble", props); assert.ok(nodes(tree).some(n => n.props.children === "Sending…"));
  host.tick(5000); tree = host.render("PendingBubble", props); find(tree, n => n.props.label === "Edit").props.onPress(); await settle(); assert.deepEqual(edited, [props.item]);
  actions.length = 0; find(tree, n => n.props.label === "Discard").props.onPress(); assert.deepEqual(actions, []);
  confirm.find(b => b.text === "Discard").onPress(); await settle(); assert.deepEqual(actions, ["remove:one"]); host.close();
});

test("the unified chat list keeps message search, label search, pin order and the archive boundary", async () => {
  const { filterPhoneChats } = await import("../src/r4-phone/model.ts");
  const chats = [{ id: "one", title: "Release", labels: [{ name: "urgent" }] }, { id: "two", title: "Tests", pinned: true }, { id: "old", title: "Old release", archived: true }];
  assert.deepEqual(filterPhoneChats(chats, false, "").map(c => c.id), ["two", "one"]);
  assert.deepEqual(filterPhoneChats(chats, false, "URGENT").map(c => c.id), ["one"]);
  assert.deepEqual(filterPhoneChats(chats, false, "a message", ["two", "old"]).map(c => c.id), ["two"]);
  assert.deepEqual(filterPhoneChats(chats, true, "release").map(c => c.id), ["old"]);
});

test("narrow headers drop optional chrome; thread state exposes continuation and retry", () => {
  assert.equal(headerItems(339).cost, false); assert.ok(!headerItems(339).visible.includes("connection"));
  assert.equal(headerItems(340).cost, true); assert.ok(headerItems(340).visible.includes("connection"));
  const need = { id: 1, kind: "needs_input", agentId: "codex", payload: { reason: "turn_time_limit" } };
  assert.equal(threadChrome({ events: [need] }).continuation, need);
  assert.equal(threadChrome({ events: [need, { id: 2, kind: "message", payload: {} }] }).continuation, null);
  assert.deepEqual(threadChrome({ retry: "Retrying…" }).rows, ["title", "retry"]);
});

test("failed bubbles expose friendly reasons immediately as a two-line alert", async () => {
  const { nativeHost, find, theme } = await import("./phone-test-host.mts");
  const model = await import("../src/shell-chrome-model.ts");
  const host = nativeHost("screens.tsx", { "./theme": { ...theme, T: { warn: "warning" } }, "./shell-chrome-model": model }, "\nexports.PendingBubble = PendingBubble;");
  const props = { item: { id: "id", error: "Unknown agent. Choose another agent.", text: "draft" }, creds: {}, onEdit: () => {}, onError: () => {} };
  let tree = host.render("PendingBubble", props), alert = find(tree, n => n.props.accessibilityRole === "alert");
  assert.equal(alert.props.children, props.item.error); assert.equal(alert.props.numberOfLines, 2); assert.equal(alert.props.style.color, "warning");
  tree = host.render("PendingBubble", { ...props, item: { ...props.item, error: undefined } });
  host.tick(5000); tree = host.render("PendingBubble", { ...props, item: { ...props.item, error: undefined } });
  assert.ok(!find(tree, n => n.props.accessibilityRole === "alert")); host.close();
});

test("Sheet waits for native iOS dismissal and Android fade, and uses only keyboard avoidance", async () => {
  const { nativeHost, find, theme } = await import("./phone-test-host.mts");
  for (const os of ["ios", "android"]) {
    let finished = 0;
    const host = nativeHost("observatory.tsx", { "./theme": theme,
      "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 20, bottom: 30 }) },
      "react-native": { Modal: "Modal", View: "View", Text: "Text", TouchableOpacity: "TouchableOpacity", ScrollView: "ScrollView", KeyboardAvoidingView: "KeyboardAvoidingView", Platform: { OS: os } },
    });
    const props = { title: "Cost", visible: true, fullScreen: true, onClose: () => {}, onDismiss: () => finished++ };
    let tree = host.render("Sheet", props);
    assert.equal(find(tree, n => n.type === "KeyboardAvoidingView").props.behavior, os === "ios" ? "padding" : undefined);
    assert.ok(!find(tree, n => n.type === "ScrollView").props.automaticallyAdjustKeyboardInsets);
    tree = host.render("Sheet", { ...props, visible: false });
    assert.equal(tree.props.visible, false); assert.equal(finished, 0);
    if (os === "ios") { host.tick(1000); assert.equal(finished, 0); tree.props.onDismiss(); }
    else { host.tick(349); assert.equal(finished, 0); host.tick(350); }
    assert.equal(finished, 1); tree.props.onDismiss(); assert.equal(finished, 1);
    assert.equal(host.render("Sheet", { ...props, visible: false }), null); host.close();
  }
});

test("Btn exposes descriptive labels and visible target preserves Plan", async () => {
  const { nativeHost, theme } = await import("./phone-test-host.mts");
  const { composerTarget } = await import("../src/shell-chrome-model.ts");
  const host = nativeHost("components.tsx", { "./theme": { ...theme, onScheme: () => {} } });
  for (const label of ["Project menu", "Message options", "Stop this chat's turn"]) assert.equal(host.render("Btn", { label: "⋯", accessibilityLabel: label, onPress: () => {} }).props.accessibilityLabel, label);
  assert.equal(composerTarget("codex", true), "codex · Plan ▾"); assert.equal(composerTarget(null, false), "Auto ▾"); host.close();
});

test("chat read and notification changes retain reversible snapshots", async () => {
  const { nativeHost, find, nodes, settle, theme } = await import("./phone-test-host.mts");
  const model = await import("../src/shell-chrome-model.ts"), phone = await import("../src/r4-phone/model.ts");
  const writes: any[] = [], seen: any[] = [], undo: Array<() => any> = [];
  const host = nativeHost("screens.tsx", { "./theme": theme, "./components": { field: {} }, "./shell-chrome-model": model, "./r4-phone/model": phone,
    "./observatory": { Sheet: "Sheet" }, "./action-menu": { useActionMenu: () => ({ showMenu: () => {}, actionMenu: null }) },
    "./api": { api: async (_c: any, _path: string, init?: any) => { if (init) writes.push(JSON.parse(init.body)); return { level: "all" }; } } }, "\nexports.ChatMenu = ChatMenu;");
  const props = { chat: { id: "c", title: "Chat", lastReplyId: 5 }, creds: {}, projectId: "p", seen: { c: 0 }, onSeen: (s: any) => seen.push(s), onUndo: (_l: string, run: () => any) => undo.push(run), onFlags: () => {}, onClose: () => {} };
  host.render("ChatMenu", props); await settle(); const tree = host.render("ChatMenu", props);
  const button = (label: string) => find(tree, n => n.type === "TouchableOpacity" && nodes(n).some(c => c.type === "Text" && c.props.children === label));
  button("Mark read").props.onPress(); undo.pop()!(); assert.deepEqual(seen, [{ c: 5 }, { c: 0 }]);
  button("Mute (approvals still notify)").props.onPress(); await settle(); await undo.pop()!();
  assert.deepEqual(writes, [{ level: "none" }, { level: "all" }]); host.close();
});
