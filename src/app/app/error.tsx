"use client";

// Error boundary for tool pages — degrade, don't die (docs/lessons.md #2–#4).
// Keeps the sidebar/tab bar alive and offers a retry instead of Next's raw
// crash screen.
import { useEffect } from "react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app] page render failed", error);
  }, [error]);

  // A tap whose save never reached the server lands here too. Browsers word
  // it differently: Chrome "Failed to fetch", Safari "Load failed".
  const connection = /failed to fetch|load failed|networkerror|network connection/i.test(error.message);

  return (
    <div className="fade-in flex flex-col items-start gap-4 py-10">
      <h1 className="text-[1.25rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
        {connection ? "That didn't reach Aucosto" : "This page hit an error"}
      </h1>
      <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
        {connection
          ? "The connection dropped, so your last tap may not have saved. Go back and check it."
          : "Everything you saved is safe. The page just failed to load."}
        {error.digest ? ` (ref ${error.digest})` : ""}
      </p>
      <button type="button" className="btn-ink" onClick={reset}>
        {connection ? "Back to the page" : "Try again"}
      </button>
    </div>
  );
}
