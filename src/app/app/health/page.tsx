// Health: sleep, movement, energy and body in one place (plan, 2026-12-14:
// https://claude.ai/artifact/Krj9XtnMeTLm3FthGHxLvv). Owner only: a
// household partner never reaches it (path rules + the redirect below), and
// her account holds no health data.
//
// Data: Apple Health via the iPhone app (Oura reaches it through Apple
// Health), hand-logged sleep, timed exercise and weights typed here. Loader:
// src/lib/health-history.ts; numbers: src/lib/health-trends.ts.
//
// Tone: facts and trends, compared with the person's own usual, plus one card
// that sets them beside what research suggests (Josh, 2026-12-25). No red, no
// "missed", no scores Aucosto would have to make up.

import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { SLEEP_TARGETS, loadHealthHistory } from "@/lib/health-history";
import {
  HEALTH_RANGES,
  SESSION_GROUP_LABELS,
  average,
  formatClock,
  formatDuration,
  formatMiles,
  formatNumber,
  formatPounds,
  kgToLb,
  localDayKey,
  measureSeries,
  nightMinutes,
  parseHealthRange,
  shortDate,
  versusUsual,
  weightAverages,
  type DataSource,
  type HealthRange,
  type HealthSession,
  type SessionGroup,
} from "@/lib/health-trends";
import { buildHealthGuide, lastCoffeeBy, type GuideRow, type GuideStatus } from "@/lib/health-guide";
import { mealTagLine, mealTitle, type TagCount } from "@/lib/meals";
import { categoryColor } from "@/lib/time-categories";
import { PageHeader, Segmented, StatGrid, StatTile } from "@/components/ui";
import { Why } from "@/components/ui/why";
import { requireViewerContext } from "@/lib/viewer-context";
import { EmptyNote, SectionCard, StackedColumns } from "../insights/_components/charts";
import { DayBars, MealTimes, SleepTiming, StageBar, TrendLine } from "./_components/health-charts";
import { FoodAppConnect } from "./_components/food-app-connect";
import { FoodToday, type DrinkCount } from "./_components/food-today";
import { HealthConnect } from "./_components/health-connect";
import { LogWeightForm } from "./_components/log-weight-form";

export const dynamic = "force-dynamic";

const COLORS = {
  sleep: categoryColor("sleep"),
  steps: categoryColor("exercise"),
  energy: categoryColor("cooking"),
  body: categoryColor("reading"),
  heart: categoryColor("social"),
  food: categoryColor("eating"),
  stages: { deep: "#4338ca", rem: "#818cf8", core: "#c7d2fe" },
};

const GROUP_ORDER: SessionGroup[] = ["walk", "strength", "mobility", "cardio", "other"];
const GROUP_COLORS: Record<SessionGroup, string> = {
  walk: categoryColor("commute"),
  strength: categoryColor("exercise"),
  mobility: categoryColor("rest"),
  cardio: categoryColor("eating"),
  other: categoryColor("planning"),
};

const timeFormat = (date: Date) =>
  date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

function relativeSync(at: Date | null, now: Date): string {
  if (!at) return "Nothing from Apple Health yet";
  const minutes = Math.round((now.getTime() - at.getTime()) / 60000);
  if (minutes < 2) return "Synced from your iPhone just now";
  if (minutes < 60) return `Synced from your iPhone ${minutes} min ago`;
  const sameDay = at.toDateString() === now.toDateString();
  if (sameDay) return `Synced from your iPhone at ${timeFormat(at)}`;
  return `Last synced from your iPhone ${at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}`;
}

export default async function HealthPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);
  const params = await searchParams;
  const range = parseHealthRange(params.range);
  const now = new Date();
  const history = await loadHealthHistory(context.effectiveUserId, range, now);

  const today = history.days.get(history.todayKey);
  const lastNight = history.lastNight?.date === history.todayKey ? history.lastNight : null;
  const steps = measureSeries(history.days, history.keys, "steps");
  const activeCalories = measureSeries(history.days, history.keys, "activeCalories");
  const restingCalories = measureSeries(history.days, history.keys, "restingCalories");
  const distance = measureSeries(history.days, history.keys, "distanceMeters");
  const flights = measureSeries(history.days, history.keys, "flights");
  const pastDays = (series: Array<{ date: string; value: number | null }>) =>
    series.filter((point) => point.date < history.todayKey).map((point) => point.value);
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const guide = buildHealthGuide({
    nights: history.nights,
    steps: pastDays(steps),
    sessionsLast7: history.sessions.filter((session) => session.startsAt.getTime() >= weekAgo),
    coffees: history.food.drinks.filter((drink) => drink.kind === "coffee").map((drink) => drink.at),
    targets: SLEEP_TARGETS,
  });
  const estimatedNights = history.nights.filter((night) => night.source === "estimate").length;
  const thisWeek = history.weeks[history.weeks.length - 1];
  const rangeLabel = range === 7 ? "the last 7 days" : `the last ${range} days`;

  return (
    <div className="space-y-5 sm:space-y-6" data-testid="health-page">
      <PageHeader
        title="Health"
        subtitle={
          <>
            Sleep, movement, food and body ·{" "}
            <span data-testid="health-sync-line">{relativeSync(history.lastSyncAt, now)}</span>
          </>
        }
        actions={
          <>
            <HealthConnect variant="button" hasSynced={history.lastSyncAt !== null} />
            <RangeSwitch range={range} />
          </>
        }
      />

      <HealthConnect variant="card" hasSynced={history.lastSyncAt !== null} />

      {/* Today in four numbers, each against your usual. */}
      <StatGrid columns={4} className="fade-in-delay-1" aria-label="Health today" data-testid="health-today">
        <Tile
          label="Sleep last night"
          value={
            lastNight
              ? `${formatDuration(nightMinutes(lastNight))}${lastNight.source === "estimate" ? " est." : ""}`
              : "No night yet"
          }
          muted={!lastNight}
          note={
            lastNight
              ? `${timeFormat(lastNight.bedAt)} to ${timeFormat(lastNight.wakeAt)}`
              : history.lastNight
                ? `Last one: ${shortDate(history.lastNight.date)}`
                : "Arrives with the phone's sleep"
          }
          detail={
            lastNight
              ? lastNight.source === "estimate"
                ? "From your phone going quiet"
                : versusUsual(nightMinutes(lastNight), history.usualSleepMinutes)
              : null
          }
        />
        <Tile
          label="Steps today"
          value={typeof today?.steps === "number" ? formatNumber(today.steps) : "None yet"}
          muted={typeof today?.steps !== "number"}
          note={history.usual.steps ? `Usual by day's end ${formatNumber(history.usual.steps)}` : "Usual after a week"}
        />
        <Tile
          label="Active calories"
          value={typeof today?.activeCalories === "number" ? `${formatNumber(today.activeCalories)} cal` : "—"}
          muted={typeof today?.activeCalories !== "number"}
          note={
            history.usual.activeCalories
              ? `Usual ${formatNumber(history.usual.activeCalories)} cal`
              : history.seen.activeCalories
                ? "Usual after a week"
                : "Not shared yet"
          }
        />
        <Tile
          label="Sessions this week"
          value={String(history.sessionsThisWeek)}
          note={thisWeek && thisWeek.total > 0 ? groupsLine(thisWeek.groups) : "Walks, strength and mobility count"}
        />
      </StatGrid>

      <div className="fade-in-delay-2 grid gap-5 sm:gap-6 lg:grid-cols-2">
        <GuideCard rows={guide} rangeLabel={rangeLabel} />
        <FoodCard history={history} rangeLabel={rangeLabel} />

        {/* Sleep */}
        <SectionCard
          eyebrow="Sleep"
          title={
            history.sleep.averageMinutes !== null
              ? `${formatDuration(history.sleep.averageMinutes)} a night`
              : "No nights yet"
          }
          aside={<Aside>{history.sleep.nights > 0 ? `${history.sleep.nights} nights in ${rangeLabel}` : null}</Aside>}
        >
          {history.nights.length === 0 ? (
            <EmptyNote>
              Nights show up here once the phone sends sleep from Apple Health, or when you log one on Today. If
              you wear an Oura ring, check that Sleep is on in Oura under Settings, Apple Health.
            </EmptyNote>
          ) : (
            <div className="space-y-5">
              <Facts
                items={[
                  { label: "Bedtime", value: history.sleep.bedtime !== null ? formatClock(history.sleep.bedtime) : "—" },
                  { label: "Wake", value: history.sleep.wake !== null ? formatClock(history.sleep.wake) : "—" },
                  {
                    label: "In bed by 9",
                    value: `${history.sleep.onTimeBed} of ${history.sleep.nights}`,
                  },
                  {
                    label: "Up by 4:30",
                    value: `${history.sleep.onTimeWake} of ${history.sleep.nights}`,
                  },
                ]}
              />
              <div>
                <ChartLabel note={history.usualSleepMinutes ? `dashed line: your usual, ${formatDuration(history.usualSleepMinutes)}` : null}>
                  Time asleep
                </ChartLabel>
                <DayBars
                  testId="sleep-bars"
                  points={history.keys.map((date) => {
                    const night = history.nights.find((candidate) => candidate.date === date);
                    return {
                      date,
                      value: night ? nightMinutes(night) : null,
                      estimated: night?.source === "estimate",
                    };
                  })}
                  color={COLORS.sleep}
                  guide={history.usualSleepMinutes}
                  format={formatDuration}
                />
              </div>
              <div>
                <ChartLabel
                  note={`dashed lines: bed ${formatClock(SLEEP_TARGETS.bedtime)}, up ${formatClock(SLEEP_TARGETS.wake)}`}
                >
                  When you slept
                </ChartLabel>
                <SleepTiming
                  dates={history.keys}
                  nights={history.nights.map((night) => ({
                    date: night.date,
                    bed: night.bedAt.getHours() * 60 + night.bedAt.getMinutes(),
                    wake: night.wakeAt.getHours() * 60 + night.wakeAt.getMinutes(),
                    estimated: night.source === "estimate",
                  }))}
                  targets={SLEEP_TARGETS}
                  color={COLORS.sleep}
                />
              </div>
              {estimatedNights > 0 ? (
                <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }} data-testid="sleep-estimate-note">
                  {estimatedNights === history.nights.length ? "Every night here is" : `${estimatedNights} of ${history.nights.length} nights are`}{" "}
                  estimated from your phone going quiet, drawn lighter. A night from Apple Health replaces the estimate.
                </p>
              ) : null}
              {history.lastNight?.stages ? (
                <div>
                  <ChartLabel>Stages, {shortDate(history.lastNight.date)}</ChartLabel>
                  <StageBar stages={history.lastNight.stages} colors={COLORS.stages} />
                </div>
              ) : null}
            </div>
          )}
        </SectionCard>

        {/* Movement */}
        <SectionCard
          eyebrow="Movement"
          title={
            average(pastDays(steps)) !== null
              ? `${formatNumber(average(pastDays(steps))!)} steps a day`
              : "Steps and sessions"
          }
          aside={<Aside>{history.usual.steps ? `usual ${formatNumber(history.usual.steps)}` : null}</Aside>}
        >
          <div className="space-y-5">
            {steps.some((point) => point.value !== null) ? (
              <>
                <Facts
                  items={[
                    history.seen.distanceMeters
                      ? {
                          label: "Walked and ran",
                          value: formatMiles(
                            distance.reduce((sum, point) => sum + (point.value ?? 0), 0),
                          ),
                        }
                      : null,
                    history.seen.flights
                      ? { label: "Flights a day", value: formatNumber(average(pastDays(flights)) ?? 0) }
                      : null,
                    {
                      label: "Sessions",
                      value: String(history.sessions.length),
                    },
                    {
                      label: "Active time",
                      value: formatDuration(history.sessions.reduce((sum, session) => sum + session.minutes, 0)),
                    },
                  ]}
                />
                <div>
                  <ChartLabel note={history.usual.steps ? "dashed line: your usual" : null}>Steps</ChartLabel>
                  <DayBars
                    testId="steps-bars"
                    points={steps}
                    color={COLORS.steps}
                    guide={history.usual.steps}
                    format={(value) => `${formatNumber(value)} steps`}
                  />
                </div>
              </>
            ) : (
              <EmptyNote>Steps arrive from your iPhone through Apple Health.</EmptyNote>
            )}
            <div>
              <ChartLabel>Sessions by week</ChartLabel>
              {history.sessions.length === 0 ? (
                <EmptyNote>
                  Workouts from Apple Health and exercise you time in Aucosto show up here, grouped as walks,
                  strength, mobility and cardio.
                </EmptyNote>
              ) : (
                <>
                  <StackedColumns
                    height={110}
                    formatTotal={(total) => `${total} ${total === 1 ? "session" : "sessions"}`}
                    columns={history.weeks.map((week) => ({
                      key: week.weekStart,
                      label: shortDate(week.weekStart),
                      total: week.total,
                      segments: GROUP_ORDER.filter((group) => week.groups[group] > 0).map((group) => ({
                        key: group,
                        value: week.groups[group],
                        color: GROUP_COLORS[group],
                      })),
                    }))}
                  />
                  <Legend
                    items={GROUP_ORDER.filter((group) => history.sessions.some((session) => session.group === group)).map(
                      (group) => ({ label: SESSION_GROUP_LABELS[group], color: GROUP_COLORS[group] }),
                    )}
                  />
                </>
              )}
            </div>
          </div>
        </SectionCard>

        {/* Energy */}
        <SectionCard
          eyebrow="Energy"
          title={
            average(pastDays(activeCalories)) !== null
              ? `${formatNumber(average(pastDays(activeCalories))!)} active cal a day`
              : "Calories burned"
          }
          aside={
            <Aside>
              {history.usual.activeCalories ? `usual ${formatNumber(history.usual.activeCalories)}` : null}
            </Aside>
          }
        >
          {history.seen.activeCalories ? (
            <div className="space-y-5">
              <Facts
                items={[
                  history.seen.restingCalories
                    ? {
                        label: "Total burned a day",
                        value: `${formatNumber(
                          (average(pastDays(activeCalories)) ?? 0) + (average(pastDays(restingCalories)) ?? 0),
                        )} cal`,
                      }
                    : null,
                  history.seen.restingCalories
                    ? { label: "Resting a day", value: `${formatNumber(average(pastDays(restingCalories)) ?? 0)} cal` }
                    : null,
                  {
                    label: "Most active day",
                    value: (() => {
                      const best = [...activeCalories]
                        .filter((point) => point.value !== null)
                        .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))[0];
                      return best ? `${formatNumber(best.value!)} cal, ${shortDate(best.date)}` : "—";
                    })(),
                  },
                ]}
              />
              <div>
                <ChartLabel note={history.usual.activeCalories ? "dashed line: your usual" : null}>
                  Active calories
                </ChartLabel>
                <DayBars
                  testId="energy-bars"
                  points={activeCalories}
                  color={COLORS.energy}
                  guide={history.usual.activeCalories}
                  format={(value) => `${formatNumber(value)} cal`}
                />
              </div>
            </div>
          ) : (
            <EmptyNote>
              Active and resting calories come from Oura or your iPhone through Apple Health. In the Aucosto app,
              tap Allow in Apple Health at the top of this page.
            </EmptyNote>
          )}
        </SectionCard>

        {/* Body */}
        <SectionCard
          eyebrow="Body"
          title={history.weight ? `${formatPounds(history.weight.averageKg)} (7-day average)` : "Weight and heart"}
          aside={
            <Aside>
              {history.weight?.changeKg !== null && history.weight?.changeKg !== undefined
                ? `${history.weight.changeKg >= 0 ? "+" : "−"}${Math.abs(kgToLb(history.weight.changeKg)).toFixed(1)} lb over ${rangeLabel.replace("the last ", "")}`
                : null}
            </Aside>
          }
        >
          <div className="space-y-5">
            {history.weight ? (
              <>
                <Facts
                  items={[
                    {
                      label: "Latest",
                      value: `${formatPounds(history.weight.latestKg)}`,
                    },
                    { label: "On", value: shortDate(history.weight.latestDate) },
                    { label: "Readings", value: String(history.weight.readings) },
                  ]}
                />
                <TrendLine
                  testId="weight-trend"
                  dates={history.keys}
                  color={COLORS.body}
                  format={(kg) => `${kgToLb(kg).toFixed(0)} lb`}
                  points={weightAverages(history.weights)
                    .filter((point) => history.keys.includes(point.date))
                    .map((point) => ({ date: point.date, value: point.kg, smooth: point.averageKg }))}
                />
              </>
            ) : (
              <EmptyNote>
                Log a weight below, or let a scale app write to Apple Health. The page shows a 7-day average so
                one reading never decides the trend.
              </EmptyNote>
            )}
            <LogWeightForm />
            <HeartRows history={history} />
          </div>
        </SectionCard>

        <SourcesCard sources={history.sources} todayKey={history.todayKey} />
      </div>

      {/* Recent sessions */}
      <div className="fade-in-delay-2">
        <SectionCard eyebrow="Sessions" title={`Workouts in ${rangeLabel}`}>
          {history.sessions.length === 0 ? (
            <EmptyNote>Nothing yet. A walk with Arlo counts once your phone or a timer records it.</EmptyNote>
          ) : (
            <ul data-testid="health-sessions">
              {history.sessions.slice(0, 12).map((session) => (
                <SessionRow key={session.id} session={session} />
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

type History = Awaited<ReturnType<typeof loadHealthHistory>>;

const GUIDE_WORD: Record<GuideStatus, string> = { there: "There", short: "Room to grow", unknown: "Not enough yet" };

/** Your days beside what good research suggests, each with its reason. */
function GuideCard({ rows, rangeLabel }: { rows: GuideRow[]; rangeLabel: string }) {
  const known = rows.filter((row) => row.status !== "unknown");
  const there = known.filter((row) => row.status === "there").length;
  return (
    <SectionCard
      eyebrow="Next to the research"
      title={known.length > 0 ? `${there} of ${known.length} where studies point` : "Not enough data yet"}
      aside={<Aside>{rangeLabel}</Aside>}
    >
      <ul className="divide-y" data-testid="health-guide">
        {rows.map((row) => (
          <li key={row.id} className="py-2.5 first:pt-0 last:pb-0" style={{ borderColor: "var(--border-soft)" }} data-testid={`guide-${row.id}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                {row.label}
              </span>
              <span
                className="shrink-0 text-[0.75rem]"
                style={{ color: row.status === "there" ? "var(--positive)" : "var(--text-muted)" }}
              >
                {GUIDE_WORD[row.status]}
              </span>
            </div>
            <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              {row.yours}
            </p>
            {row.next ? (
              <p className="mt-0.5 text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
                {row.next}
              </p>
            ) : null}
            <Why id={row.id} />
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

/** Meals, water and coffee: log at the top, the window's pattern below. */
function FoodCard({ history, rangeLabel }: { history: History; rangeLabel: string }) {
  const today = history.food.meals.filter((meal) => localDayKey(meal.at) === history.todayKey);
  const summary = history.mealSummary;
  const clockOf = (date: Date) =>
    `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  const drinkCount = (kind: "water" | "coffee"): DrinkCount => {
    const list = history.food.drinks.filter((drink) => drink.kind === kind && localDayKey(drink.at) === history.todayKey);
    const last = list[list.length - 1];
    return { count: list.length, lastLabel: last ? timeFormat(last.at) : null };
  };
  const share = (label: string, tag: TagCount) =>
    tag.known > 0 ? { label, value: `${tag.yes} of ${tag.known}` } : null;
  const eaten = average(
    measureSeries(history.days, history.keys, "foodCalories")
      .filter((point) => point.date < history.todayKey)
      .map((point) => point.value),
  );
  return (
    <SectionCard
      eyebrow="Food"
      title={today.length > 0 ? `${today.length} ${today.length === 1 ? "meal" : "meals"} today` : "What did you eat?"}
      aside={
        <Aside>
          {summary.meals > 0 ? `${summary.meals} ${summary.meals === 1 ? "meal" : "meals"} in ${rangeLabel}` : null}
        </Aside>
      }
    >
      <div className="space-y-5" id="food" data-testid="food-card">
        <FoodToday
          rows={today.map((meal) => ({
            id: meal.id,
            title: mealTitle(meal),
            text: meal.text,
            clock: clockOf(meal.at),
            atIso: meal.at.toISOString(),
            timeLabel: timeFormat(meal.at),
            tags: mealTagLine(meal),
            protein: meal.protein,
            plants: meal.plants,
            out: meal.out,
            fromTime: meal.source === "time",
          }))}
          usual={history.usualMeals}
          water={drinkCount("water")}
          coffee={drinkCount("coffee")}
          lastCoffee={formatClock(lastCoffeeBy(SLEEP_TARGETS.bedtime))}
        />
        {summary.meals > 0 ? (
          <>
            <Facts
              items={[
                share("With protein", summary.protein),
                share("With veg or fruit", summary.plants),
                share("Ate out", summary.out),
                summary.lastMeal !== null ? { label: "Usually eat last", value: formatClock(summary.lastMeal) } : null,
                eaten !== null ? { label: "Eaten a day", value: `${formatNumber(eaten)} cal` } : null,
              ]}
            />
            <div>
              <ChartLabel>When you ate</ChartLabel>
              <MealTimes
                dates={history.keys}
                color={COLORS.food}
                meals={history.food.meals.map((meal) => ({
                  id: meal.id,
                  date: localDayKey(meal.at),
                  minutes: meal.at.getHours() * 60 + meal.at.getMinutes(),
                  title: mealTitle(meal),
                }))}
              />
            </div>
          </>
        ) : (
          <EmptyNote>
            A few words is enough, and time you log as Eating counts by itself. After a few days this shows when you
            eat and how often a meal had protein or veg.
          </EmptyNote>
        )}
        <FoodAppConnect />
      </div>
    </SectionCard>
  );
}

const SOURCE_HELP: Record<DataSource["key"], string> = {
  steps: "Your iPhone counts these. Open the Aucosto app to send them.",
  activeCalories: "From Oura or your iPhone, through Apple Health.",
  sleep:
    "Nothing is writing sleep to Apple Health. With Oura, turn on Sleep in its Apple Health settings; with only an iPhone, set a sleep schedule in the Health app.",
  workouts: "In Strava, open Settings, Manage Apps and Devices, Health, and turn on Send to Health.",
  weight: "Log it above, from the + button, or with a scale that writes to Apple Health.",
  restingHeartRate: "Needs a ring or watch that writes it to Apple Health.",
};

/** Each measure and when it last arrived; a gap says where to look. */
function SourcesCard({ sources, todayKey }: { sources: DataSource[]; todayKey: string }) {
  const fresh = sources.filter((source) => source.fresh).length;
  return (
    <SectionCard eyebrow="What's coming in" title={`${fresh} of ${sources.length} arriving`}>
      <ul data-testid="health-sources">
        {sources.map((source) => (
          <li key={source.key} className="border-t py-2.5 first:border-t-0" style={{ borderColor: "var(--border-soft)" }}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                {source.label}
              </span>
              <span className="shrink-0 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                {source.lastDate === null
                  ? "Nothing lately"
                  : source.lastDate === todayKey
                    ? "Today"
                    : `Last ${shortDate(source.lastDate)}`}
              </span>
            </div>
            {source.fresh ? null : (
              <p className="mt-0.5 text-[0.75rem] leading-[1.5]" style={{ color: "var(--text-faint)" }}>
                {SOURCE_HELP[source.key]}
              </p>
            )}
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

function RangeSwitch({ range }: { range: HealthRange }) {
  return (
    <Segmented
      aria-label="Range"
      data-testid="health-range"
      scroll={false}
      value={String(range)}
      options={HEALTH_RANGES.map((days) => ({
        value: String(days),
        label: `${days}d`,
        href: `/app/health?range=${days}`,
      }))}
    />
  );
}

function Tile({
  label,
  value,
  note,
  detail,
  muted = false,
}: {
  label: string;
  value: string;
  note?: string | null;
  detail?: string | null;
  muted?: boolean;
}) {
  return (
    <StatTile
      label={label}
      value={value}
      muted={muted}
      hint={
        note || detail ? (
          <>
            {note}
            {detail ? (
              <span className="block" style={{ color: "var(--text-muted)" }}>
                {detail}
              </span>
            ) : null}
          </>
        ) : null
      }
    />
  );
}

function Facts({ items }: { items: Array<{ label: string; value: string } | null> }) {
  const real = items.filter((item): item is { label: string; value: string } => item !== null);
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
      {real.map((item) => (
        <div key={item.label}>
          <dt className="text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
            {item.label}
          </dt>
          <dd className="tabular text-[0.9375rem] font-semibold" style={{ color: "var(--text)" }}>
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ChartLabel({ children, note = null }: { children: ReactNode; note?: string | null }) {
  return (
    <p className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-[0.75rem]">
      <span className="font-medium" style={{ color: "var(--text-muted)" }}>
        {children}
      </span>
      {note ? <span style={{ color: "var(--text-faint)" }}>{note}</span> : null}
    </p>
  );
}

function Aside({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <span className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
      {children}
    </span>
  );
}

function Legend({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

function groupsLine(groups: Record<SessionGroup, number>): string {
  return GROUP_ORDER.filter((group) => groups[group] > 0)
    .map((group) => `${SESSION_GROUP_LABELS[group].toLowerCase()} ${groups[group]}`)
    .join(" · ");
}

function HeartRows({ history }: { history: Awaited<ReturnType<typeof loadHealthHistory>> }) {
  const rows: Array<{ key: string; label: string; unit: string; measure: "restingHeartRate" | "respiratoryRate" | "hrvMs" }> = [
    { key: "rhr", label: "Resting heart rate", unit: "bpm", measure: "restingHeartRate" },
    { key: "breath", label: "Breathing rate at night", unit: "per min", measure: "respiratoryRate" },
    { key: "hrv", label: "Heart rate variability", unit: "ms", measure: "hrvMs" },
  ];
  const shown = rows.filter((row) => history.seen[row.measure]);
  if (shown.length === 0) return null;
  return (
    <div className="space-y-4 border-t pt-4" style={{ borderColor: "var(--border-soft)" }} data-testid="heart-rows">
      {shown.map((row) => {
        const series = measureSeries(history.days, history.keys, row.measure);
        const points = series
          .filter((point): point is { date: string; value: number } => point.value !== null)
          .map((point) => ({ date: point.date, value: point.value }));
        const mean = average(points.map((point) => point.value));
        const latest = points[points.length - 1];
        return (
          <div key={row.key}>
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
                {row.label}
              </span>
              <span className="tabular text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                {latest ? `${latest.value.toFixed(row.measure === "respiratoryRate" ? 1 : 0)} ${row.unit}` : "—"}
                {mean !== null ? ` · average ${mean.toFixed(row.measure === "respiratoryRate" ? 1 : 0)}` : ""}
              </span>
            </div>
            {points.length > 1 ? (
              <TrendLine
                dates={history.keys}
                color={COLORS.heart}
                format={(value) => value.toFixed(row.measure === "respiratoryRate" ? 1 : 0)}
                points={points}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function SessionRow({ session }: { session: HealthSession }) {
  const day = session.startsAt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const facts = [
    formatDuration(session.minutes),
    session.distanceMeters ? formatMiles(session.distanceMeters) : null,
    session.energyKcal ? `${formatNumber(session.energyKcal)} cal` : null,
  ].filter(Boolean);
  const source =
    session.source === "timed"
      ? "Timed in Aucosto"
      : session.logged
        ? "Apple Health · in your time"
        : "Apple Health";
  return (
    <li
      className="flex items-center justify-between gap-3 border-t py-2.5 first:border-t-0"
      style={{ borderColor: "var(--border-soft)" }}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className="inline-block h-2 w-2 shrink-0 rounded-full"
          style={{ background: GROUP_COLORS[session.group] }}
          aria-hidden
        />
        <div className="min-w-0">
          <p className="truncate text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
            {session.label}
          </p>
          <p className="truncate text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {day}, {timeFormat(session.startsAt)} · {source}
          </p>
        </div>
      </div>
      <span className="tabular shrink-0 text-right text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        {facts.join(" · ")}
      </span>
    </li>
  );
}

