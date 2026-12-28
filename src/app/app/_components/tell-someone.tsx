"use client";

// Opens the phone's share sheet with the message ready, or copies it. The
// person picks who and presses send; Aucosto never sends it.

import { showToast } from "./app-toast";

export function TellSomeone({ name, message, className = "btn-ghost" }: { name: string; message: string; className?: string }) {
  const tell = async () => {
    try {
      if (navigator.share) await navigator.share({ text: message });
      else {
        await navigator.clipboard.writeText(message);
        showToast({ message: `Copied. Paste it to ${name}.` });
      }
    } catch (error) {
      // Closing the share sheet is a choice, not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        showToast({ message: "Couldn't open sharing. Try again." });
      }
    }
  };
  return (
    <button type="button" className={className} onClick={() => void tell()}>
      Tell {name}
    </button>
  );
}
