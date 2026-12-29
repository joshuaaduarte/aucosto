// What shows the moment a watched app is opened, while its pause loads: the
// same frame and ring, so the real screen settles into it.

import { FaceRing, PauseFrame } from "./pause-frame";

export function PauseCover({ app }: { app: string }) {
  return (
    <PauseFrame>
      <div className="flex flex-1 flex-col items-center justify-center gap-5 pb-6" data-testid="pause-cover">
        <FaceRing progress={0} label="One moment">
          <div className="h-full w-full" style={{ background: "var(--bg-tint)" }} />
        </FaceRing>
        <div role="status">
          <p className="text-[1.875rem] font-semibold leading-tight" style={{ color: "var(--text)" }}>
            {app || "One moment"}
          </p>
          {app ? (
            <p className="mt-1.5 text-[0.9375rem]" style={{ color: "var(--text-muted)" }}>
              One moment
            </p>
          ) : null}
        </div>
      </div>
    </PauseFrame>
  );
}
