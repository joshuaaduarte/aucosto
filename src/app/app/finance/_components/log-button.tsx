"use client";

// "Log spending" on the Finance page: opens the same quick-capture sheet as
// the "+" tab. `autoOpen` (from ?add=1, used by the iPhone home-screen
// shortcut and old links) opens it once on arrival.

import { useEffect, useRef } from "react";
import { AddButton } from "@/components/ui";
import { openQuickCapture } from "../../_components/quick-capture";

export function LogButton({ autoOpen = false, className = "" }: { autoOpen?: boolean; className?: string }) {
  const opened = useRef(false);
  useEffect(() => {
    if (!autoOpen || opened.current) return;
    opened.current = true;
    // Let the host mount its listener first.
    const t = window.setTimeout(() => openQuickCapture("spend"), 50);
    return () => window.clearTimeout(t);
  }, [autoOpen]);
  return <AddButton label="Log spending" onClick={() => openQuickCapture("spend")} className={className} />;
}
