import fs from "node:fs";
import { VERSION } from "../../version.js";

const guides = new URL("../../../docs/help/", import.meta.url);
/** CLI and phone readers get plain labels; the web opts into actionable loom: links. */
export function helpGuides(query = "", format: "plain" | "web" = "plain") {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!fs.existsSync(guides)) return [];
  return fs.readdirSync(guides).filter(f => /^[a-z0-9-]+\.md$/.test(f)).map(file => {
    const source = fs.readFileSync(new URL(file, guides), "utf8").replace(/\r\n/g, "\n");
    const front = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
    const metadata = Object.fromEntries((front?.[1] ?? "").split(/\r?\n/).map(line => {
      const colon = line.indexOf(":"); return [line.slice(0, colon), line.slice(colon + 1).trim()];
    }));
    const markdown = source.slice(front?.[0].length ?? 0).trim();
    const body = format === "web" ? markdown : markdown.replace(/\[([^\]]+)\]\(loom:[a-z0-9:-]+\)/g, "$1");
    return { id: file.slice(0, -3), title: body.match(/^# (.+)/)?.[1] ?? file,
      summary: metadata.summary ?? "", keywords: (metadata.keywords ?? "").split(",").map(w => w.trim()).filter(Boolean),
      order: Number(metadata.order) || 999, body };
  }).filter(g => words.every(w => `${g.title} ${g.keywords.join(" ")} ${g.summary} ${g.body}`.toLowerCase().includes(w)))
    .sort((a, b) => {
      const rank = (g: typeof a) => words.filter(w => `${g.title} ${g.keywords.join(" ")}`.toLowerCase().includes(w)).length;
      return rank(b) - rank(a) || a.order - b.order || a.id.localeCompare(b.id);
    });
}

export const featureTours = [
  { id: "orchestra", description: "Divide a goal between workers and review their changes.", title: "Orchestra", steps: [
    { title: "Give a fleet a goal", body: "Open Orchestra. Choose an orchestrator and at least two workers, then describe a goal with independent tasks.", target: "orchestra" },
    { title: "Follow the plan", body: "Watch tasks and their worktrees. Reply when the orchestrator asks for help; inspect each diff before landing the work.", target: "orchestra" },
    { title: "Run a demo fleet", body: "Use the offline demo project to try this action, then inspect the result.", target: "orchestra", scenario: "fleet" },
  ] },
  { id: "brain", description: "Save a decision and reuse it in another chat.", title: "Brain", steps: [
    { title: "Teach a decision", body: "Open Memory and add a decision: Keep this project dependency-free. Decisions are shared by the project's agents.", target: "brain" },
    { title: "Use and maintain memory", body: "Send a related request to a different agent. Its briefing retrieves relevant memory. Review sources and retire stale entries in Memory.", target: "brain" },
    { title: "Teach and reuse a memory", body: "Use the offline demo project to try this action, then inspect the result.", target: "brain", scenario: "memory" },
  ] },
  { id: "triggers", description: "Prepare a schedule and inspect a safe first run.", title: "Triggers", steps: [
    { title: "Create a schedule", body: "Open Triggers. Give a schedule a prompt and an agent. Start with a disabled example so you can review it first.", target: "triggers" },
    { title: "Inspect a run", body: "Run now to test the prompt. Check the run history and resulting chat before enabling the schedule.", target: "triggers" },
    { title: "Install a disabled demo schedule", body: "Use the offline demo project to try this action, then inspect the result.", target: "triggers", scenario: "triggers" },
  ] },
  { id: "review", description: "Compare independent findings before changing code.", title: "Review", steps: [
    { title: "Ask independent reviewers", body: "Open Review from Source Control. Select two agents and a diff or file. Reviewers inspect without editing.", target: "review" },
    { title: "Decide on findings", body: "Compare the findings and their evidence. Accept useful findings as shared decisions, or reject them with a reason.", target: "review" },
    { title: "Run a demo review", body: "Use the offline demo project to try this action, then inspect the result.", target: "review", scenario: "review" },
  ] },
];

export interface ReleaseHighlight {
  title: string;
  body: string;
  show: { web: string; cli: string };
  guide: string;
}
export function validHighlights(value: unknown): value is ReleaseHighlight[] {
  return Array.isArray(value) && value.length >= 4 && value.length <= 6 && value.every(h =>
    h && [h.title, h.body, h.show?.web, h.show?.cli, h.guide].every(v => typeof v === "string" && v.trim())
    && !/[`]|#\d+/.test(JSON.stringify(h)));
}
/** Curated releases are independent of CHANGELOG headings; keep text/topic for older clients. */
export function whatsNew(version = VERSION) {
  const url = `https://github.com/nickthelegend/loom/releases/tag/v${encodeURIComponent(version)}`;
  if (/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version)) {
    const file = new URL(`../../../docs/whatsnew/${version}.json`, import.meta.url);
    try {
      const entries: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
      if (validHighlights(entries)) return { version, highlights: entries.map(h => ({ ...h, text: h.body, topic: h.guide })), releaseNotes: url };
    } catch { /* Missing or incomplete release files use the release page, never raw changelog prose. */ }
  }
  return { version, highlights: [{ title: `Loom ${version} — read the release notes`, body: "", text: `Loom ${version} — read the release notes: ${url}`, topic: "getting-started", guide: "getting-started", show: { web: "release-notes", cli: url } }], releaseNotes: url };
}
