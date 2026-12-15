"use client";

import { useState } from "react";

export function CopyKeyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-ink w-full"
      data-testid="copy-mac-key"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
      }}
    >
      {copied ? "Copied. You can close this page." : "Copy"}
    </button>
  );
}
