import { expect, it } from "vitest";
import type { Command } from "commander";
import { r4Program } from "./cli-r4-helpers.js";
it("describes every r4 command and option", () => {
  const walk = (command: Command) => {
    expect(command.description(), command.name()).not.toBe("");
    for (const option of command.options) expect(option.description, `${command.name()} ${option.flags}`).not.toBe("");
    for (const child of command.commands) walk(child);
  };
  for (const command of r4Program().commands) walk(command);
});
it("uses descriptions written for each action, including retry timing", () => {
  const p = r4Program();
  const find = (...names: string[]) => names.reduce((c, name) => c.commands.find(child => child.name() === name)!, p);
  expect(find("api").options.find(o => o.long === "--json")!.description).toContain("always compact JSON");
  expect(find("profiles", "save").description()).toBe("save a profile from flags, or copy an agent with --agent");
  expect(find("alerts", "add").description()).toContain('finish_rate < 70% over 20 turns');
  expect(find("hooks", "test").description()).toBe("run a hook once with a sample event");
  expect(find("shared", "recipes", "run").description()).toBe("start an Orchestra run from a shared recipe");
  expect(find("agents:limit").options.find(o => o.long === "--retry-wait")!.description).toBe("seconds between retry attempts");
});
