import { Fragment, type ReactNode } from "react";
import { resolveActiveUserId } from "@/lib/viewer-context";
import {
  getRunningEntry,
  listEntriesBetween,
  listRecentEntries,
} from "@/lib/services/time";
import {
  getDoItemSummary,
  listDoItems,
} from "@/lib/services/do";
import { listSuggestedTasksForNow, loadWorkTaskTest, okToSuggest } from "@/lib/services/work-hours";
import { listHabits } from "@/lib/services/habits";
import {
  getCalendarItemCategoryIds,
  listCalendarItems,
} from "@/lib/services/calendar";
import {
  listEntryProjectTags,
  listProjectPickerOptions,
} from "@/lib/services/projects";
import { listTimeCategories } from "@/lib/services/time-categories";
import { getTodayMorning, listSleepSessions } from "@/lib/services/rhythms";
import { formatDuration, formatHM, startOfToday, startOfWeek } from "@/lib/time";
import { formatRhythmDuration, rhythmDurationMinutes } from "@/lib/rhythms";
import {
  buildDailyStacks,
  clippedDurationMs,
  findDayGaps,
  findUntrackedGap,
  recentLabelsForCategory,
  summarizeCategoriesWindow,
  trackedCoverage,
} from "@/lib/time-insights";
import type { DayGap } from "@/lib/time-insights";
import { weeklyTrackedSparkline } from "@/lib/insights";
import { Sparkline } from "../insights/_components/charts";
import { categoryColor, normalizeCategory } from "@/lib/time-categories";
import { predictCurrentTimeOptions } from "@/lib/time-predictions";
import { suggestGapFills } from "@/lib/gap-suggestions";
import { EntryDeleteButton, EntryNoteIndicator } from "./entry-row";
import { AddEntryButton, EntryEditButton } from "./entry-editor";
import { GapBackfillCard } from "./gap-backfill-card";
import { DayStrip, type StripChip, type StripRow } from "./day-strip";
import { loadDayLedger } from "@/lib/day-ledger-data";
import { chipsWithEvidence, evidenceFor, evidenceLine } from "@/lib/project-evidence";
import { rememberedAnswer, ruleScope, ruleScopeLabel, withRemembered } from "@/lib/mac-memory";
import { loadMacMemory } from "@/lib/mac-memory-data";
import { loadDayEvidence } from "@/lib/project-evidence-data";
import { ledgerHeadline } from "@/lib/day-ledger";
import { ConfirmEventsCard } from "../_components/confirm-events-card";
import { PhoneChangesCard } from "../_components/phone-changes-card";
import { loadPhoneChangeRows } from "../_components/phone-changes-data";
import { loadConfirmRows } from "../_components/confirm-events-data";
import { TagProjectButton } from "./tag-project-button";
import { GapSlotRow } from "./gap-slot";
import { SleepWakeMarker } from "./sleep-wake-marker";
import { InsightsSection } from "./insights-section";
import { ManageCategories } from "./manage-categories";
import { QuickStartChips } from "./quick-start-chips";
import { RunningCard } from "./running-card";
import { StartForm } from "./start-form";
import { PipLaunchButton } from "./pip-launch-button";
import { loadPipState } from "../_components/pip-data";
import { CapturedTodaySection } from "./captured-today";
import { DurationsSection, pickDurationRows } from "./durations-section";
import { getLearnedDurations, getRunningTimerCheck } from "@/lib/services/time-durations";
import { getActivityJoinSuggestions } from "@/lib/services/activity-names";
import { SameActivityCard } from "../_components/same-activity-card";
import { timerCheckLine } from "@/lib/learned-durations";
import { getPhoneDaySummary, getPhoneNudgeView, summarizeAppUse } from "@/lib/services/phone";
import { headers } from "next/headers";
import { Why } from "@/components/ui/why";
import { PhoneTimeSection } from "./phone-time-section";
import { Card, PageHeader, ProjectChip, SectionLabel, Segmented, StatGrid, StatTile } from "@/components/ui";

export const dynamic = "force-dynamic";

function formatDayLabel(date: Date) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.round(
    (today.getTime() - target.getTime()) / (24 * 60 * 60 * 1000),
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return target.toLocaleDateString([], {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function formatShortTime(date: Date) {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function startOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function dayKey(date: Date) {
  return startOfDay(date).toISOString();
}

/**
 * Display day for a sleep-onset (bedtime) marker. Going to bed after midnight
 * but before 6am logically closes out the PREVIOUS calendar day's night, so we
 * bucket it there — otherwise a 12:15am bedtime jumps to the top of "Today"
 * instead of sitting with "Yesterday". Display-only; the stored timestamp is
 * never changed. Wake-up markers are bucketed by their actual wake day (a 5am
 * wake still belongs to that morning), so this shift applies to onset only.
 */
function sleepOnsetDay(startedAt: Date) {
  const day = startOfDay(startedAt);
  if (startedAt.getHours() < 6) {
    day.setDate(day.getDate() - 1);
  }
  return day;
}

/** "06:17" → "6:17 AM" (or null when unparseable). */
function formatClockString(hhmm: string | null) {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  if (h === undefined || m === undefined || !Number.isFinite(h) || !Number.isFinite(m)) {
    return null;
  }
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return formatShortTime(d);
}

type SleepMarker = {
  id: string;
  startedAt: Date;
  endedAt: Date | null;
  durationMinutes: number | null;
  wakeTime: string | null;
};

/**
 * Read-only sleep bookend — a day-boundary callout, not a list row. The
 * wake-up card reads as a warm sunrise (amber), the bedtime card as a cool
 * night sky (indigo), so morning vs. night is obvious at a glance. No actions,
 * no hover: purely informational context between time entries.
 */
function SleepMarkerRow({
  variant,
  sleep,
}: {
  variant: "bed" | "wake";
  sleep: SleepMarker;
}) {
  // Per-variant palette: sunrise (wake) vs. night sky (bed).
  const theme =
    variant === "wake"
      ? {
          emoji: "🌅",
          background:
            "linear-gradient(to right, rgba(120,53,15,0.35), rgba(180,83,9,0.15))",
          border: "1px solid rgba(251,191,36,0.25)",
          primary: "#fde68a", // amber-200
          secondary: "#d97706", // amber-600
        }
      : {
          emoji: "🌙",
          background:
            "linear-gradient(to right, rgba(30,27,75,0.6), rgba(49,46,129,0.25))",
          border: "1px solid rgba(99,102,241,0.3)",
          primary: "#c7d2fe", // indigo-200
          secondary: "#818cf8", // indigo-400
        };

  const dot = (
    <span aria-hidden className="px-2" style={{ color: theme.secondary, opacity: 0.6 }}>
      ·
    </span>
  );

  let content: ReactNode;
  if (variant === "bed") {
    content = (
      <>
        <span className="font-medium" style={{ color: theme.primary }}>
          Went to sleep
        </span>
        {dot}
        <span className="text-[0.75rem]" style={{ color: theme.secondary }}>
          {formatShortTime(sleep.startedAt)}
        </span>
      </>
    );
  } else {
    const wakeLabel = sleep.endedAt
      ? formatShortTime(sleep.endedAt)
      : formatClockString(sleep.wakeTime);
    const minutes =
      sleep.durationMinutes && sleep.durationMinutes > 0
        ? sleep.durationMinutes
        : sleep.endedAt
          ? rhythmDurationMinutes(sleep.startedAt, sleep.endedAt)
          : null;
    const durLabel = minutes ? formatRhythmDuration(minutes) : null;
    content = durLabel ? (
      <>
        <span className="font-medium" style={{ color: theme.primary }}>
          Slept {durLabel}
        </span>
        {wakeLabel ? (
          <>
            {dot}
            <span className="text-[0.75rem]" style={{ color: theme.secondary }}>
              woke up {wakeLabel}
            </span>
          </>
        ) : null}
      </>
    ) : (
      <span className="font-medium" style={{ color: theme.primary }}>
        {wakeLabel ? `Woke up ${wakeLabel}` : "Woke up"}
      </span>
    );
  }

  return (
    <li className="list-none">
      <div
        className="my-2 flex items-center gap-3 rounded-xl px-4 py-3"
        style={{ background: theme.background, border: theme.border }}
      >
        <span aria-hidden className="shrink-0 text-xl leading-none">
          {theme.emoji}
        </span>
        <span className="text-[0.8125rem] leading-snug">{content}</span>
      </div>
    </li>
  );
}

export default async function TimePage({ searchParams }: { searchParams: Promise<{ strip?: string }> }) {
  const { strip } = await searchParams;
  const userId = await resolveActiveUserId();

  const now = new Date();
  const todayStart = startOfToday();
  const weekStart = startOfWeek();
  const sevenDaysAgo = new Date(todayStart);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  const tomorrow = new Date(todayStart);
  tomorrow.setDate(tomorrow.getDate() + 1);
  // The day strip can also show yesterday (`?strip=yesterday`), to fill in what was missed.
  const stripYesterday = strip === "yesterday";
  const stripStart = new Date(todayStart);
  if (stripYesterday) stripStart.setDate(stripStart.getDate() - 1);
  const stripEnd = new Date(stripStart);
  stripEnd.setDate(stripEnd.getDate() + 1);
  const eightWeeksAgo = new Date(todayStart);
  eightWeeksAgo.setDate(eightWeeksAgo.getDate() - 8 * 7);

  // Every read starts at once; the few that need another's answer chain off
  // it. In production each database trip is ~10-20 ms, so reads in a row add
  // up fast.
  const runningRead = getRunningEntry(userId);
  const recentRead = listRecentEntries(userId, { limit: 30 });
  const durationsRead = getLearnedDurations(userId, now, { fresh: true });
  const [
    dayLedger,
    dayEvidence,
    confirmRows,
    phoneChangeRows,
    running,
    recent,
    windowEntries,
    todayCalendarItems,
    suggestedTasks,
    habitList,
    openTasks,
    runningDoSummary,
    todayMorning,
    allCategories,
    isWorkTask,
    durationStats,
    sameNameOffers,
    runningCheck,
    eightWeekEntries,
    projectTagRows,
    projectOptions,
    sleepSessions,
    appUse,
    phoneNudges,
    pipState,
    macMemory,
  ] = await Promise.all([
    // The day as one strip: tracked time plus what the devices saw.
    loadDayLedger(userId, stripStart, now),
    // What the plan, finished tasks and project tools say an untracked stretch was.
    loadDayEvidence(userId, stripStart, stripEnd),
    loadConfirmRows(userId, now, 10),
    loadPhoneChangeRows(userId, todayStart, now),
    runningRead,
    recentRead,
    listEntriesBetween(userId, { from: sevenDaysAgo, to: tomorrow }),
    listCalendarItems(userId, { from: todayStart, to: tomorrow }),
    listSuggestedTasksForNow(userId, { limit: 4 }),
    listHabits(userId),
    listDoItems(userId, { includeDone: false }),
    runningRead.then((entry) => (entry?.doItem ? getDoItemSummary(userId, entry.doItem.id) : null)),
    getTodayMorning(userId),
    listTimeCategories(userId, { includeHidden: true }),
    loadWorkTaskTest(userId),
    durationsRead,
    // Read after the fresh durations load, so it shares that result.
    durationsRead.then(() => getActivityJoinSuggestions(userId, now)),
    Promise.all([runningRead, durationsRead]).then(([entry, stats]) =>
      entry ? getRunningTimerCheck(userId, entry, now, stats) : null,
    ),
    listEntriesBetween(userId, { from: eightWeeksAgo, to: tomorrow }),
    // Project tags for the recent-entry chips + the "tag a project" picker.
    // Both degrade to empty if the projects board schema isn't in place yet.
    recentRead.then((entries) => listEntryProjectTags(userId, entries.map((entry) => entry.id))),
    listProjectPickerOptions(userId),
    // Sleep rhythm markers shown alongside entries. Covers the same span the
    // archive does (oldest recent entry's day → tomorrow), so every day group
    // that can render gets its bedtime/wake-up bookends. The untracked-gap
    // baseline below also reads it (a closed sleep session is a wake-up
    // signal — the gap must start there, not span the night).
    recentRead.then((entries) =>
      listSleepSessions(userId, {
        from: entries.length
          ? startOfDay(
              entries.reduce(
                (min, entry) => (entry.startedAt < min ? entry.startedAt : min),
                entries[0]!.startedAt,
              ),
            )
          : todayStart,
        to: tomorrow,
      }),
    ),
    summarizeAppUse(userId, now),
    getPhoneNudgeView(userId, now),
    // Floating Picture-in-Picture mini-app snapshot (running entry, today's
    // habits, categories, total, upcoming events). Self-contained so the
    // timer bar can pop the same window from any page.
    loadPipState(userId),
    // What you called Mac time like this before, and the answers that log themselves.
    loadMacMemory(userId, now),
  ]);
  const durationRows = pickDurationRows(durationStats, now);
  const weeklySpark = weeklyTrackedSparkline(eightWeekEntries, {
    weeks: 8,
    now,
  });
  const projectTagByEntry = new Map(projectTagRows.map((tag) => [tag.entryId, tag]));

  // Open tasks the entry editor can link entries to.
  const linkableTasks = openTasks.map((task) => ({
    id: task.id,
    title: task.title,
  }));

  // Insights windows (live: running entry counts up to render time).
  const todayCategories = summarizeCategoriesWindow(windowEntries, {
    from: todayStart,
    to: tomorrow,
    now,
    limit: 8,
  });
  const weekCategories = summarizeCategoriesWindow(windowEntries, {
    from: weekStart,
    to: tomorrow,
    now,
    limit: 8,
  });
  const todayTotalMs = todayCategories.reduce((sum, c) => sum + c.totalMs, 0);
  const weekTotalMs = weekCategories.reduce((sum, c) => sum + c.totalMs, 0);
  const dailyStacks = buildDailyStacks(windowEntries, { days: 7, now });
  const coverage = trackedCoverage(
    windowEntries.filter(
      (entry) => clippedDurationMs(entry, todayStart, tomorrow, now) > 0,
    ),
    { now },
  );
  // Phone app time today, and how much landed inside tracked time. Null (and
  // hidden) until the phone has sent its first app signal.
  const todayEntries = windowEntries.filter(
    (entry) => clippedDurationMs(entry, todayStart, tomorrow, now) > 0,
  );
  if (running && !todayEntries.some((entry) => entry.id === running.id)) todayEntries.push(running);
  const phoneToday = await getPhoneDaySummary(userId, todayEntries, todayStart, tomorrow, now);
  // The Shortcuts URL shown in the app use setup (same as Settings builds).
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "aucosto.com";
  const proto = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const appUseEndpoint = `${proto}://${host}/api/phone/app-use`;
  const closedTodayCount = windowEntries.filter(
    (entry) => entry.endedAt && entry.startedAt >= todayStart,
  ).length;

  // Visible categories (DB-managed) in the user's chosen order, plus a color
  // lookup so the entry list / recents resolve custom colors too — categoryColor
  // alone only knows presets and a stable hash for unknown strings.
  const visibleCategories = allCategories.filter((category) => !category.isHidden);
  const customColors = new Map(
    allCategories.map((category) => [normalizeCategory(category.name), category.color]),
  );
  const colorFor = (category: string | null | undefined) => {
    const norm = normalizeCategory(category);
    return (norm && customColors.get(norm)) || categoryColor(category);
  };
  // The day strip's rows: what a device saw first, then the unknown gaps,
  // each with one-tap names (what you log most this week, and Rest).
  const stripChips: StripChip[] = (() => {
    const counts = new Map<string, { label: string; category: string | null; count: number }>();
    for (const entry of windowEntries) {
      if (!entry.endedAt || entry.category === "commute" || /\(est\.\) from iPhone/.test(entry.notes ?? "")) continue;
      const key = entry.label.trim().toLowerCase();
      const item = counts.get(key) ?? { label: entry.label.trim(), category: entry.category ?? null, count: 0 };
      item.count += 1;
      counts.set(key, item);
    }
    const top = [...counts.values()]
      .filter((item) => item.label.toLowerCase() !== "rest")
      .sort((a, b) => b.count - a.count)
      .slice(0, 3)
      .map(({ label, category }) => ({ label, category }));
    return [...top, { label: "Rest", category: "rest" }];
  })();
  const projectIdByName = new Map(projectOptions.map((project) => [project.name.trim().toLowerCase(), project.id]));
  const stripKindColor = { mac: categoryColor("computer"), place: categoryColor("errands"), phone: categoryColor("phone") } as const;
  const dayStrip = dayLedger
    ? (() => {
        const { ledger, sleepEstimate } = dayLedger;
        const rows: StripRow[] = [...ledger.drafts, ...ledger.gaps].map((segment) => {
          // A place already names itself; the plan can't know better.
          const seen = segment.kind === "place" ? [] : evidenceFor(segment, dayEvidence);
          const remembered =
            segment.kind === "mac" ? rememberedAnswer(segment, macMemory.sessions, macMemory.answers) : null;
          const evidence = withRemembered(seen, remembered, {
            planned: evidenceFor(segment, { blocks: dayEvidence.blocks, moments: [] }).length > 0,
            projectId: projectIdByName.get(remembered?.label.toLowerCase() ?? "") ?? null,
          });
          // Same answer again: the row can offer to log this kind of stretch by itself.
          const scope = remembered ? ruleScope(segment, macMemory.sessions) : null;
          const always =
            remembered && scope && !macMemory.rules.some((rule) => rule.key === scope.key)
              ? { app: scope.app, part: scope.part, weekend: scope.weekend, scope: ruleScopeLabel(scope), label: remembered.label, category: remembered.category }
              : null;
          return {
            key: `${segment.kind}-${segment.start.getTime()}`,
            why: evidenceLine(evidence),
            always,
            kind: segment.kind as StripRow["kind"],
            title: segment.kind === "unknown" ? "Nothing recorded" : segment.label,
            startIso: segment.start.toISOString(),
            endIso: segment.end.toISOString(),
            minutes: segment.minutes,
            chips:
              segment.kind === "place"
                ? [{ label: segment.label, category: null }, ...stripChips.filter((chip) => chip.label !== segment.label)].slice(0, 4)
                : chipsWithEvidence<StripChip>(evidence, stripChips),
          };
        });
        const wakeClock = ledger.from.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
        return {
          headline: ledgerHeadline(ledger, stripYesterday ? "yesterday" : "today"),
          since: sleepEstimate
            ? `Up about ${wakeClock} (est. from your phone going quiet, ${formatHM(sleepEstimate.asleepMinutes * 60_000)})`
            : `Since ${wakeClock}`,
          segments: ledger.segments.map((segment) => ({
            kind: segment.kind,
            label: segment.label,
            color:
              segment.kind === "tracked"
                ? colorFor(segment.category ?? segment.label)
                : segment.kind === "unknown"
                  ? "transparent"
                  : stripKindColor[segment.kind],
            startIso: segment.start.toISOString(),
            endIso: segment.end.toISOString(),
            minutes: segment.minutes,
          })),
          totals: [
            { label: "Tracked", minutes: ledger.minutes.tracked, color: "var(--text)", faint: false },
            { label: "On the Mac", minutes: ledger.minutes.mac, color: stripKindColor.mac, faint: true },
            { label: "Out", minutes: ledger.minutes.place, color: stripKindColor.place, faint: true },
            { label: "Phone apps", minutes: ledger.minutes.phone, color: stripKindColor.phone, faint: true },
            { label: "Unknown", minutes: ledger.minutes.unknown, color: "transparent", faint: false },
          ],
          rows,
          rules: macMemory.rules.map((rule) => ({ key: rule.key, scope: ruleScopeLabel(rule), label: rule.label })),
          hint: dayLedger.devicesReporting
            ? null
            : "Time at home shows as unknown until the Mac sends which app is in front.",
        };
      })()
    : null;

  const quickStartCategories = visibleCategories.map((category) => ({
    id: normalizeCategory(category.name),
    label: category.emoji ? `${category.emoji} ${category.name}` : category.name,
    color: category.color,
  }));

  // Ad-hoc categories used this week that aren't in the managed list still
  // prefill the free-form form's "Recent" row.
  const knownCategoryIds = new Set(
    allCategories.map((category) => normalizeCategory(category.name)),
  );
  const suggestedCategories = weekCategories
    .map((item) => item.category)
    .filter(
      (category) =>
        category !== "uncategorized" &&
        !knownCategoryIds.has(category) &&
        !["do", "habit", "calendar"].includes(category),
    );

  // Calendar suggestions: what's happening now, then what's next.
  const calendarSuggestions = todayCalendarItems
    .filter(
      (item) =>
        item.status !== "done" &&
        item.status !== "cancelled" &&
        !item.allDay &&
        item.endsAt > now,
    )
    .slice(0, 2)
    .map((item) => ({
      id: item.id,
      title: item.title,
      timeLabel: `${formatShortTime(item.startsAt)}–${formatShortTime(item.endsAt)}`,
      live: item.startsAt <= now,
    }));

  // If a calendar block is happening right now and it carries a category, lead
  // the free-form start form with that category pre-selected. The block's
  // categoryId lives in a raw-SQL column; resolve it to the category's name so
  // the timer stores the same value the category chips do.
  const activeBlock = todayCalendarItems.find(
    (item) =>
      item.status !== "done" &&
      item.status !== "cancelled" &&
      !item.allDay &&
      item.startsAt <= now &&
      item.endsAt > now,
  );
  let nowBlockCategory: string | undefined;
  if (activeBlock) {
    const categoryIdByItem = await getCalendarItemCategoryIds(userId, [
      activeBlock.id,
    ]);
    const categoryId = categoryIdByItem.get(activeBlock.id);
    const match = categoryId
      ? allCategories.find((category) => category.id === categoryId)
      : null;
    if (match) nowBlockCategory = match.name;
  }

  // Untracked gap since the last completed entry (only when idle).
  const lastEndedAt = windowEntries.reduce<Date | null>(
    (latest, entry) =>
      entry.endedAt && (!latest || entry.endedAt > latest)
        ? entry.endedAt
        : latest,
    null,
  );
  // "Since you woke up" baseline: anchor the untracked gap at this morning's
  // wake-up instead of the last entry's end, so the gap never spans the night.
  // Wake-up is known two ways — the morning check-in's reported time, or a
  // sleep session that's since been closed (auto-tracked wake). Take the later
  // of the two. The morning time is "HH:mm" from the browser; resolve it
  // against today in the (LA-pinned) server clock.
  const morningWakeAt = (() => {
    if (!todayMorning?.wakeTime) return null;
    const [h, m] = todayMorning.wakeTime.split(":").map(Number);
    if (h === undefined || m === undefined || !Number.isFinite(h) || !Number.isFinite(m)) return null;
    const at = new Date(now);
    at.setHours(h, m, 0, 0);
    return at.getTime() <= now.getTime() ? at : null;
  })();
  const sleepWakeAt = sleepSessions.reduce<Date | null>(
    (latest, sleep) =>
      sleep.endedAt && sleep.endedAt <= now && (!latest || sleep.endedAt > latest)
        ? sleep.endedAt
        : latest,
    null,
  );
  const wakeAnchor = [morningWakeAt, sleepWakeAt].reduce<Date | null>(
    (latest, candidate) =>
      candidate && (!latest || candidate > latest) ? candidate : latest,
    null,
  );
  const sinceWakeup =
    wakeAnchor !== null && (!lastEndedAt || lastEndedAt < wakeAnchor);
  const gap = running
    ? null
    : findUntrackedGap({
        lastEndedAt: sinceWakeup ? wakeAnchor : lastEndedAt,
        now,
        minMinutes: 10,
        maxHours: sinceWakeup ? 18 : 12,
      });

  // One-tap fills for that gap: the plan block it overlaps, "kept going" on
  // the entry it follows, or what usually fills this time of day.
  let gapSuggestions: {
    key: string;
    kind: "plan" | "continue" | "usual";
    label: string;
    category: string | null;
    color: string;
    startIso: string;
    endIso: string;
    extendEntryId?: string;
    reason: string;
  }[] = [];
  if (gap) {
    const overlapping = todayCalendarItems.filter(
      (item) => item.startsAt < gap.end && item.endsAt > gap.start,
    );
    const blockCategoryIds = overlapping.length
      ? await getCalendarItemCategoryIds(userId, overlapping.map((item) => item.id))
      : new Map<string, string | null>();
    const categoryNameById = new Map(allCategories.map((category) => [category.id, category.name]));
    const previousEntry = sinceWakeup
      ? null
      : (windowEntries.find(
          (entry) => entry.endedAt && lastEndedAt && entry.endedAt.getTime() === lastEndedAt.getTime(),
        ) ?? null);
    gapSuggestions = suggestGapFills({
      gap,
      plannedBlocks: overlapping.map((item) => {
        const categoryId = blockCategoryIds.get(item.id);
        return { ...item, category: categoryId ? categoryNameById.get(categoryId) ?? null : null };
      }),
      previousEntry,
      history: eightWeekEntries,
    }).map((suggestion) => ({
      key: suggestion.key,
      kind: suggestion.kind,
      label: suggestion.label,
      category: suggestion.category,
      color: colorFor(suggestion.category),
      startIso: suggestion.start.toISOString(),
      endIso: suggestion.end.toISOString(),
      extendEntryId: suggestion.extendEntryId,
      reason: suggestion.reason,
    }));
  }

  // "What specifically?" suggestions: labels recently used in the running
  // entry's category (looks across the last 7 days and the recent archive).
  const runningRecentLabels = running
    ? recentLabelsForCategory([...windowEntries, ...recent], running.category, {
        limit: 5,
      }).filter((label) => label !== running.label)
    : [];

  // Today's habits (due today, not yet done/kept-alive) lead the surface.
  const dueHabits = habitList
    .filter(
      (habit) =>
        habit.dueToday && !habit.completedToday && !habit.keptAliveToday,
    )
    .slice(0, 6)
    .map((habit) => ({
      id: habit.id,
      title: habit.title,
      targetLabel: habit.targetLabel,
      color: colorFor(habit.bucket ?? "habit"),
    }));

  // Today's tasks: prefer the ones laned for today, fall back to suggestions.
  // Out of working hours, work tasks wait unless they're due.
  const todayLaneTasks = openTasks.filter(
    (task) =>
      task.effectiveLane === "today" && task.status !== "waiting" && okToSuggest(task, now, isWorkTask),
  );
  const taskChoices = (
    todayLaneTasks.length > 0 ? todayLaneTasks : suggestedTasks
  ).slice(0, 6);
  const quickStartTasks = taskChoices.map((task) => ({
    id: task.id,
    title: task.title,
    estimatedMinutes: task.estimatedMinutes,
    projectName: task.projectName,
    projectId: task.projectId,
  }));

  // Recent sessions: last 5 unique labels for true one-tap repeats.
  const recentSeen = new Set<string>();
  const recentChips: Array<{
    label: string;
    category: string | null;
    color: string;
  }> = [];
  for (const entry of recent) {
    const labelKey = entry.label.trim().toLowerCase();
    if (!labelKey || recentSeen.has(labelKey)) continue;
    recentSeen.add(labelKey);
    recentChips.push({
      label: entry.label,
      category: entry.category,
      color: colorFor(entry.category),
    });
    if (recentChips.length >= 5) break;
  }
  const predictions = predictCurrentTimeOptions({
    now,
    calendarItems: todayCalendarItems,
    habits: habitList,
    recents: recent,
    limit: 3,
  });

  const quickStart = (
    <QuickStartChips
      predictions={predictions}
      categories={quickStartCategories}
      calendarItems={calendarSuggestions}
      tasks={quickStartTasks}
      habits={dueHabits}
      recents={recentChips}
      categoryManage={
        <ManageCategories
          categories={allCategories.map((category) => ({
            id: category.id,
            name: category.name,
            color: category.color,
            emoji: category.emoji,
            isHidden: category.isHidden,
          }))}
        />
      }
    />
  );

  // Build day groups merging time entries with sleep markers. A sleep session
  // contributes a bedtime marker to the day it started and a wake-up marker to
  // the day it ended (or today, if still open with a known wake time).
  const groupMap = new Map<
    string,
    {
      date: Date;
      label: string;
      wake: SleepMarker[];
      entries: typeof recent;
      bed: SleepMarker[];
    }
  >();
  const ensureGroup = (date: Date) => {
    const key = dayKey(date);
    let group = groupMap.get(key);
    if (!group) {
      const day = startOfDay(date);
      group = { date: day, label: formatDayLabel(day), wake: [], entries: [], bed: [] };
      groupMap.set(key, group);
    }
    return group;
  };
  for (const entry of recent) {
    ensureGroup(entry.startedAt).entries.push(entry);
  }
  for (const sleep of sleepSessions) {
    // Bedtime buckets by its logical night (post-midnight onset → previous
    // day); the wake-up marker stays on its actual wake day.
    ensureGroup(sleepOnsetDay(sleep.startedAt)).bed.push(sleep);
    // Only show a wake-up marker once there's a wake time to show.
    if (sleep.endedAt || sleep.wakeTime) {
      ensureGroup(sleep.endedAt ?? now).wake.push(sleep);
    }
  }
  const groupedDays = [...groupMap.values()].sort(
    (a, b) => b.date.getTime() - a.date.getTime(),
  );
  const hasArchive = recent.length > 0;

  // Inline gap slots: untracked stretches between (and before) a day's entries,
  // keyed by the entry each gap precedes so the list can drop a slot in right
  // below that row. Today gets a leading morning gap anchored at wake time (or
  // 6am); past days only get the between-entry gaps. The live "most recent gap"
  // card still owns the open stretch up to now, so we never reach past the last
  // entry here.
  const sixAmToday = new Date(todayStart);
  sixAmToday.setHours(6, 0, 0, 0);
  const gapsByEntryId = new Map<string, DayGap>();
  for (const group of groupedDays) {
    const isToday = group.date.getTime() === todayStart.getTime();
    const dayEnd = new Date(group.date);
    dayEnd.setDate(dayEnd.getDate() + 1);
    const morningAnchor = isToday ? (wakeAnchor ?? sixAmToday) : null;
    for (const dayGap of findDayGaps(group.entries, {
      dayStart: group.date,
      dayEnd,
      morningAnchor,
      minMinutes: 5,
    })) {
      gapsByEntryId.set(dayGap.beforeEntryId, dayGap);
    }
  }


  return (
    <div className="space-y-10">
      <PageHeader
        title="Time"
        subtitle={
          <>
            Sessions ·{" "}
            {running
              ? `1 running now · ${formatHM(weekTotalMs)} logged this week`
              : hasArchive
                ? `${closedTodayCount} closed today · ${formatHM(weekTotalMs)} this week`
                : "No session running yet"}
          </>
        }
        actions={<PipLaunchButton state={pipState} className="btn-ghost inline-flex items-center gap-1.5" />}
      />

      {/* The whole day on one strip, and what one tap can log */}
      {dayStrip || stripYesterday ? (
        <section className="fade-in space-y-2">
          <Segmented
            aria-label="Day on the strip"
            value={stripYesterday ? "yesterday" : "today"}
            scroll={false}
            options={[
              { value: "today", label: "Today", href: "/app/time" },
              { value: "yesterday", label: "Yesterday", href: "/app/time?strip=yesterday" },
            ]}
          />
          {dayStrip ? (
            <DayStrip key={stripYesterday ? "yesterday" : "today"} {...dayStrip} />
          ) : (
            <Card>
              <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
                Nothing was recorded yesterday.
              </p>
            </Card>
          )}
        </section>
      ) : null}

      {/* Timers stopped and drives logged from the phone's motion record */}
      {phoneChangeRows.length > 0 ? (
        <section className="fade-in">
          <PhoneChangesCard rows={phoneChangeRows} />
        </section>
      ) : null}

      {/* Ended calendar events → one-tap time entries */}
      {confirmRows.length > 0 ? (
        <section className="fade-in">
          <ConfirmEventsCard rows={confirmRows} />
        </section>
      ) : null}

      {/* Untracked gap backfill */}
      {gap ? (
        <section className="fade-in">
          <GapBackfillCard
            gapStartIso={gap.start.toISOString()}
            gapEndIso={gap.end.toISOString()}
            gapMinutes={gap.minutes}
            categories={quickStartCategories}
            sinceWakeup={sinceWakeup}
            suggestions={gapSuggestions}
          />
        </section>
      ) : null}

      {/* Running session or start form */}
      <section className="fade-in-delay-1">
        {running ? (
          <RunningCard
            entryId={running.id}
            label={running.label}
            category={running.category}
            startedAtIso={running.startedAt.toISOString()}
            notes={running.notes}
            switchPanel={quickStart}
            recentLabels={runningRecentLabels}
            planCheck={
              runningCheck && runningCheck.reason !== "fallback"
                ? {
                    checkAtIso: runningCheck.checkAt.toISOString(),
                    line: timerCheckLine(runningCheck),
                  }
                : null
            }
            doItem={
              running.doItem
                ? {
                    id: running.doItem.id,
                    title: running.doItem.title,
                    estimatedMinutes:
                      runningDoSummary?.estimatedMinutes ?? running.doItem.estimatedMinutes,
                    trackedMinutes: runningDoSummary?.trackedMinutes ?? 0,
                  }
                : null
            }
            habit={
              running.habit
                ? {
                    id: running.habit.id,
                    title: running.habit.title,
                    goalUnit: running.habit.goalUnit,
                    suggestedQuantity:
                      running.habit.goalUnit === "minutes"
                        ? running.habit.targetCount
                        : 1,
                    targetLabel:
                      running.habit.goalUnit === "minutes"
                        ? `${running.habit.targetCount}m target`
                        : running.habit.goalUnit === "count"
                          ? `${running.habit.targetCount}x target`
                          : running.habit.targetCount === 1
                            ? "Complete once"
                            : `${running.habit.targetCount} checks`
                  }
                : null
            }
          />
        ) : (
          <StartForm
            suggestedCategories={suggestedCategories}
            defaultCategory={nowBlockCategory}
            quickStart={quickStart}
          />
        )}
      </section>

      {/* Quick stats */}
      <StatGrid columns={3} className="fade-in-delay-2" aria-label="Time at a glance">
        <StatTile label="Today" value={formatHM(todayTotalMs)} hint={closedTodayCount === 1 ? "1 session closed" : `${closedTodayCount} sessions closed`} />
        <StatTile label="This week" value={formatHM(weekTotalMs)} hint="since Monday" />
        <StatTile
          label="Coverage"
          value={coverage.windowMs > 0 ? `${coverage.pct}%` : "—"}
          hint="of waking hours today"
        />
      </StatGrid>

      {/* Sessions come before the charts: the log is what this page is for. */}
      <section className="fade-in-delay-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <SectionLabel>Recent sessions</SectionLabel>
          <AddEntryButton tasks={linkableTasks} />
        </div>

        {groupedDays.length === 0 ? (
          <p
            className="text-[0.875rem]"
            style={{ color: "var(--text-muted)" }}
          >
            The archive is empty. Open a session above.
          </p>
        ) : (
          <div className="space-y-5">
            {groupedDays.map((group) => (
              <div key={group.label}>
                <SectionLabel as="h3" className="px-1 pb-1">
                  {group.label}
                </SectionLabel>
                <ul>
                  {/* Bedtime sits at the top: it's the latest event of this
                      day, and the list is newest-first. */}
                  {group.bed.map((sleep) => (
                    <SleepMarkerRow
                      key={`bed-${sleep.id}`}
                      variant="bed"
                      sleep={sleep}
                    />
                  ))}
                  {group.entries.map((entry) => {
                    const duration =
                      entry.endedAt!.getTime() - entry.startedAt.getTime();
                    const gap = gapsByEntryId.get(entry.id);
                    const isUncategorized =
                      !entry.category || !entry.category.trim();
                    const projectTag = projectTagByEntry.get(entry.id);
                    return (
                      <Fragment key={entry.id}>
                      <li
                        className="group grid grid-cols-[1fr_auto_auto_auto] items-baseline gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-bg-hover sm:gap-3 sm:py-2"
                        style={{
                          borderTop: "1px solid var(--border-faint)",
                        }}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <p
                              className="min-w-0 truncate text-[0.9375rem] font-medium"
                              style={{ color: "var(--text)" }}
                            >
                              {entry.label}
                            </p>
                            {isUncategorized ? (
                              <span
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.625rem] font-medium"
                                style={{
                                  background: "var(--bg-tint)",
                                  color: "var(--text-faint)",
                                }}
                                title="No category yet — tap the pencil to set one"
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ background: categoryColor(null) }}
                                  aria-hidden
                                />
                                uncategorized
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.625rem] font-medium"
                                style={{
                                  background: "var(--bg-tint)",
                                  color: "var(--text-muted)",
                                }}
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{
                                    background: colorFor(entry.category),
                                  }}
                                  aria-hidden
                                />
                                {entry.category}
                              </span>
                            )}
                            {entry.doItem && (
                              <a
                                href="/app/do"
                                className="inline-flex max-w-[12rem] items-center gap-1 truncate rounded px-1.5 py-0.5 text-[0.625rem] font-medium"
                                style={{
                                  background: "var(--bg-tint)",
                                  color: "var(--text-muted)",
                                }}
                                title={`Linked task: ${entry.doItem.title}`}
                              >
                                ↗ {entry.doItem.title}
                              </a>
                            )}
                            {!entry.doItem && entry.habit && (
                              <a
                                href="/app/habits"
                                className="inline-flex max-w-[12rem] items-center gap-1 truncate rounded px-1.5 py-0.5 text-[0.625rem] font-medium"
                                style={{
                                  background: "var(--bg-tint)",
                                  color: "var(--text-muted)",
                                }}
                                title={`Linked habit: ${entry.habit.title}`}
                              >
                                ↗ {entry.habit.title}
                              </a>
                            )}
                            {projectTag ? (
                              <ProjectChip
                                name={projectTag.name}
                                id={projectTag.projectId}
                                color={projectTag.color}
                                className="!max-w-[12rem]"
                                title={`Project: ${projectTag.name}`}
                              />
                            ) : (
                              <TagProjectButton
                                entryId={entry.id}
                                options={projectOptions}
                              />
                            )}
                            {entry.notes ? (
                              <EntryNoteIndicator note={entry.notes} />
                            ) : null}
                          </div>
                          <p
                            className="mt-0.5 text-[0.625rem] sm:text-[0.75rem]"
                            style={{ color: "var(--text-faint)" }}
                          >
                            {entry.startedAt.toLocaleString([], {
                              month: "short",
                              day: "numeric",
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </p>
                        </div>
                        <span
                          className="text-[0.6875rem] tabular font-medium sm:text-[0.8125rem]"
                          style={{ color: "var(--text)" }}
                        >
                          {formatDuration(duration)}
                        </span>
                        <EntryEditButton
                          entry={{
                            id: entry.id,
                            label: entry.label,
                            category: entry.category,
                            doItemId: entry.doItemId,
                            notes: entry.notes,
                            startedAtIso: entry.startedAt.toISOString(),
                            endedAtIso: entry.endedAt!.toISOString(),
                          }}
                          tasks={
                            entry.doItem &&
                            !linkableTasks.some((t) => t.id === entry.doItem!.id)
                              ? [
                                  { id: entry.doItem.id, title: entry.doItem.title },
                                  ...linkableTasks,
                                ]
                              : linkableTasks
                          }
                        />
                        <EntryDeleteButton id={entry.id} />
                      </li>
                      {/* Gap slot sits below the entry it precedes — the list
                          is newest-first, so "earlier in the day" is "lower". */}
                      {gap ? (
                        <GapSlotRow
                          gapStartIso={gap.start.toISOString()}
                          gapEndIso={gap.end.toISOString()}
                          gapMinutes={gap.minutes}
                          categories={quickStartCategories}
                        />
                      ) : null}
                      </Fragment>
                    );
                  })}
                  {/* Wake-up sits at the bottom: it's the earliest event of
                      this day. */}
                  {group.wake.map((sleep) => (
                    <SleepWakeMarker
                      key={`wake-${sleep.id}`}
                      sessionId={sleep.id}
                      startedAtMs={sleep.startedAt.getTime()}
                      endedAtMs={sleep.endedAt ? sleep.endedAt.getTime() : null}
                      durationMinutes={sleep.durationMinutes}
                      wakeTime={sleep.wakeTime}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Phone: app time today (or the offer to set it up) and places */}
      <PhoneTimeSection summary={phoneToday} appUse={appUse} endpoint={appUseEndpoint} nudges={phoneNudges} />
      <Why id="phone-pause" label="Why the pause?" className="-mt-4" />

      {/* Patterns: trend, learned durations and charts. Reference, not
          something to act on, so it sits behind one line. */}
      <details className="group" data-testid="time-patterns">
        <summary
          className="flex cursor-pointer list-none items-center justify-between rounded-lg border px-4 py-3 text-[0.875rem] font-medium [&::-webkit-details-marker]:hidden"
          style={{ borderColor: "var(--border-faint)", background: "var(--bg-page)", color: "var(--text)" }}
        >
          <span>Patterns</span>
          <span className="text-[0.8125rem] font-normal" style={{ color: "var(--text-muted)" }}>
            {formatHM(weeklySpark.currentMs)} this week
            <span className="group-open:hidden"> · Show charts</span>
            <span className="hidden group-open:inline"> · Hide</span>
          </span>
        </summary>
        <div className="mt-4 space-y-6">
          {/* 8-week trend strip */}
          {weeklySpark.values.some((value) => value > 0) ? (
            <Card as="section" padding="sm" className="fade-in-delay-2 flex items-center gap-4">
              <div className="min-w-0 flex-1">
                <SectionLabel>8-week trend</SectionLabel>
                <Sparkline values={weeklySpark.values} color="#10b981" />
              </div>
              <p
                className="shrink-0 text-right text-[0.8125rem] leading-snug"
                style={{ color: "var(--text-muted)" }}
              >
                {formatHM(weeklySpark.currentMs)} this week
                {weeklySpark.paceVsAveragePct !== null ? (
                  <>
                    <br />
                    <span
                      className="font-semibold"
                      style={{
                        color:
                          weeklySpark.paceVsAveragePct >= 0
                            ? "#10b981"
                            : "var(--accent-strong)",
                      }}
                    >
                      {weeklySpark.paceVsAveragePct >= 0 ? "+" : ""}
                      {weeklySpark.paceVsAveragePct}% pace
                    </span>{" "}
                    vs avg
                  </>
                ) : null}
              </p>
            </Card>
          ) : null}

          {/* Learned durations */}
          {durationRows.length > 0 || sameNameOffers.length > 0 ? (
            <section className="fade-in-delay-3 space-y-3">
              <SameActivityCard suggestions={sameNameOffers} variant="page" />
              <DurationsSection rows={durationRows} />
            </section>
          ) : null}

          {/* Insights */}
          <section className="fade-in-delay-3">
            <InsightsSection
              todayCategories={todayCategories}
              weekCategories={weekCategories}
              todayTotalMs={todayTotalMs}
              weekTotalMs={weekTotalMs}
              dailyStacks={dailyStacks}
              coverage={coverage}
            />
          </section>
        </div>
      </details>

      {/* Captured insights */}
      <CapturedTodaySection userId={userId} todayStart={todayStart} />

    </div>
  );
}
