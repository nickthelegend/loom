import fs from "node:fs";
import { expect, it } from "vitest";
import { VERSION } from "../src/version.js";
import { helpGuides, whatsNew } from "../src/core/help/catalog.js";

const read = (file: string) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

it("ships the same version across CLI, desktop, phone and lockfiles", () => {
  for (const prefix of ["", "desktop/", "app/"]) {
    expect(JSON.parse(read(`${prefix}package.json`)).version).toBe(VERSION);
    const lock = JSON.parse(read(`${prefix}package-lock.json`));
    expect(lock.version).toBe(VERSION);
    expect(lock.packages[""].version).toBe(VERSION);
  }
  expect(JSON.parse(read("app/app.json")).expo.version).toBe(VERSION);
});

it("ships eight curated highlights with bundled help targets for the installed release", () => {
  const changelog = read("CHANGELOG.md").replace(/\r\n/g, "\n"); // a Windows checkout has CRLF
  const section = changelog.split(/^## /m).find(s => s.startsWith(`[${VERSION}]`));
  expect(section).toBeDefined();
  const highlights = section!.split("### Highlights\n")[1]?.split(/^### /m)[0]
    .split("\n").filter(line => line.startsWith("- ")).map(line => line.slice(2));
  expect(highlights).toHaveLength(8);
  const release = whatsNew();
  expect(release.version).toBe(VERSION);
  expect(release.highlights.map(h => h.text)).toEqual(highlights);
  const topics = helpGuides().map(g => g.id);
  for (const highlight of release.highlights) expect(topics).toContain(highlight.topic);
  expect(read(`docs/release-notes/v${VERSION}.md`)).toContain("**Upgrade notes**");
  expect(changelog).toContain(`[Unreleased]: https://github.com/nickthelegend/loom/compare/v${VERSION}...HEAD`);
});
