/** Background registration must not replace the active computer's account status. */
export function pushRegistration<C, S>(register: (creds: C) => Promise<S>) {
  let state: S | null = null;
  return {
    last: () => state,
    background: (creds: C) => register(creds),
    async active(creds: C) { state = await register(creds); return state; },
  };
}
export function backgroundMachines<M extends { id: string }>(machines: M[], activeId: string | null) {
  return machines.filter(m => m.id !== activeId);
}

/** A missing pairing or a rejected answer must be handled in the app. */
export async function resolveApprovalAction<M>(machine: M | undefined, send: (machine: M) => Promise<unknown>): Promise<{ ok: true } | { retryInApp: true }> {
  if (!machine) return { retryInApp: true };
  try { await send(machine); return { ok: true }; } catch { return { retryInApp: true }; }
}

/** Keep the target after a failed open, consuming exactly one retry on recovery. */
export class OpenRetry<T> {
  pending: T | null = null;
  keep(target: T) { this.pending = target; }
  clear() { this.pending = null; }
  recovered(online: boolean): T | null {
    if (!online) return null;
    const target = this.pending; this.pending = null; return target;
  }
}

export function failedReply<T extends { attempts?: number }>(pending: T[]): { pending: T[]; failed: T | null } {
  if (!pending.length) return { pending, failed: null };
  const action = { ...pending[0]!, attempts: (pending[0]!.attempts ?? 0) + 1 };
  return action.attempts >= 3 ? { pending: pending.slice(1), failed: action } : { pending: [...pending.slice(1), action], failed: null };
}
