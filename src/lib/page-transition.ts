// Shared by src/instrumentation-client.ts (which hears every navigation start)
// and the page stage (which shows a skeleton when one takes long).

export const NAVIGATION_START = "aucosto:navigation-start";
export type NavigationStart = { url: string };

/** Quick pages never show a skeleton; a slower one does after this long. */
export const SKELETON_AFTER_MS = 250;

/** Does this navigation open another app page (not just a new tab, day or anchor on this one)? */
export function leavesPage(url: string, currentHref: string): boolean {
  let next: URL;
  const current = new URL(currentHref);
  try {
    next = new URL(url, current);
  } catch {
    return false;
  }
  if (next.origin !== current.origin || next.pathname === current.pathname) return false;
  return next.pathname === "/app" || next.pathname.startsWith("/app/");
}
