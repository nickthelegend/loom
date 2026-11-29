import assert from "node:assert/strict";
import { test } from "node:test";
import { DraftSession, recoveryDraft, draftSyncError } from "../src/chat-composer-model.ts";
test("restores the local per-chat copy when the computer read fails", async () => {
  let loaded!: (text: string) => void;
  const restored = new Promise<string>(resolve => { loaded = resolve; });
  new DraftSession(async () => { throw new Error("offline"); }, async d => d, loaded, () => {}, { read: async () => "local draft", write: async () => {} });
  assert.equal(await restored, "local draft");
});
test("local saves remain ordered while typing and never replace newer text with a late read", async () => {
  let read!: (value: { draft: string; revision: number }) => void;
  const local: string[] = [], loaded: string[] = [];
  const session = new DraftSession(() => new Promise(resolve => { read = resolve; }), async d => ({ ...d, revision: d.revision + 1 }), t => loaded.push(t), () => {},
    { read: async () => "old", write: async text => { local.push(text); } });
  const first = session.save("a"), last = session.save("ab");
  read({ draft: "daemon", revision: 5 }); await session.flush(); await Promise.all([first, last]);
  assert.deepEqual(local, ["ab"]); assert.deepEqual(loaded, []);
});
test("a slow in-flight write keeps only the newest pending edit", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let release!: () => void, started!: () => void;
  const firstStarted = new Promise<void>(resolve => { started = resolve; });
  const writes: string[] = [];
  const session = new DraftSession(async () => ({ draft: "", revision: 0 }), async d => {
    writes.push(d.draft);
    if (writes.length === 1) { started(); await new Promise<void>(resolve => { release = resolve; }); }
    return { ...d, revision: d.revision + 1 };
  }, () => {}, () => {});
  const saves = [session.save("first")]; t.mock.timers.tick(500); await firstStarted;
  for (let i = 0; i < 20; i++) { saves.push(session.save(`pending ${i}`)); t.mock.timers.tick(500); }
  assert.deepEqual(writes, ["first"]); release(); await Promise.all(saves);
  assert.deepEqual(writes, ["first", "pending 19"]);
});

test("debounces long local recovery drafts for 500ms and removes the key after send clears text", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const disk = new Map<string, string>(), writes: string[] = [];
  const local = recoveryDraft({ getItem: async k => disk.get(k) ?? null, setItem: async (k, v) => { disk.set(k, v); writes.push(v); }, removeItem: async k => { disk.delete(k); } }, "chat-a");
  const session = new DraftSession(async () => { throw new Error("offline"); }, async d => d, () => {}, () => {}, local);
  const long = "draft 🧶".repeat(2000);
  for (let i = 0; i < 20; i++) void session.save(long + i);
  t.mock.timers.tick(499); await Promise.resolve(); assert.equal(writes.length, 0);
  t.mock.timers.tick(1); await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(writes, [long + 19]); assert.equal(await local.read(), long + 19);
  void session.save(""); await session.flush(); assert.equal(await local.read(), null);
  assert.equal(disk.size, 0);
});
test("local recovery persists while the initial computer read is still pending", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const writes: string[] = [];
  const session = new DraftSession(() => new Promise(() => {}), async d => d, () => {}, () => {}, { read: async () => null, write: async t => { writes.push(t); } });
  void session.save("keep this"); t.mock.timers.tick(500);
  await new Promise<void>(resolve => setImmediate(resolve)); assert.deepEqual(writes, ["keep this"]);
});
test("offline draft sync stays quiet; HTTP and unexpected answers show a quiet state that clears after success", async () => {
  assert.equal(draftSyncError(new TypeError("Network request failed")), null);
  assert.equal(draftSyncError(new Error("timed out after 4s")), null);
  for (const status of [400, 403, 409, 500]) assert.equal(draftSyncError({ status }), "Draft not saved to the computer");
  assert.equal(draftSyncError({ unexpectedAnswer: true }), "Draft not saved to the computer");
  let error: string | null = null, attempts = 0;
  const session = new DraftSession(async () => ({ draft: "", revision: 0 }), async d => {
    if (++attempts === 1) throw Object.assign(new Error("bad revision"), { status: 409 }); return d;
  }, () => {}, e => { error = draftSyncError(e); }, undefined, () => { error = null; });
  void session.save("one"); await session.flush(); assert.equal(error, "Draft not saved to the computer");
  void session.save("two"); await session.flush(); assert.equal(error, null);
});
test("after a conflict, the next phone edit wins over desktop text using its latest revision", async () => {
  let reads = 0;
  const writes: Array<{ draft: string; revision: number }> = [], loaded: string[] = [];
  const session = new DraftSession(async () => ({ draft: ++reads === 1 ? "desktop before" : "desktop changed", revision: reads === 1 ? 3 : 8 }), async d => {
    writes.push(d); if (writes.length === 1) throw Object.assign(new Error("conflict"), { status: 409 }); return { ...d, revision: 9 };
  }, text => loaded.push(text), () => {});
  await new Promise<void>(resolve => setImmediate(resolve));
  void session.save("phone first"); await session.flush();
  void session.save("phone edited again"); await session.flush();
  assert.deepEqual(loaded, ["desktop before"]);
  assert.deepEqual(writes, [{ draft: "phone first", revision: 3 }, { draft: "phone edited again", revision: 8 }]);
});
