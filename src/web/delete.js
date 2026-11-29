import { toast } from './notifications.js';

export function deleteGone(promise) {
  return promise.catch(error => { if (error.status !== 404) throw error; });
}
const pending = new Map();
export const deletionPending = key => pending.has(key);
// State survives redraws. Requests are keepalive so pagehide can commit them.
export function undoableDelete(key, message, remove, refresh) {
  if (pending.has(key)) return;
  const entry = { timer: null, committing: false, commit };
  pending.set(key, entry);
  function commit() {
    if (entry.committing) return;
    entry.committing = true; clearTimeout(entry.timer);
    toast('Removing item…');
    return deleteGone(remove()).then(() => {
      pending.delete(key); refresh(); toast(message);
    }, () => {
      pending.delete(key); refresh(); toast("Couldn't remove the item. Try again.");
    });
  }
  entry.timer = setTimeout(commit, 6000);
  toast(message + ' · Undo available for 6 seconds', { label: 'Undo', active: () => pending.get(key) === entry && !entry.committing, run() {
    if (entry.committing) return;
    clearTimeout(entry.timer); pending.delete(key); refresh(); toast('Deletion undone');
  } });
  refresh();
}
window.addEventListener('pagehide', () => { for (const entry of pending.values()) void entry.commit(); });
