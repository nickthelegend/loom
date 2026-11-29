import assert from "node:assert/strict";
import { test } from "node:test";
import { Outbox, deliverOnAdd, type PendingMessage } from "../src/phone-batch-model.ts";
const message = (id: string, chat = "main", project = "p"): PendingMessage => ({ id, project, chat, text: id });
for (const [status, error] of [[500, 'unknown project "gone"'], [500, 'unknown agent "gone"'], [409, "Delivery needs review"]] as const) {
  test(`a permanent ${status} ${error} blocks only its own chat and can be retried`, async () => {
    const sent: string[] = []; let broken = true, disk = "[]";
    const send = async (item: PendingMessage) => { if (item.id === "bad" && broken) throw Object.assign(new Error(error), { status }); sent.push(item.id); };
    const box = new Outbox(async () => disk, async value => { disk = value; }, send);
    await box.load();
    for (const item of [message("bad"), message("same-chat"), message("second", "other"), message("other-project", "main", "q")]) await box.add(item);
    await box.flush();
    assert.deepEqual(sent, ["second", "other-project"]); assert.equal(box.items[0]?.error, error);
    const restored = new Outbox(async () => disk, async value => { disk = value; }, send); await restored.load();
    await restored.flush(); assert.equal(sent.length, 2);
    broken = false; await restored.retry("bad"); await restored.flush();
    assert.deepEqual(sent, ["second", "other-project", "bad", "same-chat"]); assert.deepEqual(restored.items, []);
  });
}
test("five HTTP 503 attempts persist across restart and end in the last readable error", async () => {
  let calls = 0, disk = "[]";
  const send = async () => { calls++; throw Object.assign(new Error(`Computer busy (${calls})`), { status: 503 }); };
  let box = new Outbox(async () => disk, async s => { disk = s; }, send);
  await box.add(message("bad"));
  for (let i = 0; i < 5; i++) {
    box = new Outbox(async () => disk, async s => { disk = s; }, send); await box.load(); await box.flush();
  }
  assert.equal(calls, 5); assert.equal(box.items[0]?.error, "Computer busy (5)");
  await box.flush(); assert.equal(calls, 5);
  await box.retry("bad"); assert.equal(box.items[0]?.attempts, undefined); assert.equal(box.items[0]?.error, undefined);
});
test("add starts delivery in the same tick chain, after storage, without a timer", async () => {
  const order: string[] = [];
  let sent!: () => void;
  const delivered = new Promise<void>(resolve => { sent = resolve; });
  const q = deliverOnAdd(new Outbox(async () => null, async () => { order.push("saved"); }, async () => { order.push("sent"); sent(); }), () => true, e => { throw e; });
  await q.add(message("now")); await delivered; await q.flush();
  assert.deepEqual(order.slice(0, 2), ["saved", "sent"]);
});
test("add keeps the queue saved while inactive", async () => {
  let calls = 0, active = false;
  const q = deliverOnAdd(new Outbox(async () => null, async () => {}, async () => { calls++; }), () => active, e => { throw e; });
  await q.add(message("later")); assert.equal(calls, 0); active = true; await q.flush(); assert.equal(calls, 1);
});
test("locking while a new message is being saved prevents immediate delivery", async () => {
  let active = true, calls = 0, persist!: () => void, started!: () => void;
  const writing = new Promise<void>(resolve => { started = resolve; });
  const q = deliverOnAdd(new Outbox(async () => null, async () => { started(); await new Promise<void>(resolve => { persist = resolve; }); }, async () => { calls++; }), () => active, e => { throw e; });
  const adding = q.add(message("locked")); await writing; active = false; persist(); await adding;
  assert.equal(calls, 0); assert.equal(q.items.length, 1);
});

test("more than five statusless failures still deliver in order on reconnect without retry", async () => {
  let online = false, disk = "[]";
  const sent: string[] = [];
  const send = async (item: PendingMessage) => { if (!online) throw new TypeError("Network request failed"); sent.push(item.id); };
  let box = new Outbox(async () => disk, async value => { disk = value; }, send);
  await box.add(message("a")); await box.add(message("b"));
  for (let i = 0; i < 9; i++) {
    await box.flush();
    assert.equal(box.items[0]?.attempts, undefined); assert.equal(box.items[0]?.error, undefined);
    box = new Outbox(async () => disk, async value => { disk = value; }, send); await box.load();
  }
  online = true; await box.flush();
  assert.deepEqual(sent, ["a", "b"]); assert.deepEqual(box.items, []);
});
test("a statusless timeout does not consume an existing HTTP retry budget", async () => {
  const box = new Outbox(async () => null, async () => {}, async () => { throw Object.assign(new Error("timeout"), { name: "AbortError" }); });
  await box.add({ ...message("a"), attempts: 4 });
  for (let i = 0; i < 8; i++) await box.flush();
  assert.equal(box.items[0]?.attempts, 4); assert.equal(box.items[0]?.error, undefined);
});
