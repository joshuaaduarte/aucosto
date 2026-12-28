"use client";

// "Next time, start with…": the one optional line after a project's timer
// stops. Mounted once in the app layout, because the timer bar itself is gone
// the moment the timer stops. Stop buttons call `askNextTime` with what the
// stop action returned. Leaving it empty costs one tap.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { NEXT_TIME_MAX } from "@/lib/next-time";
import { saveNextTimeAction } from "../projects/next-time-actions";
import { NOT_SAVED, showToast } from "./app-toast";

const ASK_EVENT = "aucosto:next-time";

export type StoppedProject = { projectId: string; projectName: string };
type Ask = StoppedProject & { stopped: string | null };

/** `stopped` says what just happened ("Stopped Dash after 1:02:10"); a plain toast when there's nothing to ask. */
export function askNextTime(project: StoppedProject | null, stopped: string | null = null) {
  if (project) window.dispatchEvent(new CustomEvent<Ask>(ASK_EVENT, { detail: { ...project, stopped } }));
  else if (stopped) showToast({ message: stopped });
}

export function NextTimeAsk() {
  const router = useRouter();
  const [project, setProject] = useState<Ask | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onAsk = (event: Event) => {
      setText("");
      setProject((event as CustomEvent<Ask>).detail);
    };
    window.addEventListener(ASK_EVENT, onAsk);
    return () => window.removeEventListener(ASK_EVENT, onAsk);
  }, []);

  if (!project) return null;

  const save = async () => {
    setBusy(true);
    try {
      const result = await saveNextTimeAction(project.projectId, text);
      if (!result.ok) {
        showToast({ message: result.error });
        return;
      }
      setProject(null);
      showToast({
        message: `Saved for ${project.projectName}`,
        onUndo: () => saveNextTimeAction(project.projectId, result.before),
      });
      router.refresh();
    } catch {
      showToast({ message: NOT_SAVED });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="pointer-events-none fixed inset-x-0 flex justify-center px-2 pb-2 lg:px-4"
      style={{
        zIndex: 42,
        bottom:
          "max(calc(var(--mobile-tabbar-height, 0px) + var(--timer-bar-height, 0px) + var(--safe-area-bottom, 0px)), var(--keyboard-inset, 0px))",
      }}
    >
      <form
        aria-label={`Where to start ${project.projectName} next time`}
        className="pointer-events-auto w-full space-y-2 rounded-2xl border p-3 lg:max-w-[26rem]"
        style={{ background: "var(--bg-page)", borderColor: "var(--border-soft)", boxShadow: "var(--shadow-pop)" }}
        data-testid="next-time-ask"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) void save();
        }}
      >
        {project.stopped ? (
          <p className="text-[0.75rem]" role="status" style={{ color: "var(--text-muted)" }}>
            {project.stopped}
          </p>
        ) : null}
        <label className="block text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
          {project.projectName}: next time, start with…
          <input
            className="field mt-1.5 w-full"
            value={text}
            maxLength={NEXT_TIME_MAX}
            enterKeyHint="done"
            placeholder="the thing you were in the middle of"
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <div className="flex justify-end gap-1.5">
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => setProject(null)}>
            Skip
          </button>
          <button type="submit" className="btn-ink" disabled={busy || !text.trim()}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
