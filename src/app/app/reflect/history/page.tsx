import Link from "@/components/app-link";
import {
  MOOD_SCALE,
  RATING_FIELDS,
  isAssistantNote,
  moodColor,
  moodEmoji,
  summarizeSnapshot,
} from "@/lib/reflect";
import {
  listReflections,
  type DailyReflectionRecord,
} from "@/lib/services/reflect";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { PageHeader, SectionLabel } from "@/components/ui";

export const dynamic = "force-dynamic";

function formatDateKey(dateKey: string): string {
  return new Date(`${dateKey}T12:00:00`).toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export default async function ReflectHistoryPage() {
  const userId = await resolveActiveUserId();
  const rows = await listReflections(userId, { limit: 90 });
  // Days he looked back on, apart from note-only rows an assistant left.
  const reflections = rows.filter((row) => !isAssistantNote(row));
  const assistantNotes = rows.filter(isAssistantNote);

  return (
    <div className="space-y-8">
      <PageHeader
        title="History"
        backHref="/app/reflect"
        backLabel="Reflect"
      />

      <div className="max-w-[40rem]">
      {reflections.length === 0 ? (
        <p className="fade-in-delay-1 text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
          No reflections yet. The first one takes about a minute —{" "}
          <Link
            href="/app/reflect"
            className="font-medium underline underline-offset-2"
            style={{ color: "var(--text)" }}
          >
            reflect on today
          </Link>
          .
        </p>
      ) : (
        <ul className="fade-in-delay-1 space-y-2">
          {reflections.map((reflection) => (
            <HistoryRow key={reflection.id} reflection={reflection} />
          ))}
        </ul>
      )}
      {assistantNotes.length > 0 ? (
        <details className="fade-in-delay-1 mt-6">
          <summary
            className="cursor-pointer list-none text-[0.8125rem] font-medium"
            style={{ color: "var(--text-muted)" }}
          >
            {assistantNotes.length} note{assistantNotes.length === 1 ? "" : "s"} from your assistant
            <span className="ml-1.5 font-normal" style={{ color: "var(--text-faint)" }}>
              not reflections, kept out of the list above
            </span>
          </summary>
          <ul className="mt-2 space-y-2">
            {assistantNotes.map((note) => (
              <li
                key={note.id}
                className="rounded-lg border px-3.5 py-2.5"
                style={{ borderColor: "var(--border-faint)", background: "var(--bg-page)" }}
              >
                <p className="text-[0.75rem] font-medium" style={{ color: "var(--text-faint)" }}>
                  {formatDateKey(note.dateKey)}
                </p>
                <p
                  className="mt-0.5 whitespace-pre-line text-[0.8125rem] leading-[1.55]"
                  style={{ color: "var(--text-muted)" }}
                >
                  {note.freeNotes}
                </p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      </div>
    </div>
  );
}

function HistoryRow({ reflection }: { reflection: DailyReflectionRecord }) {
  const ratings: Array<{ label: string; value: number | null }> = RATING_FIELDS.map(
    ({ field, label }) => ({ label, value: reflection[field] }),
  );
  const prose = [
    { label: "What went well", text: reflection.wentWell },
    { label: "Carry forward", text: reflection.carryForward },
    { label: "Notes", text: reflection.freeNotes },
  ].filter((section) => section.text && section.text.trim().length > 0);

  return (
    <li
      className="rounded-lg border"
      style={{
        borderColor: "var(--border-faint)",
        background: "var(--bg-page)",
        borderLeft: `3px solid ${moodColor(reflection.mood)}`,
      }}
    >
      <details>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-3">
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="text-[1.125rem]" aria-hidden>
              {moodEmoji(reflection.mood)}
            </span>
            <span
              className="truncate text-[0.875rem] font-medium"
              style={{ color: "var(--text)" }}
            >
              {formatDateKey(reflection.dateKey)}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {ratings.map((rating) => (
              <span
                key={rating.label}
                title={`${rating.label}: ${MOOD_SCALE.find((s) => s.value === rating.value)?.label ?? rating.value ?? "not rated"}`}
                className="inline-flex items-center gap-1 text-[0.6875rem] tabular"
                style={{ color: "var(--text-faint)" }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: moodColor(rating.value) }}
                  aria-hidden
                />
                {rating.value ?? "–"}
              </span>
            ))}
          </span>
        </summary>

        <div
          className="space-y-3 border-t px-3.5 py-3"
          style={{ borderColor: "var(--border-faint)" }}
        >
          {reflection.contextSnapshot ? (
            <p className="text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
              {summarizeSnapshot(reflection.contextSnapshot)}
            </p>
          ) : null}
          {prose.length === 0 ? (
            <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              Ratings only — no notes that day.
            </p>
          ) : (
            prose.map((section) => (
              <div key={section.label}>
                <SectionLabel>{section.label}</SectionLabel>
                <p
                  className="mt-0.5 whitespace-pre-line text-[0.875rem] leading-[1.55]"
                  style={{ color: "var(--text-muted)" }}
                >
                  {section.text}
                </p>
              </div>
            ))
          )}
        </div>
      </details>
    </li>
  );
}
