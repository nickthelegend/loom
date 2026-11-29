export type QuickAction = "new-chat" | "approvals" | "projects";
export function quickAction(id: unknown): QuickAction | null {
  return id === "new-chat" || id === "approvals" || id === "projects" ? id : null;
}
export function sharedText(value: { text?: string | null; webUrl?: string | null }): string {
  return [value.text, value.webUrl].filter((v, i, a) => v && a.indexOf(v) === i).join("\n").slice(0, 100_000);
}
export interface DiffLocation { file: string; line: number; side: "old" | "new"; text: string }
export function diffLocations(patch: string): Array<DiffLocation | null> {
  let file = "", old = 0, next = 0, hunk = false;
  return patch.split("\n").map(text => {
    const header = /^diff --git a\/.+ b\/(.+)$/.exec(text);
    if (header) { file = header[1]!; hunk = false; return null; }
    const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (range) { old = Number(range[1]); next = Number(range[2]); hunk = true; return null; }
    if (!hunk || !file || !/^[ +\-]/.test(text)) return null;
    const removed = text[0] === "-";
    const location: DiffLocation = { file, line: removed ? old : next, side: removed ? "old" : "new", text: text.slice(1) };
    if (text[0] !== "+") old++;
    if (!removed) next++;
    return location;
  });
}
export function lineQuestion(l: DiffLocation): string {
  return `Explain this diff line in ${l.file}:${l.line} (${l.side}):\n\n${l.text}\n`;
}

export function cachedChatHits(events: Array<{ id: number; kind: string; chat?: string; payload: Record<string, unknown> }>, chat: string, query: string): Array<{ eventId: number; snippet: string }> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return events.filter(e => e.kind === "message" && (e.chat || "main") === chat).slice().reverse().flatMap(e => {
    const text = String(e.payload.text ?? ""), at = text.toLowerCase().indexOf(needle);
    if (at < 0) return [];
    const start = Math.max(0, at - 60);
    return [{ eventId: e.id, snippet: (start ? "…" : "") + text.slice(start, start + 200) }];
  }).slice(0, 100);
}

export interface PendingMessage { id: string; project: string; chat: string; text: string; agentId?: string; plan?: boolean; error?: string; attempts?: number }
/** Serial writes and deliveries keep taps, reconnects and a slow disk from losing messages. */
export class Outbox {
  private snapshot: PendingMessage[] = [];
  private listeners = new Set<() => void>();
  get items(): PendingMessage[] { return this.snapshot; }
  set items(value: PendingMessage[]) { this.snapshot = value; for (const listener of this.listeners) listener(); }
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private tail: Promise<unknown> = Promise.resolve();
  private flushing: Promise<void> | null = null;
  inFlight: string | null = null;
  private read: () => Promise<string | null>;
  private write: (value: string) => Promise<void>;
  private send: (item: PendingMessage) => Promise<unknown>;
  constructor(read: () => Promise<string | null>, write: (value: string) => Promise<void>, send: (item: PendingMessage) => Promise<unknown>) {
    this.read = read; this.write = write; this.send = send;
  }
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const task = this.tail.then(fn); this.tail = task.catch(() => {}); return task;
  }
  load(): Promise<void> { return this.serial(async () => { const value = await this.read(); this.items = value ? JSON.parse(value) : []; }); }
  add(item: PendingMessage): Promise<void> { return this.serial(async () => {
    const next = [...this.items, item]; await this.write(JSON.stringify(next)); this.items = next;
  }); }
  remove(id: string): Promise<void> { return this.serial(async () => {
    if (this.inFlight === id) throw new Error("This message is being sent. Check the chat before discarding it.");
    const next = this.items.filter(i => i.id !== id); await this.write(JSON.stringify(next)); this.items = next;
  }); }
  retry(id: string): Promise<void> { return this.serial(async () => {
    if (this.inFlight === id) return;
    const next = this.items.map(i => {
      if (i.id !== id) return i;
      const { error, attempts, ...item } = i; return item;
    });
    await this.write(JSON.stringify(next)); this.items = next;
  }); }
  flush(allowed: () => boolean = () => true): Promise<void> {
    if (this.flushing) return this.flushing;
    const run = async () => {
      await this.tail;
      const blocked = new Set<string>();
      const chatKey = (i: PendingMessage) => JSON.stringify([i.project, i.chat]);
      while (this.items.length && allowed()) {
        const item = this.items.find(i => {
          if (i.error) blocked.add(chatKey(i));
          return !blocked.has(chatKey(i));
        });
        if (!item) return;
        this.inFlight = item.id;
        try { const { attempts, ...message } = item; await this.send(message); }
        catch (e) {
          const status = (e as { status?: number }).status;
          const message = e instanceof Error ? e.message : "Couldn't send this message. Try again.";
          const attempts = (item.attempts ?? 0) + (status && status >= 500 && status < 600 ? 1 : 0);
          const permanent = (status && status >= 400 && status < 500) ||
            (status && status >= 500 && /^unknown (project|agent)\b/i.test(message));
          await this.serial(async () => {
            const next = this.items.map(i => i.id === item.id ? { ...i, ...(status ? { attempts } : {}), ...((permanent || (status && status >= 500 && attempts >= 5)) ? { error: message } : {}) } : i);
            await this.write(JSON.stringify(next)); this.items = next;
          });
          blocked.add(chatKey(item));
          continue;
        } finally { this.inFlight = null; }
        await this.remove(item.id);
      }
    };
    const task = run(); this.flushing = task;
    const done = () => { this.flushing = null; };
    void task.then(done, done);
    return task;
  }
}

/** Persist first, then start delivery without waiting for a reconnect timer. */
export function deliverOnAdd(queue: Outbox, allowed: () => boolean, failed: (error: unknown) => void): Outbox {
  const add = queue.add.bind(queue);
  queue.add = async item => { await add(item); if (allowed()) void queue.flush(allowed).catch(failed); };
  return queue;
}
