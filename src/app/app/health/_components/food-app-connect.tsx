"use client";

// For someone who counts calories in another app: one tap in the iPhone app
// lets Aucosto read eaten calories and water from Apple Health. Asked here,
// on its own, so nobody who doesn't count is ever asked. Renders nothing in a
// browser, and nothing once it's on.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  HEALTH_FOOD_KEY,
  extendedHealthOn,
  foodHealthOn,
  isNativeApp,
  readAndSendAppleHealth,
} from "../../_components/apple-health-read";

export function FoodAppConnect() {
  const router = useRouter();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    // Reads the device once after mount; there's no external store to subscribe to.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShow(isNativeApp() && !foodHealthOn());
  }, []);

  if (!show) return null;
  return (
    <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }} data-testid="food-app-connect">
      Count calories in another app?{" "}
      <button
        type="button"
        className="underline underline-offset-4"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setStatus(null);
          try {
            localStorage.setItem(HEALTH_FOOD_KEY, "1");
            await readAndSendAppleHealth({ lookbackDays: 30, extended: extendedHealthOn() });
            setStatus("Done. Its totals show here once that app writes to Apple Health.");
            router.refresh();
          } catch (error) {
            console.warn("[health] food read failed", error);
            localStorage.removeItem(HEALTH_FOOD_KEY);
            setStatus("That didn't go through. Try again in a moment.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Reading…" : "Read its totals from Apple Health"}
      </button>
      {status ? <span className="block">{status}</span> : null}
    </p>
  );
}
