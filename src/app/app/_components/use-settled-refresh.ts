"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

/**
 * router.refresh() that always lands. The new page can arrive and then sit
 * unshown until something else on screen changes (seen 2026-12-21: a save
 * kept its old number until the next keystroke), so two small state changes
 * follow the refresh and let React finish it.
 */
export function useSettledRefresh(): () => void {
  const router = useRouter();
  const [, nudge] = useState(0);
  return useCallback(() => {
    router.refresh();
    for (const ms of [400, 1500]) setTimeout(() => nudge((n) => n + 1), ms);
  }, [router]);
}
