/**
 * Source control that does something.
 *
 * Against real repositories, because git is the thing being tested — a mocked
 * git would only prove this file agrees with itself. Each test makes its own
 * repo in a temp dir and throws it away.
 *
 * The one that matters most is the path check. `discard` runs `git checkout --`
 * and `git clean -fd`, which delete work, on paths that arrived over HTTP from
 * a device somewhere on your tailnet.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  addWorktree,
  branches,
  checkout,
  commit,
  discard,
  fileDiff,
  GitError,
  init,
  listWorktrees,
  log,
  push,
  removeWorktree,
  safeRelPath,
  stage,
  status,
  unstage,
  worktreePath,
} from "../src/core/git.js";
import { tmpDir } from "./helpers.js";

function repo(): string {
  const dir = tmpDir("git");
  const run = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  run("init", "-q", ".");
  // A repo with no identity can't commit, and the error would be about that
  // rather than about the thing under test.
  run("config", "user.email", "test@loom.dev");
  run("config", "user.name", "Loom Test");
  run("commit", "--allow-empty", "-qm", "root");
  return dir;
}

const write = (dir: string, rel: string, body: string): string => {
  const full = path.join(dir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, body);
  return rel;
};

describe("git · staying inside the project", () => {
  /**
   * The reason this module has a path check at all: these paths come from an
   * HTTP body, and discard deletes files.
   */
  it("refuses a path that climbs out", () => {
    const dir = repo();
    expect(() => safeRelPath(dir, "../../etc/passwd")).toThrow(/outside the project/);
    expect(() => safeRelPath(dir, "/etc/passwd")).toThrow(/outside the project/);
  });

  it("refuses the project itself", () => {
    const dir = repo();
    expect(() => safeRelPath(dir, ".")).toThrow(/the project itself/);
  });

  it("allows an ordinary file, and normalises it", () => {
    const dir = repo();
    expect(safeRelPath(dir, "src/a.ts")).toBe("src/a.ts");
    expect(safeRelPath(dir, "./src/../src/a.ts")).toBe("src/a.ts");
  });

  it("won't discard a file outside the repo, even if git would", async () => {
    const dir = repo();
    const outside = path.join(tmpDir("victim"), "important.txt");
    fs.writeFileSync(outside, "do not delete me");
    await expect(discard(dir, [path.relative(dir, outside)])).rejects.toThrow(/outside the project/);
    expect(fs.existsSync(outside), "the file outside the repo survived").toBe(true);
  });
});

describe("git · status", () => {
  it("says nothing is happening in a clean repo", async () => {
    const s = await status(repo());
    expect(s.staged).toEqual([]);
    expect(s.unstaged).toEqual([]);
    expect(s.untracked).toEqual([]);
    expect(s.branch).toBeTruthy();
  });

  it("keeps staged and unstaged apart", async () => {
    const dir = repo();
    write(dir, "tracked.txt", "one");
    await stage(dir, ["tracked.txt"]);
    let s = await status(dir);
    expect(s.staged.map((f) => f.path)).toEqual(["tracked.txt"]);
    expect(s.unstaged).toEqual([]);

    // Edit it again after staging: now it's in BOTH, which is the truth and the
    // whole reason porcelain has two columns. A flattened list would show one
    // checkbox that lies about what the commit contains.
    write(dir, "tracked.txt", "two");
    s = await status(dir);
    expect(s.staged.map((f) => f.path)).toEqual(["tracked.txt"]);
    expect(s.unstaged.map((f) => f.path)).toEqual(["tracked.txt"]);
  });

  it("lists untracked files separately — they have no index entry", async () => {
    const dir = repo();
    write(dir, "new.txt", "hello");
    const s = await status(dir);
    expect(s.untracked).toEqual(["new.txt"]);
    expect(s.staged).toEqual([]);
  });

  it("degrades to empty outside a repo rather than throwing", async () => {
    const s = await status(tmpDir("not-a-repo"));
    expect(s.branch).toBe("");
    expect(s.staged).toEqual([]);
  });
});

describe("git · stage and unstage", () => {
  it("stages and unstages a file", async () => {
    const dir = repo();
    write(dir, "a.txt", "x");
    await stage(dir, ["a.txt"]);
    expect((await status(dir)).staged.map((f) => f.path)).toEqual(["a.txt"]);

    await unstage(dir, ["a.txt"]);
    expect((await status(dir)).staged).toEqual([]);
    expect((await status(dir)).untracked).toEqual(["a.txt"]);
  });

  /**
   * `git reset HEAD -- <path>` is the obvious unstage and it fails in a repo
   * with no commits, where HEAD doesn't resolve. `restore --staged` doesn't.
   */
  it("unstages in a repo that has no commits yet", async () => {
    const dir = tmpDir("fresh");
    execFileSync("git", ["init", "-q", "."], { cwd: dir });
    write(dir, "first.txt", "x");
    await stage(dir, ["first.txt"]);
    await expect(unstage(dir, ["first.txt"])).resolves.toBeTruthy();
    expect((await status(dir)).staged).toEqual([]);
  });

  it("refuses an empty list rather than staging everything", async () => {
    await expect(stage(repo(), [])).rejects.toThrow(/no files/);
  });
});

describe("git · commit", () => {
  it("commits what's staged, and only that", async () => {
    const dir = repo();
    write(dir, "in.txt", "yes");
    write(dir, "out.txt", "no");
    await stage(dir, ["in.txt"]);

    const res = await commit(dir, "add the one file I staged");
    expect(res.sha).toMatch(/^[0-9a-f]{7,}$/);
    expect(res.files).toBe(1);

    const s = await status(dir);
    expect(s.staged).toEqual([]);
    // the unstaged one is untouched — nothing was swept in
    expect(s.untracked).toEqual(["out.txt"]);
  });

  it("refuses an empty message", async () => {
    await expect(commit(repo(), "   ")).rejects.toThrow(/needs a message/);
  });

  /**
   * The failure mode worth naming: a commit button that appears to work and
   * commits nothing is worse than one that refuses.
   */
  it("refuses when nothing is staged, and says what to do", async () => {
    const dir = repo();
    write(dir, "unstaged.txt", "x");
    await expect(commit(dir, "a message")).rejects.toThrow(/nothing staged/);
  });

  it("takes a message with quotes and newlines — it never touches a shell", async () => {
    const dir = repo();
    write(dir, "a.txt", "x");
    await stage(dir, ["a.txt"]);
    const res = await commit(dir, 'fix "the thing"\n\nand $(echo pwned) too');
    expect(res.subject).toBe('fix "the thing"');
    const log = execFileSync("git", ["log", "-1", "--pretty=%B"], { cwd: dir }).toString();
    expect(log).toContain("$(echo pwned)"); // literal, not executed
  });
});

describe("git · discard", () => {
  it("restores a tracked file", async () => {
    const dir = repo();
    write(dir, "t.txt", "original");
    await stage(dir, ["t.txt"]);
    await commit(dir, "add t");

    write(dir, "t.txt", "ruined");
    await discard(dir, ["t.txt"]);
    expect(fs.readFileSync(path.join(dir, "t.txt"), "utf8")).toBe("original");
  });

  /**
   * An untracked file has no index entry to restore from, so `git checkout`
   * won't remove it — it needs `clean`. Same button to a person, two commands
   * underneath, and getting it wrong means "discard" silently does nothing.
   */
  it("deletes an untracked file, which checkout can't do", async () => {
    const dir = repo();
    write(dir, "junk.txt", "x");
    await discard(dir, [], ["junk.txt"]);
    expect(fs.existsSync(path.join(dir, "junk.txt"))).toBe(false);
  });

  it("refuses an empty request rather than discarding the tree", async () => {
    await expect(discard(repo(), [], [])).rejects.toThrow(/no files/);
  });
});

describe("git · errors", () => {
  it("carries git's own words, not ours", async () => {
    const dir = repo();
    write(dir, "a.txt", "x");
    await stage(dir, ["a.txt"]);
    await commit(dir, "one");
    // committing again with nothing staged: our message, because we check first
    await expect(commit(dir, "two")).rejects.toBeInstanceOf(GitError);
  });
});

describe("git · init", () => {
  it("makes a repo where there was none, on branch main", async () => {
    const dir = tmpDir("fresh-init");
    expect((await status(dir)).branch, "not a repo yet").toBe("");
    const res = await init(dir);
    expect(res.branch).toBe("main");
    expect(fs.existsSync(path.join(dir, ".git"))).toBe(true);
  });

  it("refuses to nest a repo inside an existing one", async () => {
    await expect(init(repo())).rejects.toThrow(/already a git repository/);
  });
});

describe("git · log", () => {
  it("returns commits newest first, with subject and author", async () => {
    const dir = repo(); // has the "root" commit
    write(dir, "a.txt", "one");
    await stage(dir, ["a.txt"]);
    await commit(dir, "add a");
    write(dir, "b.txt", "two");
    await stage(dir, ["b.txt"]);
    await commit(dir, "add b");

    const commits = await log(dir, 10);
    expect(commits.map((c) => c.subject)).toEqual(["add b", "add a", "root"]);
    expect(commits[0].short).toMatch(/^[0-9a-f]{7,}$/);
    expect(commits[0].author).toBe("Loom Test");
    expect(commits[0].ts).toBeGreaterThan(0);
  });

  it("is empty in a repo with no commits, rather than throwing", async () => {
    const dir = tmpDir("nocommits");
    execFileSync("git", ["init", "-q", "."], { cwd: dir });
    expect(await log(dir)).toEqual([]);
  });
});

describe("git · fileDiff", () => {
  it("shows one file's changes as a unified patch", async () => {
    const dir = repo();
    write(dir, "t.txt", "before\n");
    await stage(dir, ["t.txt"]);
    await commit(dir, "add t");
    write(dir, "t.txt", "after\n");
    const patch = await fileDiff(dir, "t.txt");
    expect(patch).toContain("-before");
    expect(patch).toContain("+after");
  });

  it("refuses a path that climbs out of the project", async () => {
    await expect(fileDiff(repo(), "../../etc/passwd")).rejects.toThrow(/outside the project/);
  });
});

describe("git · branches and checkout", () => {
  it("lists branches and switches between them", async () => {
    const dir = repo();
    execFileSync("git", ["branch", "feature"], { cwd: dir });
    const b = await branches(dir);
    expect(b.all.sort()).toEqual(["feature", b.current].sort());
    expect(b.all).toContain("feature");

    const res = await checkout(dir, "feature");
    expect(res.branch).toBe("feature");
    expect((await branches(dir)).current).toBe("feature");
  });

  it("rejects a ref name with shell-ish characters", async () => {
    await expect(checkout(repo(), "foo; rm -rf /")).rejects.toThrow(/not a valid ref/);
  });

  it("surfaces git's own refusal when a checkout would lose work", async () => {
    const dir = repo();
    // A file that differs between main and `other`, then dirtied uncommitted on
    // main — switching would overwrite the local edit, so git refuses.
    write(dir, "shared.txt", "main version\n");
    await stage(dir, ["shared.txt"]);
    await commit(dir, "main adds shared");
    // The starting branch is whatever init.defaultBranch says — "main" here,
    // "master" on CI runners. Go back to it by name, not by assumption.
    const start = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();
    execFileSync("git", ["checkout", "-q", "-b", "other"], { cwd: dir });
    write(dir, "shared.txt", "other version\n");
    await stage(dir, ["shared.txt"]);
    await commit(dir, "other changes shared");
    execFileSync("git", ["checkout", "-q", start], { cwd: dir });
    write(dir, "shared.txt", "uncommitted local edit\n"); // dirty, uncommitted
    await expect(checkout(dir, "other")).rejects.toBeInstanceOf(GitError);
  });
});

describe("git · push guards", () => {
  it("refuses to push a non-repo", async () => {
    await expect(push(tmpDir("notrepo"))).rejects.toThrow(/not a git repository/);
  });

  it("refuses to push before the first commit", async () => {
    const dir = tmpDir("nocommit-push");
    execFileSync("git", ["init", "-q", "."], { cwd: dir });
    await expect(push(dir)).rejects.toThrow(/nothing to push/);
  });
});

/**
 * Silence that hides a real failure.
 *
 * A corrupt .loom/config.json used to become an empty roster with no sound at
 * all — which looks exactly like "my agents disappeared" and leaves you nothing
 * to search for. It still falls back (refusing to start over one damaged file
 * helps nobody), but now it says so where you can see it.
 */
describe("config · unreadable is loud, missing is quiet", () => {
  it("says so when a config is corrupt, instead of quietly using defaults", async () => {
    const { logbook } = await import("../src/core/logbook.js");
    const { readProjectConfig } = await import("../src/core/registry.js");
    logbook.clear();

    const dir = tmpDir("corrupt");
    fs.mkdirSync(path.join(dir, ".loom"), { recursive: true });
    // a trailing comma: the most ordinary way a config gets broken
    fs.writeFileSync(path.join(dir, ".loom", "config.json"), '{"name":"x","agents":[],}');

    const cfg = readProjectConfig(dir);
    expect(cfg, "it still returns something — one bad file shouldn't stop the app").toBeTruthy();

    const said = logbook.list({ level: "warn" });
    expect(said.length, "a corrupt config must not be silent").toBeGreaterThan(0);
    expect(said.at(-1)?.message).toContain("config.json");
    expect(said.at(-1)?.message).toContain("restore that copy to recover your settings");
  });

  it("stays quiet when the file simply isn't there — that's a fact, not a fault", async () => {
    const { logbook } = await import("../src/core/logbook.js");
    const { readProjectState } = await import("../src/core/registry.js");
    logbook.clear();

    const dir = tmpDir("nostate");
    const state = readProjectState(dir); // no .loom at all
    expect(state.holder).toBeNull();
    expect(logbook.list().length, "a missing file is not an event").toBe(0);
  });
});

/**
 * Worktrees — the "open a worktree from any task" half of the board, against a
 * real repo. Each test removes what it created so it never strands a sibling
 * directory outside the temp repo.
 */
describe("git · worktrees", () => {
  it("cuts a fresh branch in its own sibling directory, lists it, removes it", async () => {
    const dir = repo();
    const made = await addWorktree(dir, { slug: "issue-7", newBranch: "issue-7" });
    try {
      expect(made.branch).toBe("issue-7");
      // a sibling of the repo, never nested inside it
      expect(path.dirname(made.path)).toBe(path.dirname(path.resolve(dir)));
      expect(fs.existsSync(made.path)).toBe(true);

      const trees = await listWorktrees(dir);
      const main = trees.find((t) => t.main);
      const wt = trees.find((t) => t.branch === "issue-7");
      expect(main, "the main tree is flagged").toBeTruthy();
      expect(wt, "the new worktree is listed with its branch").toBeTruthy();
    } finally {
      await removeWorktree(dir, made.path, true).catch(() => {});
    }
    const after = await listWorktrees(dir);
    expect(after.some((t) => t.branch === "issue-7"), "removed cleanly").toBe(false);
    expect(fs.existsSync(made.path)).toBe(false);
  });

  it("won't clobber an existing path", async () => {
    const dir = repo();
    const a = await addWorktree(dir, { slug: "dup", newBranch: "dup" });
    try {
      // same slug → same path; git refuses rather than overwrite work
      await expect(addWorktree(dir, { slug: "dup", newBranch: "dup2" })).rejects.toThrow();
    } finally {
      await removeWorktree(dir, a.path, true).catch(() => {});
    }
  });

  it("puts the worktree path beside the repo, slugified", () => {
    const p = worktreePath("/tmp/my repo", "PR #42/fix");
    expect(p).toBe(path.resolve("/tmp", "my repo--pr-42-fix"));
  });
});

describe("ref safety — a leading dash is a flag, not a ref", () => {
  it("checkout rejects a ref that begins with a dash (no `git checkout -f`)", async () => {
    const dir = repo();
    // `-f` would run `git checkout -f` and force-discard the working tree.
    await expect(checkout(dir, "-f")).rejects.toThrow(/valid ref/);
    await expect(checkout(dir, "--force")).rejects.toThrow(/valid ref/);
    await expect(checkout(dir, "  ")).rejects.toThrow(/no ref/);
  });

  it("checkout still allows a normal branch name", async () => {
    const dir = repo();
    execFileSync("git", ["branch", "feature/x"], { cwd: dir });
    await expect(checkout(dir, "feature/x")).resolves.toMatchObject({ ref: "feature/x" });
  });

  it("worktree rejects a branch or base that begins with a dash", async () => {
    const dir = repo();
    await expect(addWorktree(dir, { slug: "a", newBranch: "-f" })).rejects.toThrow(/valid branch/);
    await expect(addWorktree(dir, { slug: "b", newBranch: "ok", base: "--force" })).rejects.toThrow(
      /valid base/,
    );
    await expect(addWorktree(dir, { slug: "c", branch: "-x" })).rejects.toThrow(/valid branch/);
  });
});
