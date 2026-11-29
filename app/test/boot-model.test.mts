import assert from "node:assert/strict";
import { test } from "node:test";
import { restoreLocation } from "../src/boot-model.ts";
test("restoration times out and ignores the late answer", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let answer!: (value: string) => void;
  const pending = restoreLocation(() => new Promise<string>(resolve => { answer = resolve; }), 4000);
  await Promise.resolve(); t.mock.timers.tick(4000);
  assert.equal(await pending, null); answer("late project"); assert.equal(await pending, null);
});
test("restoration returns a prompt answer or null for a removed project", async () => {
  assert.equal(await restoreLocation(async () => "cached", 4000), "cached");
  assert.equal(await restoreLocation(async () => { throw new Error("removed"); }, 4000), null);
});
