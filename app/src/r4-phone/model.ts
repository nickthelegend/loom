export const DEFAULT_REPLIES = ["Continue", "Run the tests", "Explain that"];
export interface PhonePreferences { replies: string[]; textScale: number; highContrast: boolean; briefTime: string | null }
export const defaults: PhonePreferences = { replies: DEFAULT_REPLIES, textScale: 1, highContrast: false, briefTime: null };
export function parsePreferences(raw: string | null): PhonePreferences {
  try {
    const p = JSON.parse(raw ?? "{}");
    return { replies: Array.isArray(p.replies) && p.replies.every((r: unknown) => typeof r === "string" && r.length <= 200) ? p.replies.slice(0, 12) : DEFAULT_REPLIES,
      textScale: [0.85, 1, 1.15, 1.3, 1.5].includes(p.textScale) ? p.textScale : 1, highContrast: p.highContrast === true,
      briefTime: typeof p.briefTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(p.briefTime) ? p.briefTime : null };
  } catch { return { ...defaults }; }
}
export function yesterday(now = new Date()) { const end = new Date(now); end.setHours(0, 0, 0, 0); const start = new Date(end); start.setDate(start.getDate() - 1); return { start: +start, end: +end }; }
export function morning(now = new Date(), quietEnd: string | number = "07:00") { const next = new Date(now); const [hour, minute] = typeof quietEnd === "number" ? [quietEnd, 0] : quietEnd.split(":").map(Number); next.setHours(hour!, minute!, 0, 0); if (+next <= +now) next.setDate(next.getDate() + 1); return +next; }
export function moveReply(replies: string[], index: number, direction: number) { const out = [...replies], to = index + direction; if (to >= 0 && to < out.length) [out[index], out[to]] = [out[to]!, out[index]!]; return out; }
export interface ReplyAction { id: string; data: Record<string, unknown>; text: string }
export function notificationReply(action: ReplyAction, clientId: string) {
  if (action.data.clientId !== clientId || typeof action.data.projectId !== "string" || !action.text.trim() || !["run_complete", "needs_input"].includes(String(action.data.kind))) return null;
  return { id: `notification-${action.id}`, project: action.data.projectId, chat: typeof action.data.chat === "string" ? action.data.chat : "main", text: action.text.trim().slice(0, 100000) };
}
export async function acrossMachines<M, T>(machines: M[], load: (m: M) => Promise<T>) {
  return Promise.all(machines.map(async machine => { try { return { machine, data: await load(machine), error: null }; } catch (e) { return { machine, data: null, error: String(e) }; } }));
}

export const wideLayout = (width: number, height = 500) => width >= 700 && height >= 500;
export function scaledText(style: { fontSize?: number; lineHeight?: number }, scale: number) { return { fontSize: (style.fontSize ?? 14) * scale, ...(style.lineHeight ? { lineHeight: style.lineHeight * scale } : {}) }; }

export const swipeOpensActions = (dx: number, dy: number, threshold = 48) => Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy) * 1.5;
export function readChange(seen: Record<string, number>, chat: { id: string; lastReplyId?: number }, read: boolean) { return { ...seen, [chat.id]: read ? chat.lastReplyId ?? 0 : -1 }; }

export function textScaleStyle(style: { fontSize?: number; lineHeight?: number }, scale: number, nested: boolean) {
  return nested && style.fontSize === undefined ? {} : scaledText(style, scale);
}
export function localQuiet<T extends { enabled: boolean; timeZone: string; snoozeUntil: number }>(quiet: T, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone): T {
  return !quiet.enabled && quiet.timeZone === "UTC" && quiet.snoozeUntil === 0 ? { ...quiet, timeZone } : quiet;
}
/** Prefer a registered identity, then a unique daemon name. Only taps may use a sole pairing. */
export function notificationMachine<M extends { name: string }>(identities: Array<{ m: M; id: string | null }>, data: { clientId?: unknown; daemon?: unknown }, singleFallback = false): M | undefined {
  const exact = data.clientId ? identities.filter(x => x.id === data.clientId) : [];
  if (exact.length) return exact.length === 1 ? exact[0]!.m : undefined;
  const named = identities.filter(x => typeof data.daemon === "string" && x.m.name.toLowerCase() === data.daemon.toLowerCase());
  return named.length === 1 ? named[0]!.m : singleFallback && identities.length === 1 ? identities[0]!.m : undefined;
}
export const rotateReply = <T,>(pending: T[]) => pending.length ? [...pending.slice(1), pending[0]!] : pending;

export const SETTINGS_SECTION = { computers: "Computers", appearance: "Appearance", notifications: "Notifications", security: "Security", privacy: "Privacy", about: "About" } as const;
export const SETTINGS_SECTIONS = Object.values(SETTINGS_SECTION);
export function insertReply(draft: string, reply: string) { return draft.trim() ? `${draft.replace(/\s+$/, "")} ${reply}` : reply; }
export function validQuiet(form: { start: string; end: string; timeZone: string }) {
  const errors: Partial<Record<"start" | "end" | "timeZone", string>> = {};
  for (const key of ["start", "end"] as const) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(form[key])) errors[key] = "Use HH:MM, from 00:00 to 23:59.";
  try { new Intl.DateTimeFormat("en", { timeZone: form.timeZone }).format(); } catch { errors.timeZone = "Choose a valid timezone, or use this phone’s timezone."; }
  return errors;
}
export function briefLine(totals: { turns: number; spend: number; prs: number; errors: string[] }) {
  const errors = totals.errors.filter(e => !/no git remotes? found/i.test(e));
  return { visible: totals.turns !== 0 || totals.spend !== 0 || totals.prs !== 0, errors,
    unavailable: new Set(errors.map(e => e.split(":")[0]!.split(" · ")[0])).size };
}
export function nowRow(row: { kind: string; title: string; expiresAt?: number; held?: boolean; agent?: string; tool?: string }, now = Date.now()) {
  const title = (row.agent && row.tool ? `${row.agent}: ${row.tool}` : row.title).replace(/\s*[·—-]?\s*answer by \d{4}-\d{2}-\d{2}T\S+\s*$/i, "").replace(/\s*·\s*held during quiet hours/gi, "").trim();
  const minutes = row.expiresAt ? Math.max(0, Math.ceil((row.expiresAt - now) / 60000)) : null;
  return { label: row.kind === "running" ? "Running" : row.kind === "approval" ? "Approval" : "Needs you", tone: row.kind === "running" ? "ok" : "warn",
    title, deadline: minutes === null ? null : minutes === 0 ? "Time to answer has ended" : `answer in ${minutes} min`, held: row.held ? "held during quiet hours" : null } as const;
}
export function filterPhoneChats<T extends { id: string; title: string; archived?: boolean; pinned?: boolean; labels?: Array<{ name: string }> }>(chats: T[], archived: boolean, query: string, messageMatches: string[] = []) {
  const needle = query.trim().toLowerCase();
  return chats.filter(chat => !!chat.archived === archived && (`${chat.title} ${(chat.labels ?? []).map(label => label.name).join(" ")}`.toLowerCase().includes(needle) || messageMatches.includes(chat.id))).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
}
