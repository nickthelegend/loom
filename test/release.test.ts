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

it("ships curated JSON highlights with bundled help targets for the installed release", () => {
  const changelog = read("CHANGELOG.md").replace(/\r\n/g, "\n");
  const curated = JSON.parse(read(`docs/whatsnew/${VERSION}.json`));
  expect(curated.length).toBeGreaterThanOrEqual(4);
  expect(curated.length).toBeLessThanOrEqual(8);
  const release = whatsNew();
  expect(release.version).toBe(VERSION);
  expect(release.highlights.map(({ title, body, show, guide }) => ({ title, body, show, guide }))).toEqual(curated);
  const topics = helpGuides().map(g => g.id);
  for (const highlight of release.highlights) {
    expect(highlight.show.web).not.toBe("release-notes");
    expect(topics).toContain(highlight.guide);
  }
  expect(read(`docs/release-notes/v${VERSION}.md`)).toContain("**Upgrade notes**");
  expect(changelog).toContain(`[Unreleased]: https://github.com/nickthelegend/loom/compare/v${VERSION}...HEAD`);
});
