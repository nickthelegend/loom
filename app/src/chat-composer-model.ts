/** AsyncStorage keeps long recovery drafts out of the device keychain. */
export function recoveryDraft(storage: { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<unknown>; removeItem(key: string): Promise<unknown> }, key: string) {
  return { read: () => storage.getItem(key), write: async (text: string) => { if (text) await storage.setItem(key, text); else await storage.removeItem(key); } };
}
export function draftSyncError(error: unknown): string | null {
  const e = error as { status?: number; unexpectedAnswer?: boolean } | null;
  return e?.status || e?.unexpectedAnswer ? "Draft not saved to the computer" : null;
}

export interface Draft { draft: string; revision: number }

/** Coalesce typing, serialize revisions, and keep an offline copy before syncing. */
export class DraftSession {
  private revision = 0;
  private needsRead = true;
  private queue: Promise<unknown>;
  private localQueue: Promise<unknown> = Promise.resolve();
  private pending: string | undefined;
  private localPending: string | undefined;
  private synced: () => void;
  private sending = false;
  private ready = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private waiters: Array<() => void> = [];
  edited = false;
  private read: () => Promise<Draft>;
  private write: (draft: Draft) => Promise<Draft>;
  private failed: (error: unknown) => void;
  private local?: { read: () => Promise<string | null>; write: (text: string) => Promise<void> };
  constructor(read: () => Promise<Draft>, write: (draft: Draft) => Promise<Draft>, loaded: (text: string) => void, failed: (error: unknown) => void,
    local?: { read: () => Promise<string | null>; write: (text: string) => Promise<void> }, synced: () => void = () => {}) {
    this.synced = synced; this.read = read; this.write = write; this.failed = failed; this.local = local;
    this.queue = read().then(d => { this.revision = d.revision; this.needsRead = false; if (!this.edited) loaded(d.draft); })
      .catch(async e => {
        const saved = await local?.read().catch(() => null);
        if (!this.edited && saved != null) loaded(saved);
        failed(e);
      });
  }
  save(text: string): Promise<void> {
    this.edited = true; this.pending = text; this.ready = false;
    this.localPending = text;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.persistLocal(); this.ready = true; this.drain(); }, 500);
    return new Promise(resolve => { this.waiters.push(resolve); });
  }
  private persistLocal() {
    if (this.localPending === undefined) return;
    const text = this.localPending; this.localPending = undefined;
    this.localQueue = this.localQueue.then(() => this.local?.write(text)).catch(this.failed);
  }
  flush(): Promise<unknown> {
    clearTimeout(this.timer);
    this.persistLocal();
    if (this.pending === undefined) return Promise.all([this.queue, this.localQueue]);
    const done = new Promise<void>(resolve => { this.waiters.push(resolve); });
    this.ready = true; this.drain(); return Promise.all([done, this.localQueue]);
  }
  private drain() {
    if (this.sending || !this.ready || this.pending === undefined) return;
    const text = this.pending, waiters = this.waiters;
    this.pending = undefined; this.waiters = []; this.ready = false; this.sending = true;
    this.queue = this.queue.then(async () => {
      // After a conflict, the next phone edit wins using the latest desktop revision.
      if (this.needsRead) { const d = await this.read(); this.revision = d.revision; this.needsRead = false; }
      const d = await this.write({ draft: text, revision: this.revision });
      this.revision = d.revision; this.synced();
    }).catch(e => { this.needsRead = true; this.failed(e); }).finally(() => {
      this.sending = false;
      for (const resolve of waiters) resolve();
      this.drain();
    });
  }
}

export function firstUnread(events: Array<{ id: number; kind: string; agentId?: string; payload: Record<string, unknown> }>, seen?: number): number | null {
  if (seen === undefined) return null;
  return events.find(e => e.id > seen && e.kind === "message" && e.agentId && !e.payload.reasoning)?.id ?? null;
}

export function variables(text: string): string[] {
  return [...new Set([...text.matchAll(/\{\{\s*([\w-]+)\s*\}\}/g)].map(m => m[1]!))];
}
export function fillVariables(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (_, key: string) => Object.hasOwn(values, key) ? values[key]! : "");
}
