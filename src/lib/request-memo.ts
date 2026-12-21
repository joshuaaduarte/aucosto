import { cache } from "react";

// Per-request memo for server reads. Today alone used to ask the database
// for the same rows several times in one page load (the task list five
// times, the running timer six, phone-open events six), because each loader
// fetches what it needs on its own. Wrapping a read here makes repeat calls
// with the same arguments, in the same page render, share one query.
//
// Scope: React's `cache()` gives each server render its own store; outside a
// render (route handlers, scripts, tests) every call gets a fresh store, so
// nothing is memoized there. Any write that goes through `recordEvent` clears
// the store (see `forgetRequestReads`), so a read after a write in the same
// render (the hub's daily task sink, say) sees fresh rows.
//
// Arguments are keyed with JSON.stringify: pass plain values (ids, numbers,
// Dates, small option objects). Results are shared between callers, so
// callers must not mutate them; arrays are handed out as shallow copies to
// keep the common `.sort()` safe.

const store = cache(() => new Map<string, Promise<unknown>>());

export function memoPerRequest<A extends unknown[], R>(
  name: string,
  read: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  return (...args: A): Promise<R> => {
    const reads = store();
    const key = `${name}:${JSON.stringify(args)}`;
    let pending = reads.get(key) as Promise<R> | undefined;
    if (!pending) {
      pending = read(...args);
      reads.set(key, pending);
      // A failed read is not kept: the next caller tries again.
      pending.catch(() => {
        if (reads.get(key) === pending) reads.delete(key);
      });
    }
    return pending.then((value) => (Array.isArray(value) ? ([...value] as R) : value));
  };
}

/**
 * A read this render has already started, or undefined. For a narrower read
 * that can take its answer from a wider one instead of asking again.
 */
export function pendingRequestRead<R>(name: string, args: unknown[]): Promise<R> | undefined {
  return store().get(`${name}:${JSON.stringify(args)}`) as Promise<R> | undefined;
}

/** Drop every memoized read in this render (called after each write). */
export function forgetRequestReads(): void {
  store().clear();
}
