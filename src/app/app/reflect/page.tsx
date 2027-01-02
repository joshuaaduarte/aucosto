import Link from "@/components/app-link";
import {
  dayKey,
  moodColor,
  reflectionDayLabel,
  summarizeSnapshot,
} from "@/lib/reflect";
import {
  buildReflectionSnapshot,
  getReflection,
  listRecentMoods,
} from "@/lib/services/reflect";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { ReflectionForm } from "./reflection-form";
import { PageHeader, SectionLabel } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ReflectPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const userId = await resolveActiveUserId();
  const now = new Date();
  const todayKey = dayKey(now);

  // Reflect on a specific day via ?date=YYYY-MM-DD (the hub's "reflect on
  // yesterday" prompt uses this). Guard the format and never let it run ahead
  // of today; default to today otherwise.
  const params = await searchParams;
  const targetKey =
    typeof params.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(params.date) &&
    params.date <= todayKey
      ? params.date
      : todayKey;
  const isToday = targetKey === todayKey;
  // Natural inline phrase for the targeted day ("today"/"yesterday"/"that
  // day"), used by the form's question + status copy so it never says "today"
  // while reflecting on an earlier day.
  const dayLabel = reflectionDayLabel(targetKey, todayKey);
  // The instant we snapshot "the day" from: now for today (the day so far),
  // end-of-day for a past day (the whole day). Parsed without a Z → LA local,
  // since the server runtime is pinned to LA.
  const snapshotAt = isToday ? now : new Date(`${targetKey}T23:59:59`);
  const targetDate = isToday ? now : new Date(`${targetKey}T12:00:00`);

  const [existing, context, recentMoods] = await Promise.all([
    getReflection(userId, targetKey),
    buildReflectionSnapshot(userId, snapshotAt),
    listRecentMoods(userId, { days: 7 }),
  ]);

  // "(est.) from iPhone" marks where an entry came from; it isn't a note.
  const ownNotes = context.entryNotes.filter((note) => !note.note.startsWith("(est.)"));

  // Last 7 day keys (oldest → today) for the mood-dot strip.
  const moodsByDay = Object.fromEntries(
    recentMoods.map((row) => [row.dateKey, row.mood]),
  );
  const last7Days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - (6 - index));
    return dayKey(day);
  });

  const targetLabel = targetDate.toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="space-y-8">
      <PageHeader
        title="Reflect"
        subtitle={
          <>
            {targetLabel}
            {!isToday ? (
              <>
                {" · "}
                <span className="font-medium" style={{ color: "var(--accent-strong)" }}>
                  Catching up on an earlier day
                </span>
              </>
            ) : null}
          </>
        }
        actions={
          <>
            <Link
              href="/app/reflect/history"
              className="flex items-center gap-1.5"
              title="Last 7 days of mood — tap for history"
              aria-label="Reflection history"
            >
              {last7Days.map((day) => {
                const mood = moodsByDay[day];
                return (
                  <span
                    key={day}
                    className="h-2.5 w-2.5 rounded-full"
                    style={{
                      background: mood ? moodColor(mood) : "transparent",
                      border: mood ? "none" : "1px solid var(--border)",
                    }}
                  />
                );
              })}
            </Link>
            <Link href="/app/reflect/history" className="btn-ghost shrink-0">
              History
            </Link>
          </>
        }
      />

      <div className="max-w-[40rem] space-y-8">
      {/* Auto-captured context: the day so far, plus session notes. */}
      <section
        className="fade-in-delay-1 rounded-xl px-4 py-4 sm:px-5"
        style={{
          background: "var(--bg-tint)",
          border: "1px solid var(--border-faint)",
        }}
      >
        <SectionLabel>{isToday ? "Today so far" : "That day"}</SectionLabel>
        <p
          className="mt-1 text-[1rem] font-medium leading-[1.55]"
          style={{ color: "var(--text)" }}
        >
          {summarizeSnapshot(context)}
        </p>
        {ownNotes.length > 0 ? (
          <div className="mt-3 max-h-44 space-y-2 overflow-y-auto pr-1">
            {ownNotes.map((note, index) => (
              <div
                key={`${note.label}-${index}`}
                className="rounded-md px-3 py-2"
                style={{ background: "var(--bg-page)" }}
              >
                <SectionLabel>{note.label}</SectionLabel>
                <p
                  className="mt-0.5 whitespace-pre-line text-[0.8125rem] leading-[1.5]"
                  style={{ color: "var(--text-muted)" }}
                >
                  {note.note}
                </p>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section className="fade-in-delay-2">
        <ReflectionForm
          existing={existing}
          dateKey={targetKey}
          dayLabel={dayLabel}
        />
      </section>

      <Link
        href="/app/reflect/decisions"
        className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-[0.875rem] hover:bg-bg-hover"
        style={{ borderColor: "var(--border-soft)", color: "var(--text)" }}
      >
        <span className="font-medium">Big decisions</span>
        <span style={{ color: "var(--text-muted)" }}>Write down what you expect</span>
      </Link>
      </div>
    </div>
  );
}
