import type { Creds } from "../api";
/** Shared wording for foreground and background requests. */
export function explain(error: unknown, creds: Pick<Creds, "relay">, timeoutMs = 15000): Error {
  if (error instanceof Error && "status" in error) return error;
  if (error instanceof Error && (error.name === "AbortError" || /timed? ?out/i.test(error.message))) return new Error(`timed out after ${Math.round(timeoutMs / 1000)}s`);
  if (error instanceof SyntaxError) return Object.assign(new Error("Your computer sent an unexpected answer. Check that Loom is running, then try again."), { unexpectedAnswer: true });
  return new Error(creds.relay
    ? "Can't reach your computer, directly or through Loom Cloud. Is Loom running there (loom up)?"
    : "Can't reach your computer. Is Loom running there (loom up), and is this phone on the same network?");
}
export async function responseBody(response: Response, creds: Pick<Creds, "relay">): Promise<Record<string, unknown>> {
  try {
    const body = await response.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new SyntaxError("Unexpected answer");
    return body;
  } catch (e) { throw explain(e instanceof Error && e.name === "AbortError" ? e : new SyntaxError("Unexpected answer"), creds); }
}
interface Connection {
  routeFor(creds: Creds): Promise<string>;
  sawDirect(creds: Creds): void;
  directFailed(creds: Creds): Promise<string>;
  relayClient(): Promise<{ request(method: string, path: string, options: { auth: string; body?: unknown; timeoutMs?: number }): Promise<{ status: number; body: unknown }> }>;
}
/** A background request must never bind or reset the foreground chat's connection. */
export function pairedApi(create: () => Connection, settle: <T>(creds: Creds, status: number, body: Record<string, unknown>) => Promise<T>) {
  const connections = new Map<string, Connection>();
  return async function request<T>(creds: Creds, path: string, init?: RequestInit, timeoutMs = 15000): Promise<T> {
    const key = JSON.stringify([creds.url, creds.token, creds.relay]);
    let connection = connections.get(key);
    if (!connection) { connection = create(); connections.set(key, connection); }
    const manager = connection;
    const relay = async () => {
      const client = await manager.relayClient().catch(e => { throw explain(e, creds, timeoutMs); });
      const result = await client.request(init?.method ?? "GET", path, { auth: `Bearer ${creds.token}`, ...(typeof init?.body === "string" ? { body: JSON.parse(init.body) } : {}), timeoutMs }).catch(e => { throw explain(e, creds, timeoutMs); });
      return settle<T>(creds, result.status, result.body as Record<string, unknown>);
    };
    if (creds.relay && await manager.routeFor(creds) === "cloud") return relay();
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response: Response;
      try { response = await fetch(creds.url + path, { ...init, signal: controller.signal, headers: { authorization: `Bearer ${creds.token}`, "content-type": "application/json", ...init?.headers } }); }
      catch (e) { if (creds.relay && await manager.directFailed(creds) === "cloud") return relay(); throw explain(controller.signal.aborted ? Object.assign(new Error(), { name: "AbortError" }) : e, creds, timeoutMs); }
      manager.sawDirect(creds);
      const result = await responseBody(response, creds);
      return settle<T>(creds, response.status, result);
    } finally { clearTimeout(timer); }
  };
}
