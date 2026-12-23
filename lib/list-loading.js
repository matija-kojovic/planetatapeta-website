// Joining groups of designs into one list, for components/shop/DesignBrowser.js.
import { PAGE_SIZE } from "./search.js";

/**
 * Shortest time from the start of a request to its result: the loader is on screen
 * for at least 200 ms, plus the frame or so it takes to appear.
 */
export const MIN_LOADER_MS = 220;

/** Resolves once `ms` have passed since `start` (performance.now()); rejects at once when the signal aborts. */
export function atLeast(ms, start, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const left = ms - (performance.now() - start);
    if (left <= 0) return resolve();
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, Math.ceil(left));
    signal.addEventListener("abort", stop, { once: true });
  });
}

/** Where the next group starts. Counted on the server, so repeats dropped below still move it. */
export const nextOffset = (list) => list.next ?? list.offset + list.items.length;

/** The list with one more group; a design that is already in it is not added again. */
export function appendGroup(list, group) {
  const seen = new Set(list.items.map((d) => d.id));
  const fresh = group.items.filter((d) => !seen.has(d.id));
  return {
    ...list,
    items: [...list.items, ...fresh],
    total: group.total,
    more: group.more && group.items.length > 0, // an empty group ends the list, whatever the count says
    next: nextOffset(list) + PAGE_SIZE,
    added: fresh.length,
  };
}
