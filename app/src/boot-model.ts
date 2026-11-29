/** Bound restoration without letting a late computer response navigate the app. */
export function restoreLocation<T>(load: () => Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    void Promise.resolve().then(load).then(value => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(null); });
  });
}
