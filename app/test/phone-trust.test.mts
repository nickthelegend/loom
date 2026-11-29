import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveApprovalAction, OpenRetry, failedReply } from "../src/r4-phone/push-state.ts";
import { forgetWithUnregister, revokePhone } from "../src/machines-model.ts";
import { explain } from "../src/r4-phone/transport.ts";
test("approval answers report failure for offline, expired approvals and absent pairings", async () => {
  for (const error of [new TypeError("Network request failed"), Object.assign(new Error("No approval"), { status: 404 })]) {
    assert.deepEqual(await resolveApprovalAction("computer", async () => { throw error; }), { retryInApp: true });
  }
  let called = false;
  assert.deepEqual(await resolveApprovalAction(undefined, async () => { called = true; }), { retryInApp: true }); assert.equal(called, false);
  assert.deepEqual(await resolveApprovalAction("computer", async m => { assert.equal(m, "computer"); }), { ok: true });
});
test("forget unregisters first and still forgets after an unregister failure", async () => {
  for (const fails of [false, true]) {
    const order: string[] = [];
    const result = await forgetWithUnregister(async () => { order.push("unregister"); if (fails) throw new Error("offline"); }, async () => { order.push("forget"); return "next"; });
    assert.deepEqual(order, ["unregister", "forget"]); assert.equal(result, "next");
  }
});
test("forget completes locally immediately while a sleeping computer is still unregistering", async () => {
  let forgotten = false, finish!: () => void;
  const task = forgetWithUnregister(() => new Promise<void>(resolve => { finish = resolve; }), async () => { forgotten = true; return "next"; });
  assert.equal(await task, "next"); assert.equal(forgotten, true); finish();
});
test("an open target survives offline checks and retries only once on recovery", () => {
  const retry = new OpenRetry<{ project: string; chat: string }>(), target = { project: "p", chat: "c" };
  retry.keep(target); assert.equal(retry.recovered(false), null); assert.equal(retry.pending, target);
  assert.equal(retry.recovered(true), target); assert.equal(retry.recovered(true), null);
  retry.keep(target); retry.clear(); assert.equal(retry.recovered(true), null);
});
test("unmatched replies rotate three times and retain their full text for Copy", () => {
  const action = { id: "reply", text: "Please check all of this", attempts: 0 };
  let pending = [action];
  for (let i = 1; i <= 3; i++) {
    const result = failedReply(pending); pending = result.pending;
    if (i < 3) assert.equal(result.failed, null);
    else { assert.equal(result.failed?.text, action.text); assert.equal(pending.length, 0); }
  }
});
test("foreground and background error explanations preserve actionable HTTP failures", () => {
  assert.match(explain(new TypeError("fetch failed"), {}).message, /^Can't reach your computer/);
  assert.equal(explain(Object.assign(new Error(), { name: "AbortError" }), {}, 15000).message, "timed out after 15s");
  assert.match(explain(new SyntaxError("HTML"), {}).message, /unexpected answer/);
  const http = Object.assign(new Error("No such project"), { status: 404 }); assert.equal(explain(http, {}), http);
});
test("reply retries preserve other replies and drop only the exhausted one", () => {
  const a = { id: "a", text: "first", attempts: 1 }, b = { id: "b", text: "second", attempts: 0 };
  const rotated = failedReply([a, b]); assert.deepEqual(rotated.pending.map(a => a.id), ["b", "a"]);
  const stopped = failedReply([{ ...a, attempts: 2 }, b]);
  assert.equal(stopped.failed?.text, "first"); assert.deepEqual(stopped.pending, [b]);
});

test("approval answers from an older daemon reach the sole renamed pairing without a stored push client", async () => {
  const { notificationMachine } = await import("../src/r4-phone/model.ts");
  const m = { name: "My renamed computer" };
  for (const data of [{ daemon: "old-hostname" }, { daemon: "old-hostname", clientId: "not-stored" }]) {
    const machine = notificationMachine([{ m, id: null }], data, true);
    assert.equal(machine, m);
    assert.deepEqual(await resolveApprovalAction(machine, async chosen => { assert.equal(chosen, m); }), { ok: true });
    assert.equal(notificationMachine([{ m, id: null }, { m: { name: "another" }, id: null }], data, true), undefined);
  }
});
test("self-revocation removes pairing and push together, falling back only for old daemons", async () => {
  for (const answer of [{ revoked: true }, {}, null, Object.assign(new Error("missing"), { status: 404 }), Object.assign(new Error("HTML"), { unexpectedAnswer: true })]) {
    const calls: string[] = [];
    await revokePhone(async () => { calls.push("self"); if (answer instanceof Error) throw answer; return answer; }, async () => { calls.push("push"); });
    assert.deepEqual(calls, answer && "revoked" in answer ? ["self"] : ["self", "push"]);
  }
  for (const error of [new Error("offline"), Object.assign(new Error("denied"), { status: 403 }), Object.assign(new Error("busy"), { status: 503 })]) {
    let fallback = false;
    await assert.rejects(revokePhone(async () => { throw error; }, async () => { fallback = true; }), error);
    assert.equal(fallback, false);
  }
});

// Exercise the actual UI handlers without loading React Native's device modules in node.
import ts from "typescript";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
function source(path: string) {
  return ts.createSourceFile(path, readFileSync(new URL(path, import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}
function findNode(root: ts.Node, predicate: (node: ts.Node) => boolean): ts.Node {
  if (predicate(root)) return root;
  let found: ts.Node | undefined;
  root.forEachChild(child => { try { found ??= findNode(child, predicate); } catch {} });
  if (!found) throw new Error("UI handler not found");
  return found;
}
function handler(node: ts.Node, context: Record<string, unknown>): (...args: unknown[]) => Promise<void> | void {
  return runInNewContext(ts.transpileModule(`(${node.getText()})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
}
test("unpair confirms and clears credentials and cache even when the active pairing is absent", async () => {
  const root = source("../App.tsx");
  const attr = findNode(root, n => ts.isJsxAttribute(n) && n.name.getText() === "onUnpair") as ts.JsxAttribute;
  const callback = (attr.initializer as ts.JsxExpression).expression!;
  const calls: string[] = [];
  let title = "", confirm!: () => void;
  const unpair = handler(callback, {
    creds: { url: "old", token: "token" }, listMachines: async () => ({ machines: [] }),
    Alert: { alert: (message: string, _body: string, buttons: Array<{ text: string; onPress?: () => void }>) => { title = message; confirm = buttons.find(b => b.text === "Forget computer")!.onPress!; } },
    forgetWithUnregister, unregisterPhone: async () => { calls.push("unregister"); },
    forgetMachine: async () => { throw new Error("must not remove another pairing"); },
    clearCreds: async () => { calls.push("clearCreds"); }, clearCache: async () => { calls.push("clearCache"); },
    setCreds: (value: unknown) => { assert.equal(value, null); calls.push("setCreds"); },
    setRoute: (value: { name: string }) => { assert.equal(value.name, "pair"); calls.push("pair"); },
  });
  unpair(); await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(title, "Forget this computer on this phone?"); assert.deepEqual(calls, []);
  confirm(); await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ["unregister", "clearCreds", "clearCache", "setCreds", "pair"]);
});
test("the rename sheet trims the name before persisting it", async () => {
  const root = source("../src/machines.tsx");
  const declaration = findNode(root, n => ts.isVariableDeclaration(n) && n.name.getText() === "rename") as ts.VariableDeclaration;
  let saved = "";
  const rename = handler(declaration.initializer!, {
    renaming: { id: "m" }, name: "  studio mac  ", saving: false, setSaving: () => {}, setRenaming: () => {}, reload: async () => {},
    renamePairedMachine: async (id: string, name: string) => { assert.equal(id, "m"); saved = name; },
    Alert: { alert: () => { throw new Error("unexpected rename error"); } },
  });
  await rename(); assert.equal(saved, "studio mac");
});
test("boot failures render above the route selection, including Pair and Welcome", () => {
  const root = source("../App.tsx");
  const banner = findNode(root, n => ts.isJsxExpression(n) && !!n.expression && ts.isBinaryExpression(n.expression) && n.expression.left.getText() === "!!openError");
  for (let parent: ts.Node | undefined = banner.parent; parent && !ts.isReturnStatement(parent); parent = parent.parent) {
    assert.equal(ts.isConditionalExpression(parent) || ts.isBinaryExpression(parent), false, "error must not be gated by Board or credentials");
  }
});
