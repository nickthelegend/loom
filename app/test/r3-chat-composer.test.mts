import assert from "node:assert/strict";
import { it } from "node:test";
import { DraftSession, firstUnread, variables, fillVariables } from "../src/chat-composer-model.ts";

it("serializes draft revisions and does not replace typing with a late load", async () => {
  let release!: (d: { draft: string; revision: number }) => void;
  const loaded: string[] = [], written: Array<{ draft: string; revision: number }> = [], errors: unknown[] = [];
  const session = new DraftSession(() => new Promise(resolve => { release = resolve; }), async d => {
    written.push(d); return { draft: d.draft, revision: d.revision + 1 };
  }, t => loaded.push(t), e => errors.push(e));
  const first = session.save("typing"), last = session.save("typing more");
  release({ draft: "old draft", revision: 8 }); await first; await last;
  assert.deepEqual(loaded, []); assert.deepEqual(written, [{ draft: "typing more", revision: 8 }]); assert.deepEqual(errors, []);
});
it("restores a daemon draft and retries writes after a conflict", async () => {
  const loaded: string[] = [], errors: unknown[] = []; let writes = 0;
  const session = new DraftSession(async () => ({ draft: "desktop", revision: 2 }), async () => { writes++; throw new Error("conflict"); }, t => loaded.push(t), e => errors.push(e));
  await new Promise(resolve => setTimeout(resolve, 0));
  await session.save("phone"); await session.save("phone later");
  assert.deepEqual(loaded, ["desktop"]); assert.equal(writes, 2); assert.equal(errors.length, 2);
});
it("finds the first unread reply, excluding tools, reasoning and first visits", () => {
  const events = [
    { id: 2, kind: "message", payload: { author: "user" } },
    { id: 3, kind: "tool_call", agentId: "echo", payload: {} },
    { id: 4, kind: "message", agentId: "echo", payload: { reasoning: true } },
    { id: 5, kind: "message", agentId: "echo", payload: { text: "reply" } },
  ];
  assert.equal(firstUnread(events, 2), 5); assert.equal(firstUnread(events), null); assert.equal(firstUnread(events, 5), null);
});
it("fills repeated named template variables literally", () => {
  assert.deepEqual(variables("{{ file }} {{file}} {{topic-name}}"), ["file", "topic-name"]);
  assert.equal(fillVariables("{{ file }} {{file}}", { file: "$& <b>" }), "$& <b> $& <b>");
  assert.equal(fillVariables("{{toString}}", {}), "");
});
it("debounces twenty quick edits for 500ms and writes only the latest draft", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const writes: string[] = [];
  const session = new DraftSession(async () => ({ draft: "", revision: 0 }), async d => { writes.push(d.draft); return { ...d, revision: d.revision + 1 }; }, () => {}, () => {});
  const edits = Array.from({ length: 20 }, (_, i) => session.save(`edit ${i}`));
  t.mock.timers.tick(499); await Promise.resolve(); assert.equal(writes.length, 0);
  t.mock.timers.tick(1); await Promise.all(edits); assert.deepEqual(writes, ["edit 19"]);
});
it("retries a failed write on the next edit with a refreshed revision", async () => {
  let reads = 0, calls = 0;
  const written: Array<{ draft: string; revision: number }> = [];
  const session = new DraftSession(async () => ({ draft: "desktop", revision: ++reads }), async d => {
    written.push(d); if (++calls === 1) throw new Error("offline"); return { ...d, revision: d.revision + 1 };
  }, () => {}, () => {});
  const first = session.save("first"); await session.flush(); await first;
  const second = session.save("second"); await session.flush(); await second;
  assert.deepEqual(written, [{ draft: "first", revision: 1 }, { draft: "second", revision: 2 }]);
});
