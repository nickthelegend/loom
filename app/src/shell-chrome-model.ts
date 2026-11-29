/** Pure layout decisions shared by the phone shell and its regression tests. */
export function headerItems(width: number) {
  return { visible: ["back", ...(width >= 340 ? ["connection"] : []), "stop", "more"], cost: width >= 340, overflow: ["Costs and budget", "Project tools", "Notes", "Delivery", "Copy chat"] };
}
export function threadChrome(state: { unread?: number | null; text?: string; focused?: boolean; retry?: string | null; events?: Array<{ id: number; kind: string; agentId?: string; payload: Record<string, unknown> }> }) {
  const events = state.events ?? [];
  const lastNeed = [...events].reverse().find(e => e.kind === "needs_input" && e.payload.reason === "turn_time_limit");
  const continuation = lastNeed && !events.some(e => e.id > lastNeed.id && e.kind === "message" && !e.agentId) ? lastNeed : null;
  const retry = state.retry;
  return { rows: ["title", ...(retry ? ["retry"] : [])], continuation, retry, catchUp: !!state.unread, quickReplies: !state.text?.trim() && !state.focused };
}
export function pendingLabel(item: { error?: string }, ageMs: number) { return item.error || ageMs >= 5000 ? "Not sent" : "Sending…"; }
export function nightShiftTasks(text: string) { return text.split("\n").map(l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()).filter(Boolean); }
export function boardSections(state: { needsYou: number; running: number; review?: boolean }) {
  return [...(state.needsYou ? ["Needs you"] : []), ...(state.running ? ["Running"] : []), ...(state.review !== false ? ["Review"] : []), "Projects"];
}
export const PRIMARY_TABS = ["thread", "orchestra", "crew", "tasks", "changes", "files", "terminal"] as const;
export function visibleTabs(state: { available: readonly string[]; current?: string }) {
  return { primary: PRIMARY_TABS.filter(t => state.available.includes(t)), more: state.available.filter(t => !(PRIMARY_TABS as readonly string[]).includes(t)) };
}
export function shouldRefetchComposer(event: { kind: string; payload?: Record<string, unknown> }) {
  return event.kind === "run_complete" || event.kind === "message";
}
export function chatMenuItems(chat: { id: string; pinned?: boolean; archived?: boolean; unread?: boolean; movedTo?: unknown }, caps: { share?: boolean; move?: boolean } = {}) {
  return [...(chat.id !== "main" ? ["Rename"] : []), ...(caps.share ? ["Share live"] : []), "PR feedback", ...(caps.move && !chat.movedTo && chat.id !== "main" ? ["Move to another computer"] : []), chat.pinned ? "Unpin" : "Pin", chat.unread ? "Mark read" : "Mark unread", "Notifications", ...(chat.id !== "main" ? [chat.archived ? "Unarchive" : "Archive"] : []), ...(chat.id !== "main" ? ["Delete chat"] : [])];
}
export function menuItems<T extends { text: string; style?: string }>(items: readonly T[]) { return items.filter(item => item.style !== "cancel"); }
export function pairInput(url: string, token: string, raw = "") {
  const address = raw.match(/https?:\/\/[^\s#]+/)?.[0] ?? url.trim();
  const code = raw.match(/pair=([A-Za-z0-9]+)/)?.[1] ?? token.trim();
  try { const parsed = new URL(address); if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname) throw new Error(); }
  catch { return { error: "Enter the full address from your computer, including its name or IP address." } as const; }
  if (!code) return { error: "Paste the pairing token or scan the QR code on your computer." } as const;
  return { url: address, token: code } as const;
}
export function pairError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/network|fetch|timeout|timed out|connection|reach/i.test(message)) return "Couldn't reach that address. Is the phone on the same network as your computer?";
  return "Couldn't pair with this computer. Create a new pairing link on your computer and try again.";
}

export function composerTarget(target: string | null | undefined, plan: boolean) { return `${target || "Auto"}${plan ? " · Plan" : ""} ▾`; }
export function boardChatTitle(id: string, chats: Array<{ id: string; title: string }> = []) { return id === "main" ? "Main" : chats.find(c => c.id === id)?.title || ""; }
