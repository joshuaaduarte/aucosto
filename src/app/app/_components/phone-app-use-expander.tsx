"use client";

// Time → Phone: a header line with a toggle that opens the app use setup
// (Settings' PhoneAppUsePanel, passed in as `panel`) in place, so setting it
// up or changing it never means leaving the page. Opens by itself when the
// URL ends in #phone-app-use.

import { useEffect, useState, type ReactNode } from "react";

export function PhoneAppUseExpander({
  header,
  toggleLabel,
  body,
  panel,
}: {
  header: ReactNode;
  toggleLabel: string;
  body?: ReactNode;
  panel: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // Follows a deep link once on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (window.location.hash === "#phone-app-use") setOpen(true);
  }, []);

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">{header}</div>
        <button
          type="button"
          className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem]"
          aria-expanded={open}
          aria-controls="phone-app-use"
          onClick={() => setOpen((value) => !value)}
          style={{ color: "var(--text-muted)" }}
        >
          {open ? "Close" : toggleLabel}
        </button>
      </div>
      {body}
      {open ? (
        <div id="phone-app-use" className="mt-3 border-t pt-3" style={{ borderColor: "var(--border-faint)" }}>
          {panel}
        </div>
      ) : null}
    </>
  );
}
