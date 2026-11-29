import { backgroundMachines, failedReply } from "./push-state";
import * as Crypto from "expo-crypto";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, AppState, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { kv, listMachines, type Creds } from "../api";
import { credsOf } from "../machines-model";
import { registerPush } from "../push";
import { outbox } from "../outbox";
import { notificationReply, notificationMachine, type ReplyAction } from "./model";

const errorListeners = new Set<() => void>();
export const lastReplyError = {
  value: "",
  set(value: string) { this.value = value; for (const listener of errorListeners) listener(); },
  subscribe(listener: () => void) { errorListeners.add(listener); return () => { errorListeners.delete(listener); }; },
  getSnapshot: () => lastReplyError.value,
};
export const useLastReplyError = () => useSyncExternalStore(lastReplyError.subscribe, lastReplyError.getSnapshot);

export function useNotificationReplies(ready: boolean, locked: boolean) {
  const [pending, setPending] = useState<Array<ReplyAction & { attempts?: number }>>([]);
  const [failed, setFailed] = useState<ReplyAction[]>([]);
  const [failedReady, setFailedReady] = useState(false);
  const failedWrites = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    let live = true;
    void kv.get("loom.failed-replies").then(raw => {
      const saved = JSON.parse(raw ?? "[]") as ReplyAction[];
      if (live && Array.isArray(saved)) setFailed(current => [...saved.filter(a => a && typeof a.id === "string" && typeof a.text === "string" && !current.some(c => c.id === a.id)), ...current]);
    }).catch(() => Alert.alert("Couldn't restore saved replies", "Reopen Loom to try again."))
      .finally(() => { if (live) setFailedReady(true); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!failedReady) return;
    failedWrites.current = failedWrites.current.then(() => kv.set("loom.failed-replies", JSON.stringify(failed)))
      .catch(() => Alert.alert("Couldn't save your replies", "Copy any unsent replies before closing Loom."));
  }, [failed, failedReady]);
  const keepFailed = (action: ReplyAction) => setFailed(previous => [...previous.filter(a => a.id !== action.id), action]);
  const dismiss = (id: string) => setFailed(previous => previous.filter(a => a.id !== id));
  const allowed = useRef(false); allowed.current = ready && !locked;
  useEffect(() => {
    if (ready && !locked) void listMachines().then(({ machines, activeId }) => Promise.all(backgroundMachines(machines, activeId).map(m => registerPush(credsOf(m) as Creds)))).catch(() => {});
  }, [ready, locked]);
  useEffect(() => {
    if (Platform.OS === "web") return;
    void Notifications.setNotificationCategoryAsync("loom-reply", [{ identifier: "reply", buttonTitle: "Reply", textInput: { submitButtonTitle: "Send", placeholder: "Reply to this chat" }, options: { opensAppToForeground: true, isAuthenticationRequired: true } }]).catch(() => {});
    const seen = new Set<string>();
    const receive = (r: Notifications.NotificationResponse | null) => {
      if (!r || r.actionIdentifier !== "reply" || !r.userText?.trim()) return;
      const id = r.notification.request.identifier;
      if (seen.has(id)) return; seen.add(id);
      setPending(p => [...p, { id, text: r.userText!, data: r.notification.request.content.data }]);
    };
    const sub = Notifications.addNotificationResponseReceivedListener(receive);
    void Notifications.getLastNotificationResponseAsync().then(receive).catch(() => {});
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!allowed.current || !pending.length) return;
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      const result = failedReply(pending);
      if (result.failed) {
        keepFailed(result.failed); setPending(current => current.filter(a => a.id !== pending[0]!.id)); lastReplyError.set("");
        void Notifications.clearLastNotificationResponseAsync().catch(() => {});
      } else retry = setTimeout(() => { if (live) setPending(current => [...current.filter(a => a.id !== pending[0]!.id), result.pending[result.pending.length - 1]!]); }, 4000);
    };
    void (async () => {
      const action = pending[0]!;
      const { machines } = await listMachines();
      const identities = await Promise.all(machines.map(async m => ({ m, id: await kv.get("loom.push-client." + m.token) })));
      const machine = notificationMachine(identities, action.data);
      if (!live || !allowed.current) return;
      if (!machine) {
        later(); return;
      }
      // The resolver validated this pairing, including the unique-name upgrade fallback.
      const id = String(action.data.clientId ?? machine.token);
      const item = notificationReply({ ...action, data: { ...action.data, clientId: id } }, id);
      if (!item) throw new Error("Unsupported notification reply");
      const q = await outbox(credsOf(machine) as Creds);
      if (!live || !allowed.current) return;
      item.id = "notification-" + await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, id + ":" + action.id);
      if (!live || !allowed.current) return;
      if (!q.items.some(i => i.id === item.id)) await q.add(item);
      await q.flush(() => live && allowed.current && AppState.currentState === "active");
      if (live) {
        lastReplyError.set("");
        setPending(p => p.slice(1));
        void Notifications.clearLastNotificationResponseAsync().catch(() => {});
      }
    })().catch(() => { if (live) later(); });
    return () => { live = false; clearTimeout(retry); };
  }, [pending, ready, locked]);
  // Replies to a non-active computer need the same reconnect retries as the
  // selected computer. Each queue retains its own credentials and receipts.
  useEffect(() => {
    if (!ready || locked) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    const flush = async () => {
      if (running || !live) return;
      clearTimeout(timer); running = true;
      let queued = false;
      try {
        if (AppState.currentState === "active") {
          const { machines } = await listMachines();
          await Promise.all(machines.map(async m => {
            const q = await outbox(credsOf(m) as Creds);
            await q.flush(() => live && allowed.current && AppState.currentState === "active");
            queued ||= q.items.length > 0;
          }));
        }
      } catch { /* Saved queues are retried on the next connection check. */ }
      finally { running = false; if (live) timer = setTimeout(() => void flush(), queued ? 4000 : 8000); }
    };
    void flush();
    const sub = AppState.addEventListener("change", state => { if (state === "active") void flush(); });
    return () => { live = false; clearTimeout(timer); sub.remove(); };
  }, [ready, locked]);
  return { failed, dismiss };
}
