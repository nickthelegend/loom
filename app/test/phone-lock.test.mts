import assert from "node:assert/strict";
import { test } from "node:test";
import { PhoneLock } from "../src/phone-lock-model.ts";
for (const [activity, seconds, prompts] of [["inactive", 31, 1], ["background", 10, 1], ["background", 31, 2]] as const) {
  test(`${activity} for ${seconds}s requires ${prompts} total unlock prompts`, async () => {
    let now = 0, calls = 0;
    const lock = new PhoneLock(async () => true, async () => {}, async () => true, async () => { calls++; return calls === 1; }, () => {}, () => now);
    await lock.start(); assert.equal(lock.state.locked, false);
    lock.activity(activity); now += seconds * 1000; lock.activity("active");
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(calls, prompts); assert.equal(lock.state.locked, prompts === 2);
    if (prompts === 2) assert.equal(lock.state.error, "");
  });
}
test("a cancelled unlock is not re-prompted by an inactive/active transition", async () => {
  let calls = 0;
  const lock = new PhoneLock(async () => true, async () => {}, async () => true, async () => { calls++; return false; }, () => {});
  await lock.start(); lock.activity("inactive"); lock.activity("active");
  assert.equal(calls, 1); assert.equal(lock.state.error, "");
});

for (const resultBeforeActive of [true, false]) {
  test(`legacy Android credential activity succeeds with result ${resultBeforeActive ? "before" : "after"} active`, async () => {
    let answer!: (ok: boolean) => void, calls = 0;
    const lock = new PhoneLock(async () => true, async () => {}, async () => true, () => { calls++; return new Promise(resolve => { answer = resolve; }); }, () => {}, Date.now, true);
    const start = lock.start(); await new Promise<void>(resolve => setImmediate(resolve));
    lock.activity("background"); assert.equal(lock.state.covered, true);
    if (resultBeforeActive) { answer(true); await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(lock.state.locked, true); }
    lock.activity("active"); if (!resultBeforeActive) answer(true);
    await start; assert.equal(lock.state.locked, false); assert.equal(lock.state.covered, false); assert.equal(calls, 1);
  });
}
for (const resultBeforeActive of [true, false]) {
  test(`legacy Android credential cancellation ${resultBeforeActive ? "before" : "after"} active stays locked without a new prompt`, async () => {
    let answer!: (ok: boolean) => void, calls = 0;
    const lock = new PhoneLock(async () => true, async () => {}, async () => true, () => { calls++; return new Promise(resolve => { answer = resolve; }); }, () => {}, Date.now, true);
    const start = lock.start(); await new Promise<void>(resolve => setImmediate(resolve));
    lock.activity("background");
    if (resultBeforeActive) { answer(false); await start; }
    lock.activity("active"); if (!resultBeforeActive) answer(false); await start;
    assert.equal(lock.state.locked, true); assert.equal(lock.state.error, ""); assert.equal(calls, 1);
  });
}
test("covers every inactive/background transition and expires grace atomically before uncovering", async () => {
  let now = 0, calls = 0;
  const states: Array<{ locked: boolean; covered: boolean }> = [];
  const lock = new PhoneLock(async () => true, async () => {}, async () => true, async () => ++calls === 1, state => { states.push(state); }, () => now);
  await lock.start();
  lock.activity("inactive"); assert.equal(lock.state.covered, true); assert.equal(lock.state.locked, false);
  lock.activity("active"); assert.equal(lock.state.covered, false); assert.equal(calls, 1);
  lock.activity("background"); assert.equal(lock.state.covered, true);
  now = 10_000; lock.activity("active"); assert.equal(lock.state.covered, false); assert.equal(lock.state.locked, false); assert.equal(calls, 1);
  lock.activity("background"); states.length = 0; now += 31_000; lock.activity("active");
  assert.deepEqual(states[0] && { covered: states[0].covered, locked: states[0].locked }, { covered: false, locked: true });
  await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(calls, 2);
});
test("the privacy cover is not enabled when phone lock is off", async () => {
  const lock = new PhoneLock(async () => false, async () => {}, async () => true, async () => true, () => {});
  await lock.start(); lock.activity("background"); assert.equal(lock.state.covered, false);
});
