import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ProjectCreationError } from "./project-creation.js";

const starters: Array<{ name: string; description: string; files: Record<string, string> }> = [];
for (const [name, description] of [
  ["web", "An accessible static site with a content check"],
  ["api", "A JSON API with health and not-found tests"],
  ["library", "An ES module library with a Node test"],
  ["cli", "A command-line tool with argument tests"],
  ["python", "A dependency-free Python module and unit tests"],
]) {
  const dir = fileURLToPath(new URL(`../../templates/${name}/`, import.meta.url));
  if (!fs.existsSync(dir)) continue;
  // npm strips .gitignore; ship it as gitignore and restore the name on apply.
  const files = Object.fromEntries(fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).isFile()).map(f => [f === "gitignore" ? ".gitignore" : f, fs.readFileSync(path.join(dir, f), "utf8")]));
  starters.push({ name: name!, description: description!, files });
}
export const starterName = (name: unknown) => name === "node" ? "api" : name === "static" ? "web" : name;

export const starterTemplates = () => starters.map(({ name, description }) => ({ name, description }));
export function starterTemplate(name: unknown) {
  const found = starters.find(t => t.name === starterName(name));
  if (!found) throw new ProjectCreationError(`unknown starter "${String(name)}"; choose ${starters.map(t => t.name).join(", ")}`);
  return found;
}

/** Reserve every destination before writing so an existing project is never partially overwritten. */
export function applyStarterTemplate(dir: string, name: unknown): void {
  const entries = Object.entries(starterTemplate(name).files) as Array<[string, string]>;
  const files: Array<{ file: string; fd: number; text: string }> = [];
  try {
    for (const [relative, text] of entries) {
      const file = path.join(dir, relative);
      files.push({ file, fd: fs.openSync(file, "wx"), text });
    }
    for (const { fd, text } of files) fs.writeFileSync(fd, text);
  } catch (error) {
    for (const { file } of files) fs.unlinkSync(file);
    throw new ProjectCreationError(`template could not be written: ${(error as Error).message}`, 409);
  } finally { for (const { fd } of files) fs.closeSync(fd); }
}
