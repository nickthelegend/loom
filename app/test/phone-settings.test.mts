const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
import assert from "node:assert/strict";
import { insertReply, SETTINGS_SECTIONS, validQuiet, morning } from "../src/r4-phone/model.ts";

test("quick replies append without destroying multiline drafts", () => {
  assert.equal(insertReply("", "Continue"), "Continue");
  assert.equal(insertReply("Check this\nthen explain", "Run tests"), "Check this\nthen explain Run tests");
  assert.equal(insertReply("Draft  ", "Continue"), "Draft Continue");
});
test("Settings has one ordered section list", () => assert.deepEqual(SETTINGS_SECTIONS, ["Computers", "Appearance", "Notifications", "Security", "Privacy", "About"]));
test("quiet hour validation identifies each bad field independently", () => {
  assert.deepEqual(validQuiet({ start: "22:00", end: "08:30", timeZone: "Asia/Kolkata" }), {});
  assert.deepEqual(Object.keys(validQuiet({ start: "24:00", end: "08:30", timeZone: "UTC" })), ["start"]);
  assert.deepEqual(Object.keys(validQuiet({ start: "22:00", end: "8:00", timeZone: "Not/A_Zone" })), ["end", "timeZone"]);
  assert.deepEqual(Object.keys(validQuiet({ start: "", end: "12:60", timeZone: "" })), ["start", "end", "timeZone"]);
});
test("Until morning respects the configured quiet end, its minutes and calendar boundary", () => {
  const before = new Date(2026, 10, 29, 6, 0), after = new Date(2026, 10, 29, 9, 0);
  const same = new Date(morning(before, "08:30")), next = new Date(morning(after, "08:30"));
  assert.equal(same.getDate(), 29); assert.equal(same.getHours(), 8); assert.equal(same.getMinutes(), 30);
  assert.equal(next.getDate(), 30); assert.equal(next.getHours(), 8); assert.equal(next.getMinutes(), 30);
  assert.equal(new Date(morning(new Date(2026, 10, 29, 8, 30), "08:30")).getDate(), 30);
});

test("the real reminder form can disable with an invalid time, and quiet-hours off uses saved hours", async () => {
  const { nativeHost, find, settle, theme } = await import("./phone-test-host.mts");
  const model = await import("../src/r4-phone/model.ts");
  const saved = { enabled: true, start: "22:00", end: "08:30", timeZone: "UTC", snoozeUntil: 0, allowApprovals: true };
  const writes: any[] = [], preferences: any[] = []; let cancelled = 0, permissions = 0;
  const host = nativeHost("r4-phone/settings.tsx", {
    "../theme": theme, "../components": { Btn: "Btn", field: {} }, "./model": model,
    "./preferences": { Text: "Text", usePhonePreferences: () => ({ briefTime: "07:00" }), savePreferences: async (p: any) => { preferences.push(p); } },
    "../api": { api: async (_c: any, _path: string, options: any) => { if (options) writes.push(JSON.parse(options.body)); return { quiet: saved }; } },
    "expo-notifications": { cancelScheduledNotificationAsync: async () => { cancelled++; }, requestPermissionsAsync: async () => { permissions++; return { granted: true }; } },
  });
  const props = { creds: {} }; let tree = host.render("PhoneSettings", props); await settle(); tree = host.render("PhoneSettings", props);
  find(tree, n => n.props.accessibilityLabel === "Morning reminder time").props.onChangeText("not a time");
  tree = host.render("PhoneSettings", props); find(tree, n => n.props.label === "Disable reminder").props.onPress(); await settle();
  assert.equal(cancelled, 1); assert.equal(permissions, 0); assert.deepEqual(preferences, [{ briefTime: null }]);
  find(tree, n => n.props.accessibilityLabel === "Notification quiet hours start").props.onChangeText("bad");
  tree = host.render("PhoneSettings", props); find(tree, n => n.type === "Switch" && n.props.accessibilityLabel === "Notification quiet hours").props.onValueChange(false); await settle();
  assert.deepEqual(writes, [{ ...saved, enabled: false }]); host.close();
});
test("quick reply editor adds an empty field and saves only written replies", async () => {
  const { nativeHost, find, nodes, settle, theme } = await import("./phone-test-host.mts");
  const model = await import("../src/r4-phone/model.ts"); const saves: any[] = [];
  const host = nativeHost("r4-phone/quick-replies.tsx", { "../theme": theme, "../components": { Btn: "Btn", field: {} }, "../observatory": { Sheet: "Sheet" }, "./model": model,
    "./preferences": { Text: "Text", usePhonePreferences: () => ({ replies: ["Continue"] }), savePreferences: async (p: any) => { saves.push(p); } } });
  const props = { onUse: () => {} }; let tree = host.render("QuickReplies", props);
  find(tree, n => n.props.accessibilityLabel === "Edit quick replies").props.onPress(); tree = host.render("QuickReplies", props);
  find(tree, n => n.props.label === "Add reply").props.onPress(); tree = host.render("QuickReplies", props);
  const inputs = nodes(tree).filter(n => n.type === "TextInput"); assert.equal(inputs.length, 2); assert.equal(inputs[1].props.value, ""); assert.ok(inputs[1].props.placeholder);
  find(tree, n => n.props.label === "Save replies").props.onPress(); await settle(); assert.deepEqual(saves, [{ replies: ["Continue"] }]); host.close();
});
