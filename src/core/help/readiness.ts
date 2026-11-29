import fs from "node:fs";
import path from "node:path";
import { projectGit } from "../project-creation.js";

function read(dir: string, file: string): string {
  const p = path.join(dir, file);
  const stat = fs.lstatSync(p, { throwIfNoEntry: false });
  return stat?.isFile() && stat.size < 1_000_000 ? fs.readFileSync(p, "utf8") : "";
}
export function detectStack(dir: string) {
  let pkg: { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } = {};
  try { pkg = JSON.parse(read(dir, "package.json")); } catch { /* A malformed manifest is reported as a missing test command. */ }
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const python = Boolean(read(dir, "pyproject.toml") || read(dir, "requirements.txt") || fs.existsSync(path.join(dir, "main.py")));
  const has = (file: string) => fs.existsSync(path.join(dir, file));
  const native = has("go.mod") ? ["Go", "go test ./..."] : has("Cargo.toml") ? ["Rust", "cargo test"]
    : has("Gemfile") ? ["Ruby", has("spec") || /rspec/.test(read(dir, "Gemfile")) ? "bundle exec rspec" : "bundle exec rake test"]
    : has("pom.xml") ? ["Java", "mvn test"] : has("build.gradle") || has("build.gradle.kts") ? ["Java / Gradle", "gradle test"]
    : has("deno.json") || has("deno.jsonc") ? ["Deno", "deno test"]
    : has("composer.json") ? ["PHP", /"test"\s*:/.test(read(dir, "composer.json")) ? "composer test" : has("phpunit.xml") || has("phpunit.xml.dist") ? "vendor/bin/phpunit" : null]
    : /^test\s*:/m.test(read(dir, "Makefile")) ? ["Make", "make test"] : null;
  const stack = deps.expo ? "Expo / React Native" : deps.next ? "Next.js" : deps.react ? "React" : python ? "Python" : native?.[0] ?? (read(dir, "tsconfig.json") ? "TypeScript" : has("index.html") ? "static site" : read(dir, "package.json") ? "Node.js" : "");
  const testCommand = typeof pkg?.scripts?.test === "string" && pkg.scripts.test.trim() && !/no test specified/i.test(pkg.scripts.test) ? "npm test" : native?.[1] ?? (python && (has("tests") || has("test_main.py")) ? "python -m unittest discover" : null);
  return { stack, testCommand };
}

function repoSize(dir: string) {
  let bytes = 0, files = 0, truncated = false;
  const walk = (folder: string, depth: number) => {
    if (depth > 30 || files > 20_000) { truncated = true; return; }
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if ([".git", ".loom", "node_modules", ".venv", "venv"].includes(entry.name)) continue;
      if (files > 20_000) { truncated = true; return; }
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full, depth + 1);
      else if (entry.isFile()) { files++; bytes += fs.statSync(full).size; }
    }
  };
  walk(dir, 0);
  return { bytes, files, truncated };
}
export async function projectReadiness(dir: string, fix = false) {
  const { stack, testCommand } = detectStack(dir);
  const applied: string[] = [];
  const instruction = ["AGENTS.md", "CLAUDE.md", "GEMINI.md"].find(f => read(dir, f).trim());
  const draft = `# Agent instructions\n\n## Project\n${stack ? `This is a ${stack} project. ` : ""}Read the existing code before changing it.\n\n## Verification\n${testCommand ? `Run \`${testCommand}\` after changes.` : "Document and run the project's test command before submitting changes."}\n\n## Working agreements\nKeep changes focused. Do not commit secrets. Explain what changed and what you tested.\n`;
  const ignorePath = path.join(dir, ".gitignore");
  const ignore = read(dir, ".gitignore");
  const legacy = /^(?:\/)?\.loom\/?[ \t]*$/m.test(ignore);
  const current = /^(?:\/)?\.loom\/\*[ \t]*$/m.test(ignore) && /^!\/?\.loom\/shared\/[ \t]*$/m.test(ignore);
  const ignored = legacy || current;
  const ignoreStat = fs.lstatSync(ignorePath, { throwIfNoEntry: false });
  if (fix && (!current || legacy) && ignoreStat && (!ignoreStat.isFile() || ignoreStat.nlink !== 1 || ignoreStat.size >= 1_000_000)) {
    throw new Error(".gitignore must be a regular file smaller than 1 MB with no hard links");
  }
  if (fix && !instruction && !fs.existsSync(path.join(dir, "AGENTS.md"))) {
    fs.writeFileSync(path.join(dir, "AGENTS.md"), draft, { flag: "wx" }); applied.push("Drafted AGENTS.md; review it for project-specific instructions.");
  }
  if (fix && (!current || legacy)) {
    const flags = fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW ?? 0) | (ignoreStat ? 0 : fs.constants.O_CREAT | fs.constants.O_EXCL);
    const fd = fs.openSync(ignorePath, flags, 0o644);
    try {
      const before = ignore.replace(/^(?:# Loom's local state[^\r\n]*\r?\n)?(?:\/)?\.loom\/?[ \t]*(?:\r?\n|$)/gm, "");
      const next = `${before}${before && !before.endsWith("\n") ? "\n" : ""}${current ? "" : ".loom/*\n!.loom/shared/\n"}`;
      fs.writeFileSync(fd, next); fs.ftruncateSync(fd, Buffer.byteLength(next));
    } finally { fs.closeSync(fd); }
    applied.push("Added the Loom ignore rule; .loom/shared/ can be committed.");
  }
  const git = await (async () => {
    try {
      await projectGit(["rev-parse", "--verify", "HEAD"], dir);
      const status = await projectGit(["status", "--porcelain=v1", "-z", "--untracked-files=normal"], dir);
      // Renames carry a second NUL-delimited path, which isn't a second changed file.
      const entries = status.split("\0").filter(Boolean); let count = 0;
      for (let i = 0; i < entries.length; i++) { count++; if (/^[RC]|^.[RC]/.test(entries[i]!)) i++; }
      return { ok: true, detail: "Git repository has a commit.", note: count ? `${count} uncommitted change${count === 1 ? "" : "s"}` : undefined };
    } catch { return { ok: false, detail: "Initialize Git and make a first commit.", note: undefined }; }
  })();
  const size = repoSize(dir);
  const instructionsOk = Boolean(instruction || applied.some(s => s.startsWith("Drafted")));
  const ignoreOk = ignored || applied.some(s => s.startsWith("Added"));
  const bytes = size.bytes < 1000 ? `${size.bytes} B` : size.bytes < 1_000_000 ? `${(size.bytes / 1000).toFixed(1)} KB` : `${(size.bytes / 1_000_000).toFixed(1)} MB`;
  const checks = [
    { id: "tests", label: "Tests", ok: Boolean(testCommand), detail: testCommand ? `Run \`${testCommand}\`.` : "No test command found; add tests and document how to run them.", fix: null },
    { id: "instructions", label: "Agent instructions", ok: instructionsOk, detail: instructionsOk ? `${instruction ?? "AGENTS.md"} provides agent instructions.` : "No agent instructions found.", fix: !instructionsOk ? "Draft AGENTS.md" : null },
    { id: "git", label: "Git", ok: git.ok, detail: git.detail, note: git.note, fix: null },
    { id: "ignore", label: "Ignore rule", ok: ignoreOk, detail: ignoreOk ? ".loom/ is ignored." : ".loom/ isn't in .gitignore.", fix: (!current || legacy) && !applied.some(s => s.startsWith("Added")) ? "Add the Loom ignore rule" : null },
    { id: "size", label: "Size", ok: !size.truncated && size.bytes < 100_000_000, detail: `${bytes} in ${size.files} files${size.truncated ? "; scan limit reached" : ""}.`, fix: null },
  ];
  return { score: checks.filter(c => c.ok).length * 20, stack, testCommand, checks, draft, applied };
}
export async function starterPrompts(dir: string) {
  const { stack, testCommand } = detectStack(dir);
  const changed = await projectGit(["status", "--porcelain"], dir).then(Boolean).catch(() => false);
  return { stack, prompts: [
    { id: "explain", text: `Explain this${stack ? ` ${stack}` : ""} project's architecture and where to make a small first change.` },
    { id: "tests", text: testCommand ? `Run ${testCommand}, explain any failures and propose a focused fix.` : `Set up a small, useful test suite for this${stack ? ` ${stack}` : ""} project.` },
    { id: "review", text: changed ? "Review my uncommitted changes for bugs and missing tests. Do not edit files." : "Review this project's main entry point for bugs. Do not edit files." },
    { id: "plan", text: `Make a plan for one small improvement to this${stack ? ` ${stack}` : ""} project, with acceptance checks.` },
    { id: "instructions", text: "Read the project and suggest accurate AGENTS.md instructions, including build and test commands." },
  ] };
}
