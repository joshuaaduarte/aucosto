// Runs in the browser before the app starts. Next calls the export below when
// any navigation begins (a link, router.push, back or forward); the page stage
// (src/app/app/_components/page-stage.tsx) listens to show a skeleton when the
// next page takes long.

import { NAVIGATION_START, type NavigationStart } from "@/lib/page-transition";

export function onRouterTransitionStart(url: string) {
  window.dispatchEvent(new CustomEvent<NavigationStart>(NAVIGATION_START, { detail: { url } }));
}
