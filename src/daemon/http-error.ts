/** Expected request failures, safe to show without an internal stack trace. */
export class HttpError extends Error {
  constructor(public readonly status: number, message: string) { super(message); this.name = "HttpError"; }
}

/** Narrow compatibility fallback for missing targets at older throw sites. */
export function requestError(error: unknown): HttpError | null {
  if (error instanceof HttpError) return error;
  if (!(error instanceof Error)) return null;
  const message = error.message.replace(/ — run loom init first$/, "");
  const target = /^(unknown (?:agent|chat) "[^"]*")(?: in project "[^"]*")?$/.exec(message);
  if (target) return new HttpError(400, target[1]!);
  if (/^unknown (?:project|run|trigger) "[^"]*"$/.test(message)) return new HttpError(404, message);
  return null;
}
