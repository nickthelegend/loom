import { HttpError } from "../http-error.js";
import { deliverOnce, DeliveryConflict } from "../../core/message-receipts.js";
import { logbook } from "../../core/logbook.js";
import { quoteMessage } from "../../core/chat-composer.js";
import type { Express } from 'express';
import { recordRecent } from "../../core/prompts.js";
import type { TeamLink } from "../team.js";
import type { WithRuntime } from './context.js';
import { ContinuityError, Id, Text, parseBounded } from "../../core/continuity/contracts.js";
import { z } from "zod";
/** Register messages routes in the order established by LoomDaemon.routes(). */
export function registerMessagesRoutes(app: Express, withRuntime: WithRuntime, team?: TeamLink): void {

  // { messages: LoomEvent[] }, oldest first, last 1–1000 message events in this chat.
  app.get("/api/projects/:id/chats/:chat/messages", withRuntime(async (rt, req, res) => {
    if (!rt.chats().some(c => c.id === String(req.params.chat))) return void res.status(404).json({ error: "no such chat" });
    const n = Number(req.query.limit ?? 50);
    if (!Number.isInteger(n) || n < 1 || n > 1000) return void res.status(400).json({ error: "limit must be 1–1000" });
    res.json({ messages: rt.log.list({ chat: String(req.params.chat), kinds: ["message"], limit: n }) });
  }));

  /**
   * {text, chat?, agentId?} -> {steered:true}, or
   * {steered:false, queued:number, queueId:string, reason:string}.
   * chat defaults to main; agentId overrides the chat binding and current holder.
   * An idle chat uses the normal queue (no 409). Accepted input is a user message
   * with payload.steer=true. A transport error is not retried: delivery may be unknown.
   */
  app.post("/api/projects/:id/steer", withRuntime(async (rt, req, res) => {
    const body = z.strictObject({ text: Text.refine(t => t.trim().length > 0, "missing text"),
      chat: Id.optional(), agentId: Id.optional() }).safeParse(req.body);
    if (!body.success) return void res.status(400).json({ error: "expected {text, chat?, agentId?} with nonempty text and string ids" });
    const { text, chat, agentId } = body.data;
    const result = await rt.steerMessage(text, agentId, { ...(chat ? { chat } : {}) });
    recordRecent(text, { project: rt.info.name, mode: "chat" });
    res.json(result);
  }));

  app.get(
    "/api/projects/:id/events",
    withRuntime(async (rt, req, res) => {
      const since = req.query.since ? Number(req.query.since) : undefined;
      // ?before= pages backwards: the thread's "earlier messages"
      const before = req.query.before ? Number(req.query.before) : undefined;
      // 1–1000: ?limit=0 or a non-number used to mean the whole log in one response
      const asked = req.query.limit ? Number(req.query.limit) : 200;
      const limit = Number.isFinite(asked) ? Math.min(1000, Math.max(1, Math.floor(asked))) : 200;
      // no ?chat= means the whole project — old clients keep seeing the
      // whole thread, which is what they've always shown
      // a Share-live guest reads its chat, whatever it asks for
      const guest = (req as unknown as { guest?: { chat: string; name: string } }).guest;
      const chat = guest ? guest.chat : req.query.chat ? String(req.query.chat) : undefined;
      const events = rt.log.list({
        since,
        limit,
        ...(before !== undefined && Number.isFinite(before) ? { before } : {}),
        ...(chat ? { chat } : {}),
      });
      // A thread's first page also carries the replies being typed in it
      // right now: reload mid-reply and you see the reply so far.
      const opening = chat && since === undefined && before === undefined;
      res.json({ events, ...(opening ? { live: rt.liveNow(chat) } : {}) });
    }),
  );

  // How heavy an agent's session in a chat is, and whether its cache has likely gone cold —
  // so a short question can be warned before it re-reads 170k tokens (#280)
  app.get(
    "/api/projects/:id/agents/:agentId/session",
    withRuntime(async (rt, req, res) => {
      res.json({ session: rt.sessionWeight(String(req.params.agentId), String(req.query.chat ?? "main")) });
    }),
  );

  /**
   * {text, agentId?, chat?, model?, effort?, ...} sends one turn. Nonempty model
   * and effort override the chat selection only for this message; omitted or
   * blank values inherit it. Validation matches the chat binding's agent kind.
   * Queued sends retain this selection without changing the stored chat.
   * requestId is echoed on the turn_started event for waiters. A queued legacy
   * send returns requestId="queue:<queueId>"; native continuity retains its id.
   */
  app.post(
    "/api/projects/:id/messages",
    withRuntime(async (rt, req, res) => {
      if (rt.continuity) {
        try { parseBounded(z.strictObject({ text: Text.min(1), agentId: Id.optional(), chat: Id.optional(),
          replyTo: z.number().int().positive().optional(), model: z.string().optional(), effort: z.string().optional(),
          handoff: z.boolean().optional(), deliveryId: z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/).optional(), plan: z.boolean().optional(), fresh: z.boolean().optional(), requestId: Id.optional(), length: z.enum(["brief", "normal", "detailed"]).optional() }), req.body); }
        catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : "invalid continuity request", code: "invalid" }); return; }
      }
      const guest = (req as unknown as { guest?: { chat: string; name: string } }).guest;
      // a guest talks in their chat as it's set up — never on a model or effort of their choosing
      const body = { ...(req.body ?? {}), ...(guest ? { chat: guest.chat, plan: false, model: undefined, effort: undefined } : {}) };
      const { text, agentId, chat, plan, fresh, requestId, length, model, effort } = body as {
        text?: string;
        agentId?: string;
        chat?: string;
        plan?: boolean;
        fresh?: boolean;
        requestId?: string;
        length?: string;
        model?: string;
        effort?: string;
      };
      if (typeof text !== "string" || !text.trim()) return void res.status(400).json({ error: "Enter a message." });
      if ((agentId !== undefined && typeof agentId !== "string") || (chat !== undefined && typeof chat !== "string"))
        return void res.status(400).json({ error: "Choose an agent and chat using their names." });
      if (agentId && !rt.config.agents.some(a => a.id === agentId)) throw new HttpError(400, `unknown agent "${agentId}"`);
      if (chat && !rt.chats().some(c => c.id === chat)) throw new HttpError(400, `unknown chat "${chat}"`);
      let prompt = text;
      if (body.replyTo !== undefined) {
        const who = req as typeof req & { projectScope?: string[] | null };
        if (guest || who.projectScope) return void res.status(403).json({ error: "quote replies are private to the owner and their devices" });
        const quoted = rt.log.list({ chat: chat || "main", kinds: ["message"] }).find(e => e.id === body.replyTo);
        if (!quoted) return void res.status(400).json({ error: "no such message in this chat" });
        prompt = quoteMessage(quoted, rt.info.id, chat || "main") + text;
      }
      let result;
      try {
        const key = body.deliveryId ?? req.get("Idempotency-Key");
        if (key !== undefined && (guest || typeof key !== "string" || !/^[a-zA-Z0-9_-]{8,128}$/.test(key))) return void res.status(400).json({ error: "invalid delivery key" });
        const deliver = async () => {
          // The phone's agent selection and send share one receipt, so a retry can't take the baton again.
          if (key && body.handoff === true && agentId && (await rt.status()).holder !== agentId) await rt.handoff(agentId);
          return rt.sendMessage(prompt, agentId, {
            ...(chat ? { chat } : {}),
            ...(model !== undefined ? { model } : {}),
            ...(effort !== undefined ? { effort } : {}),
            ...(guest ? { by: guest.name } : {}),
            ...(plan ? { plan: true } : {}),
            ...(fresh ? { fresh: true } : {}),
            ...(requestId ? { requestId } : {}),
            ...(length === "brief" || length === "detailed" ? { length } : {}),
          });
        };
        result = key ? await deliverOnce(rt.info.dir, req.get("authorization") ?? "", key, body, deliver) : await deliver();
      }
      catch (error) {
        if (error instanceof DeliveryConflict) return void res.status(409).json({ error: error.message });
        if (!(error instanceof ContinuityError)) throw error;
        res.status(error.code === "invalid" ? 400 : error.code === "unsupported" ? 422 : 409).json({ error: error.message, code: error.code }); return;
      }
      // Delivery failure must not turn an accepted chat message into a retry.
      if (!guest) await team?.mention(rt, chat || "main", text).catch(e => logbook.warn("team", "couldn’t deliver chat mentions", String(e)));
      recordRecent(text, { project: rt.info.name, mode: plan ? "plan" : "chat" });
      res.json(result);
    }),
  );
}
