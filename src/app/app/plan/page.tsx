import Link from "@/components/app-link";
import { Card, PageHeader, SectionLabel, Segmented } from "@/components/ui";
import {
  defaultSlotsForDay,
  resolvePlanMode,
  startOfDay,
} from "@/lib/day-plan";
import { toBuiltDayView } from "@/lib/built-day-view";
import { builtSummary } from "@/lib/day-builder";
import { buildDays, BUILD_DAYS_MAX, getAutoPlan } from "@/lib/day-builder-data";
import { localDayKey } from "@/lib/plan-baseline";
import { getDayDraft } from "@/lib/services/day-draft";
import { listCalendarItems } from "@/lib/services/calendar";
import { dayWorkload, planLoadNotes, workloadInputs, type PlanLoadNote } from "@/lib/plan-load";
import type { AdviceId } from "@/lib/research";
import { Why } from "@/components/ui/why";
import { placesOnDay } from "@/lib/job-switch";
import { travelNotes } from "@/lib/places-travel";
import { getJobSwitch } from "@/lib/services/job-switch";
import { listSavedPlaces } from "@/lib/services/places";
import { listPlannedBlocks } from "@/lib/services/day-plan";
import { getRunningEntry } from "@/lib/services/time";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { getKnownNamesForClient } from "@/lib/services/activity-names";
import { CopyDay } from "./copy-day";
import { ConfirmList, type ConfirmBlock } from "./confirm-list";
import { PlanForm } from "./plan-form";
import { BuiltDayList } from "./built-day";
import { PlanWeek, type PlanWeekDay } from "./plan-week";

export const dynamic = "force-dynamic";

// The plan screen has exactly two jobs, and which one it shows is decided by
// the data and the clock, never by a tab: if today already has a plan, confirm
// it; if the day still has runway, shape today; otherwise shape tomorrow.
// Both push nudges deep-link straight here. `?day=` plans any of the next
// seven days. The plan itself is worked out by rules (src/lib/day-builder.ts).

function timeLabel(date: Date): string {
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

const LOAD_NOTE_WHY: Record<PlanLoadNote["key"], AdviceId> = {
  cap: "block-cap",
  buffer: "breather",
  rest: "planned-rest",
};

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const [userId, { day: dayParam }] = await Promise.all([resolveActiveUserId(), searchParams]);
  const now = new Date();
  const days = Array.from({ length: BUILD_DAYS_MAX }, (_, index) => startOfDay(now, index));
  const asked = days.findIndex((day) => localDayKey(day) === dayParam);

  const todayBlocks = await listPlannedBlocks(userId, startOfDay(now));
  const usual = resolvePlanMode({ now, hasPlanToday: todayBlocks.length > 0 });
  const mode: { kind: "confirm" | "plan"; dayOffset: number } =
    asked === -1 || (asked === 0 && usual.kind === "confirm") ? usual : { kind: "plan", dayOffset: asked };

  const [targetBlocks, running, knownNames] = await Promise.all([
    mode.kind === "plan" && mode.dayOffset > 0
      ? listPlannedBlocks(userId, startOfDay(now, mode.dayOffset))
      : Promise.resolve(todayBlocks),
    getRunningEntry(userId),
    mode.kind === "plan" ? getKnownNamesForClient(userId, now) : Promise.resolve(undefined),
  ]);

  const confirmBlocks: ConfirmBlock[] = todayBlocks
    .slice()
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .map((block) => ({
      id: block.id,
      title: block.title,
      timeLabel: timeLabel(block.startsAt),
      confirmed: block.confirmed,
    }));

  const targetDay = startOfDay(now, mode.dayOffset);
  // Everything on the target day except mirrored calendars counts toward the
  // load: blocks filed by the assistant are not "plan" blocks but still fill it.
  const dayItems = (
    await listCalendarItems(userId, { from: targetDay, to: startOfDay(now, mode.dayOffset + 1) }).catch(() => [])
  ).filter((item) => !item.allDay);
  const loadNotes: Array<{ key: string; line: string; why?: AdviceId }> = planLoadNotes(
    dayItems
      .filter((item) => item.sourceTool !== "feed" && item.sourceTool !== "phone")
      .map((item) => ({ title: item.title, startsAt: item.startsAt, endsAt: item.endsAt })),
  ).map((note) => ({ ...note, why: LOAD_NOTE_WHY[note.key] }));
  // How full the day is, first: hours planned vs open (the cap note below
  // names the block count, so the line leaves it out).
  const workload = dayWorkload({ ...workloadInputs(dayItems, targetDay), day: targetDay, now });
  if (workload) {
    loadNotes.unshift({ key: "workload", line: workload.line.replace(/ · \d+ blocks \(cap \d+\)$/, "") });
  }
  // Drives between places count too, mirrored calendars included (a meeting
  // across town still needs the drive). Places: /app/places.
  const [savedPlaces, jobSwitch] = await Promise.all([listSavedPlaces(userId), getJobSwitch(userId)]);
  const travel = travelNotes(
    dayItems.map((item) => ({ title: item.title, startsAt: item.startsAt, endsAt: item.endsAt, location: item.location })),
    placesOnDay(savedPlaces, jobSwitch, localDayKey(targetDay)),
  );
  travel.forEach((note, index) => loadNotes.push({ key: `travel-${index}`, line: note.line }));
  // What's there already, so the form never looks like an empty day.
  // Blocks planned on this screen are left out: the form below edits them.
  const editable = new Set(targetBlocks.map((block) => block.id));
  const onTheDay = dayItems
    .filter((item) => !editable.has(item.id))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  // The day built by rules, the week after it, and days to copy.
  const [built, week, autoPlan, draft] = await Promise.all([
    mode.kind === "plan"
      ? buildDays(userId, targetDay, { now })
          .then(([day]) => day ?? null)
          .catch((error) => {
            console.error("[plan] could not build the day", error);
            return null;
          })
      : null,
    buildDays(userId, startOfDay(now, 1), { days: BUILD_DAYS_MAX - 1, now, skipPlanned: true }).catch((error) => {
      console.error("[plan] could not build the week", error);
      return [];
    }),
    getAutoPlan(userId),
    mode.kind === "plan" && mode.dayOffset < 2 ? getDayDraft(userId, targetDay) : null,
  ]);
  const builtView = built ? toBuiltDayView(built, now) : null;
  const weekDays = week.flatMap((day): PlanWeekDay[] => {
    const rows = day.rows.filter((row) => row.picked);
    if (rows.length === 0) return [];
    return [
      {
        day: day.day,
        label: new Date(`${day.day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
        count: rows.length,
        summary: builtSummary(rows),
      },
    ];
  });
  const dayName =
    mode.dayOffset === 0
      ? "today"
      : targetDay.toLocaleDateString("en-US", { weekday: "long" });

  // "Today's plan" would repeat the title, so the confirm view has no eyebrow.
  const eyebrow =
    mode.kind === "confirm"
      ? undefined
      : mode.dayOffset === 0
        ? "Shape the day"
        : mode.dayOffset === 1
          ? "Tonight"
          : "Ahead";

  const heading =
    mode.kind === "confirm"
      ? "Here's the day"
      : mode.dayOffset === 0
        ? "What matters today?"
        : `Plan ${dayName}`;

  const lede =
    mode.kind === "confirm"
      ? "You set these already. Confirm them, or start one now."
      : "Worked out from your week, your goals and what's due. Untick anything.";

  const planForm = (
    <PlanForm
      knownNames={knownNames}
      target={mode.dayOffset === 0 ? "today" : "tomorrow"}
      slots={defaultSlotsForDay({ now, dayOffset: mode.dayOffset === 0 ? 0 : 1 })}
      initial={targetBlocks
        .slice()
        .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
        .map((block) => ({
          title: block.title,
          startHour: block.startsAt.getHours(),
          durationMinutes: Math.max(
            5,
            Math.round(
              (block.endsAt.getTime() - block.startsAt.getTime()) / 60000,
            ),
          ),
        }))}
    />
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Plan"
        eyebrow={eyebrow}
        subtitle={
          <>
            <span className="font-semibold" style={{ color: "var(--text)" }}>
              {heading.endsWith("?") ? heading : `${heading}.`}
            </span>{" "}
            {lede}
          </>
        }
      />

      <div className="max-w-lg space-y-6">
        <Segmented
          aria-label="Day to plan"
          value={localDayKey(targetDay)}
          options={days.map((day, index) => ({
            value: localDayKey(day),
            label: index === 0 ? "Today" : day.toLocaleDateString("en-US", { weekday: "short" }),
            href: `/app/plan?day=${localDayKey(day)}`,
          }))}
        />
        {loadNotes.length > 0 ? (
          <Card
            as="ul"
            padding="sm"
            className="space-y-1.5 text-[0.8125rem]"
            style={{ color: "var(--text-muted)" }}
            data-testid="plan-load-notes"
          >
            {loadNotes.map((note) => (
              <li key={note.key}>
                {note.line}
                {note.why ? <Why id={note.why} /> : null}
              </li>
            ))}
          </Card>
        ) : null}

        {mode.kind === "confirm" ? (
          <ConfirmList
            blocks={confirmBlocks}
            runningLabel={running?.label ?? null}
          />
        ) : (
          <>
          {builtView ? (
            <Card as="section" padding="none" className="px-4 py-3.5">
              <h2 className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
                {built?.planned && builtView.rows.length > 0 ? `What could still go on ${dayName}` : `A plan for ${dayName}`}
              </h2>
              <div className="mt-1">
                <BuiltDayList key={`${builtView.day}-${builtView.rows.length}`} view={builtView} why={<Why id="built-day" />} />
              </div>
            </Card>
          ) : null}
          {draft && !draft.away ? (
            <CopyDay
              target={mode.dayOffset === 0 ? "today" : "tomorrow"}
              days={draft.copyDays.map((option) => ({
                day: option.day,
                label: option.date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
                blocks: option.blocks.map((block) => ({
                  id: block.id,
                  title: block.title,
                  window: `${timeLabel(block.startsAt)}–${timeLabel(block.endsAt)}`,
                  repeats: block.repeats,
                })),
              }))}
            />
          ) : null}
          {onTheDay.length > 0 ? (
            <Card as="section" padding="sm" data-testid="plan-on-the-day">
              <div className="flex items-baseline justify-between gap-3">
                <SectionLabel as="h2">Already on {dayName}</SectionLabel>
                <Link
                  href={`/app/calendar?view=1d&day=${localDayKey(targetDay)}`}
                  className="text-[0.8125rem] hover:underline"
                  style={{ color: "var(--text-muted)" }}
                >
                  Open in Calendar
                </Link>
              </div>
              <ul className="mt-1 divide-y" style={{ borderColor: "var(--border-faint)" }}>
                {onTheDay.map((item) => (
                  <li key={item.id} className="flex gap-3 py-1.5 text-[0.875rem]">
                    <span className="tabular w-[4.75rem] shrink-0" style={{ color: "var(--text-faint)" }}>
                      {timeLabel(item.startsAt)}
                    </span>
                    <span className="min-w-0 [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
                      {item.title}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          {mode.dayOffset > 1 ? null : (onTheDay.length >= 4 || (builtView?.rows.length ?? 0) > 0) && targetBlocks.length === 0 ? (
            <details>
              <summary className="btn-ghost inline-flex cursor-pointer list-none">Write your own</summary>
              <div className="mt-3">{planForm}</div>
            </details>
          ) : (
            planForm
          )}
          </>
        )}

        <PlanWeek key={weekDays.map((day) => day.day).join()} days={weekDays} auto={autoPlan} />

        <div className="pt-2">
          <Link
            href="/app"
            className="text-[0.8125rem] font-medium"
            style={{ color: "var(--text-faint)" }}
          >
            ← Back to today
          </Link>
        </div>
      </div>
    </div>
  );
}
