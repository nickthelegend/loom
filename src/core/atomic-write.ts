import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { logbook } from "./logbook.js";

const warned = new Map<string, string>();
const retryable = new Set(["EPERM", "EBUSY", "EACCES"]);
const backoff = new Int32Array(new SharedArrayBuffer(4));

function target(file: string): string {
  return fs.existsSync(file) ? fs.realpathSync(file) : path.resolve(file);
}

/** Replace only after the complete new contents have reached disk. */
export function writeFileAtomic(file: string, text: string, mode?: number): void {
  const json = file.endsWith(".json");
  file = target(file); // Preserve symlinked dotfiles by replacing their target.
  // Check on every JSON save, including direct setters that never read first.
  if (json && fs.existsSync(file)) {
    const contents = fs.readFileSync(file, "utf8");
    let damaged = false;
    try { JSON.parse(contents); } catch { damaged = true; }
    if (damaged && !preserveCorrupt(file)) throw new Error(`Could not preserve damaged state: ${file}`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  let fd: number | undefined;
  try {
    const permissions = mode ?? (fs.existsSync(file) ? fs.statSync(file).mode & 0o777 : 0o666);
    fd = fs.openSync(temporary, "wx", permissions);
    fs.writeFileSync(fd, text, "utf8");
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    for (let attempt = 0; ; attempt++) {
      try { fs.renameSync(temporary, file); break; }
      catch (error) {
        if (!retryable.has((error as NodeJS.ErrnoException).code ?? "")) throw error;
        if (attempt === 5) {
          // Some Windows file watchers never release the destination for rename.
          fs.copyFileSync(temporary, file);
          fs.unlinkSync(temporary);
          break;
        }
        Atomics.wait(backoff, 0, 0, Math.min(10 * 2 ** attempt, 80));
      }
    }
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

/** Reads stay available on a full disk; saves must first preserve damaged data. */
export function preserveCorrupt(file: string): boolean {
  let fingerprint = "unreadable";
  try {
    file = target(file);
    fingerprint = createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 8);
    const backup = `${file}.corrupt-${fingerprint}`;
    try { fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    // Keep the current content and the two most recently preserved versions.
    const prefix = `${path.basename(file)}.corrupt-`;
    const older = fs.readdirSync(path.dirname(file)).filter(name => name.startsWith(prefix))
      .map(name => path.join(path.dirname(file), name)).filter(name => name !== backup)
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    const kept = new Set([fingerprint]);
    for (const previous of older) {
      const hash = createHash("sha256").update(fs.readFileSync(previous)).digest("hex").slice(0, 8);
      if (kept.has(hash) || kept.size >= 3) fs.unlinkSync(previous);
      else kept.add(hash);
    }
    warnOnce(file, fingerprint, `${path.basename(file)} is damaged — a .corrupt copy was saved beside it; restore that copy to recover your settings`);
    return true;
  } catch (error) {
    warnOnce(file, fingerprint, `${path.basename(file)} is damaged — could not save a .corrupt copy; using defaults and blocking saves until it can be preserved`, error);
    return false;
  }
}

function warnOnce(file: string, fingerprint: string, message: string, error?: unknown): void {
  if (warned.get(file) === fingerprint) return;
  // Bound diagnostics bookkeeping, too, for daemons that visit many projects.
  if (warned.size >= 1000) warned.delete(warned.keys().next().value!);
  warned.set(file, fingerprint);
  logbook.warn("config", message, `${file}${error ? `\n${String(error)}` : ""}`);
}

export function readJsonFile(file: string): unknown {
  const text = fs.readFileSync(file, "utf8");
  try { return JSON.parse(text); }
  catch (error) {
    preserveCorrupt(file);
    throw error; // Store readers catch parse errors and supply their defaults.
  }
}
