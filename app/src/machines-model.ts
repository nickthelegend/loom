/**
 * Several computers on one phone: your desktop, your laptop, a box in the cloud — each paired
 * once, one tap to switch, each with its own Loom Cloud route so any of them answers from
 * anywhere. Pure (no storage, no React), so it's testable in plain node; api.ts keeps the list.
 */

/** A computer's Loom Cloud route, as the pairing link gave it — kept as is, read by api.ts. */
export type MachineRelay = object;

export interface Machine {
  id: string;
  /** What you call it — the computer's hostname until you rename it. */
  name: string;
  url: string;
  token: string;
  relay?: MachineRelay;
  addedAt: number;
}

export interface MachineCreds {
  url: string;
  token: string;
  relay?: MachineRelay;
}

const hostOf = (url: string) => url.replace(/^\w+:\/\//, "").replace(/\/.*$/, "");

/**
 * Add a computer, or refresh one already here. The same address paired again (a new token, a
 * new relay key after `loom cloud rotate`) replaces its old entry instead of piling up.
 */
export function upsertMachine(list: Machine[], creds: MachineCreds, opts: { name?: string; now?: number; id?: string } = {}): { list: Machine[]; id: string } {
  const at = list.findIndex((m) => m.url === creds.url);
  if (at >= 0) {
    const cur = list[at]!;
    const next: Machine = { ...cur, token: creds.token, ...(creds.relay ? { relay: creds.relay } : {}), ...(opts.name ? { name: opts.name } : {}) };
    if (!creds.relay) delete next.relay;
    return { list: list.map((m, i) => (i === at ? next : m)), id: cur.id };
  }
  const id = opts.id ?? `m${(opts.now ?? Date.now()).toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
  const m: Machine = { id, name: opts.name || hostOf(creds.url) || "Computer", url: creds.url, token: creds.token, ...(creds.relay ? { relay: creds.relay } : {}), addedAt: opts.now ?? Date.now() };
  return { list: [...list, m], id };
}

export function removeMachine(list: Machine[], id: string): Machine[] {
  return list.filter((m) => m.id !== id);
}

export function renameMachine(list: Machine[], id: string, name: string): Machine[] {
  const n = name.trim().slice(0, 40);
  return n ? list.map((m) => (m.id === id ? { ...m, name: n } : m)) : list;
}

/** The computer to use: the one you picked, else the first. */
export function activeMachine(list: Machine[], activeId: string | null): Machine | undefined {
  return list.find((m) => m.id === activeId) ?? list[0];
}

/** After one is forgotten (or revoked): which to use next, if any. */
export function nextAfter(list: Machine[], goneId: string): Machine | undefined {
  return list.find((m) => m.id !== goneId);
}

/** A push from a computer names itself by hostname: the paired one it came from, else the active one. */
export function machineForPush(list: Machine[], daemonName: unknown, activeId: string | null): Machine | undefined {
  if (typeof daemonName === "string" && daemonName) {
    const hit = list.find((m) => m.name === daemonName || m.name.toLowerCase() === daemonName.toLowerCase());
    if (hit) return hit;
  }
  return activeMachine(list, activeId);
}

export const credsOf = (m: Machine): MachineCreds => ({ url: m.url, token: m.token, ...(m.relay ? { relay: m.relay } : {}) });

/**
 * A 401 answered a request made with `revoked`: forget that computer — that pairing, that
 * token — and nothing else. The answer can land after you switched computers (or after an
 * earlier 401 already moved on): it used to remove whichever one was active by then, so a
 * slow reply from A deleted B. A token that matches nothing is already gone: no change.
 */
export function forgetRevoked(
  list: Machine[],
  activeId: string | null,
  revoked: MachineCreds,
): { list: Machine[]; activeId: string | null; removed: Machine | null; wasActive: boolean } {
  const gone = list.find((m) => m.url === revoked.url && m.token === revoked.token) ?? null;
  if (!gone) return { list, activeId, removed: null, wasActive: false };
  const wasActive = activeMachine(list, activeId)?.id === gone.id;
  const next = wasActive ? nextAfter(list, gone.id)?.id ?? null : activeMachine(list, activeId)?.id ?? null;
  return { list: removeMachine(list, gone.id), activeId: next, removed: gone, wasActive };
}

/** Start revocation with captured credentials, then forget locally without waiting for the network. */
export async function forgetWithUnregister<T>(unregister: () => Promise<unknown>, forget: () => Promise<T>): Promise<T> {
  try { void unregister().catch(() => { /* Offline computers cannot prevent local forgetting. */ }); }
  catch { /* A synchronous transport failure must not prevent local forgetting either. */ }
  return forget();
}

/** Old daemons lack self-revocation; only those need a separate push unregister. */
export async function revokePhone(revoke: () => Promise<unknown>, disablePush: () => Promise<unknown>): Promise<void> {
  try {
    const result = await revoke();
    if (result && typeof result === "object" && "revoked" in result && result.revoked === true) return;
  } catch (error) {
    const e = error as { status?: number; unexpectedAnswer?: boolean };
    if (e?.status !== 404 && !e?.unexpectedAnswer) throw error;
  }
  await disablePush();
}
