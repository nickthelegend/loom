/** Return the main window only after its app has loaded; coalesce relaunches. */
export function mainWindowLifecycle(getWindow, createWindow) {
  let opening;
  return async function liveMain() {
    if (opening) return opening;
    const current = getWindow();
    if (current && !current.isDestroyed()) return current;
    opening = Promise.resolve().then(createWindow).then(() => getWindow());
    try { return await opening; } finally { opening = null; }
  };
}
