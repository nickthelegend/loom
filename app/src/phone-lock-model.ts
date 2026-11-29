export interface LockState { ready: boolean; enabled: boolean; locked: boolean; covered: boolean; error: string }
export class PhoneLock {
  state: LockState = { ready: false, enabled: false, locked: true, covered: false, error: "" };
  private prompting = false;
  private epoch = 0;
  private foreground = true;
  private lastActivity = "active";
  private backgroundDuringPrompt = false;
  private backgroundAt: number | null = null;
  private credentialActivity: boolean;
  private resumed: (() => void) | null = null;
  private now: () => number;
  private load: () => Promise<boolean>;
  private save: (on: boolean) => Promise<void>;
  private available: () => Promise<boolean>;
  private authenticate: () => Promise<boolean>;
  private changed: (state: LockState) => void;
  constructor(load: () => Promise<boolean>, save: (on: boolean) => Promise<void>, available: () => Promise<boolean>, authenticate: () => Promise<boolean>, changed: (state: LockState) => void, now: () => number = Date.now, credentialActivity = false) {
    this.credentialActivity = credentialActivity; this.now = now; this.load = load; this.save = save; this.available = available; this.authenticate = authenticate; this.changed = changed;
  }
  private publish(update: Partial<LockState>) { this.state = { ...this.state, ...update }; this.changed(this.state); }
  async start() {
    try { const enabled = await this.load(); this.publish({ ready: true, enabled, locked: enabled, covered: enabled && this.lastActivity !== "active" }); if (enabled) await this.unlock(); }
    catch { this.publish({ error: "Could not read lock settings. Reopen Loom to try again." }); }
  }
  private async verify(): Promise<boolean> {
    if (this.prompting) return false;
    this.prompting = true;
    const epoch = this.epoch;
    try {
      if (!await this.authenticate()) return false;
      // Android <=10 returns device credentials from another activity, sometimes before active.
      // Keep the privacy cover and locked state until the app resumes; never unlock offscreen.
      if (this.credentialActivity && !this.foreground) await new Promise<void>(resolve => { this.resumed = resolve; });
      return epoch === this.epoch && this.foreground;
    }
    catch { return false; }
    finally { this.prompting = false; }
  }
  async unlock() {
    if (!this.state.ready) return this.start();
    if (await this.verify()) this.publish({ locked: false, error: "" });
    else this.publish({ error: "" });
  }
  async toggle(on: boolean) {
    if (on && !await this.available()) throw new Error("Set up Face ID or a fingerprint on this device first.");
    if (!await this.verify()) return;
    await this.save(on); this.publish({ enabled: on, locked: on && !this.foreground, error: "" });
  }
  activity(state: string) {
    this.lastActivity = state;
    if (state === "inactive" || state === "background") this.publish({ covered: this.state.enabled });
    if (state === "background") {
      if (this.backgroundAt === null) this.backgroundAt = this.now();
      this.foreground = false;
      if (this.credentialActivity && this.prompting) this.backgroundDuringPrompt = true;
      else this.epoch++;
    } else if (state === "active") {
      const returned = this.backgroundAt !== null;
      const returningPrompt = this.backgroundDuringPrompt; this.backgroundDuringPrompt = false;
      const away = this.backgroundAt === null ? 0 : this.now() - this.backgroundAt;
      this.backgroundAt = null; this.foreground = true;
      // Publish cover removal and grace expiry together so content cannot flash on return.
      this.publish({ covered: false, locked: this.state.locked || (this.state.enabled && away >= 30_000) });
      this.resumed?.(); this.resumed = null;
      if (returned && this.state.enabled && this.state.locked && !this.prompting && !returningPrompt) void this.unlock();
    }
  }
}

export class Feedback {
  enabled = false;
  private load: () => Promise<boolean>;
  private save: (on: boolean) => Promise<void>;
  constructor(load: () => Promise<boolean>, save: (on: boolean) => Promise<void>) { this.load = load; this.save = save; }
  async hydrate() { this.enabled = await this.load(); return this.enabled; }
  async choose(on: boolean) { await this.save(on); this.enabled = on; }
  run(effect: () => void) { if (this.enabled) effect(); }
}
