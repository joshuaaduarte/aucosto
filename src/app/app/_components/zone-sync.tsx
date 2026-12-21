"use client";

// Tells the server when this phone is in another time zone than the one the
// app is running in (landing in Dallas, coming home). Checked on open and
// whenever the app returns to the front. The server ignores computers.

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { isPhoneUserAgent } from "@/lib/server-zone";
import { reportPhoneZoneAction } from "../zone-actions";

export function ZoneSync({ serverZone }: { serverZone: string }) {
  const router = useRouter();

  useEffect(() => {
    if (!isPhoneUserAgent(navigator.userAgent)) return;
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!zone || zone === serverZone) return;
      busy = true;
      try {
        if ((await reportPhoneZoneAction(zone)).changed) router.refresh();
      } catch {
        // Offline (still on the plane): the next return to the app tries again.
      } finally {
        busy = false;
      }
    };
    void check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [router, serverZone]);

  return null;
}
