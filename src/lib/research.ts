// Why Aucosto says what it says: one entry per piece of advice or per number
// that changes the plan, with how strong the evidence is and where it comes
// from. Josh, 2026-12-25: recommendations and adjustments "should come from
// research". <Why id="…"/> shows an entry beside the advice; the whole list is
// at /app/insights/research and, for agents, GET /api/assistant/research.
//
// Rules for this file:
// - New advice, or a new number behind advice, needs an entry here.
// - Say "thumb" when nobody has tested the number. An honest default is fine;
//   a default dressed up as science is not.
// - Numbers come from the rule's own constant, so the text can't drift.
// - `found` is what the study measured, `limits` is what it doesn't show.
// - Entries were written from abstracts and summaries, not full papers.
//
// Pure; tested in tests/research.test.ts.

import { LOCK_UNLOCK_MINUTES } from "@/lib/app-lock";
import { STREAK_GOAL_DAYS } from "@/lib/app-streak";
import { GOAL_BLOCK_MINUTES, GREEN_SHARE } from "@/lib/day-score";
import { GOAL_BLOCK_MAX, GOAL_BLOCK_MIN, GOAL_BLOCKS_A_DAY } from "@/lib/day-builder";
import { NEXT_TO_LATER_DAYS } from "@/lib/do-tidy";
import { LONG_SPEND_MULTIPLE, SPEND_MULTIPLE } from "@/lib/finance-enough";
import { EMERGENCY_MONTHS, HIGH_INTEREST_BPS } from "@/lib/finance-ladder";
import { TRIM_KEEP, TRIM_OFFER_FROM } from "@/lib/habit-trim";
import {
  CAFFEINE_HOURS_BEFORE_BED,
  EFFICIENCY_HIGH,
  EFFICIENCY_LOW,
  MOVE_MINUTES_WEEK,
  SLEEP_MIN_MINUTES,
  STEPS_TARGET,
  STRENGTH_DAYS_WEEK,
} from "@/lib/health-guide";
import { DATE_CHORE_CADENCE_DAYS } from "@/lib/home";
import { SURE_GROUP_DAYS } from "@/lib/insights/patterns";
import { DURATION_MINIMUMS } from "@/lib/learned-durations";
import { LOW_DAY_SHORT_SLEEP_MINUTES } from "@/lib/low-day";
import { COMEBACK_AFTER_DAYS, GOOD_WEEK_DAYS, MAX_BLOCKS_A_DAY, PARTS } from "@/lib/mini-me-earning";
import { ROOM_LADDERS } from "@/lib/mini-me-rooms";
import { BLOCK_MINUTES } from "@/lib/mini-me-focus";
import { PLAN_BLOCK_CAP, WORK_BUFFER_MINUTES } from "@/lib/plan-load";
import { CIRCLE_TARGET } from "@/lib/rolodex-circle";
import { FIT_CHUNK_MINUTES, WORK_OVERRUN } from "@/lib/task-fit";
import { RAIN_LIKELY, TOO_COLD, TOO_HOT } from "@/lib/task-moment";
import { STEP_DEADLINE_DAYS, STEP_MINUTES } from "@/lib/project-steps";
import { NOW_LIMIT } from "@/lib/projects";
import { PRIORITY_LIMIT } from "@/lib/weekly-review";
import { TRIAL_DAYS } from "@/lib/trials";
import { DECISION_SCORE_FROM } from "@/lib/decisions";

/** How much weight the advice can carry. */
export type Basis = "strong" | "mixed" | "yours" | "thumb";

export const BASIS_LABEL: Record<Basis, string> = {
  strong: "Good evidence",
  mixed: "Some evidence",
  yours: "From your own days",
  thumb: "Rule of thumb",
};

export const BASIS_MEANING: Record<Basis, string> = {
  strong: "Expert guidelines, or many studies that agree.",
  mixed: "Real studies, but small, short, indirect or in disagreement.",
  yours: "Worked out from what you tracked, or something you told Aucosto.",
  thumb: "A sensible default. Nobody has tested the number, so change it freely.",
};

export type ResearchSource = { label: string; url: string };

export type AdviceArea = "Sleep and energy" | "Movement and food" | "Phone and focus" | "Planning" | "Habits" | "Money" | "People" | "Projects";

export type Advice = {
  id: string;
  area: AdviceArea;
  /** What Aucosto does or tells you. */
  rule: string;
  basis: Basis;
  /** What was found, in a sentence or two. */
  found: string;
  /** What the evidence does not show. */
  limits: string | null;
  sources: ResearchSource[];
};

const hours = (minutes: number) => minutes / 60;
const pct = (share: number) => Math.round(share * 100);

const S = {
  aasm: { label: "Sleep medicine consensus, 2015", url: "https://www.aasm.org/resources/pdf/adultsleepdurationconsensus.pdf" },
  vanDongen: { label: "Van Dongen, Sleep, 2003", url: "https://pubmed.ncbi.nlm.nih.gov/12683469/" },
  nsf: { label: "Ohayon, Sleep Health, 2017", url: "https://pubmed.ncbi.nlm.nih.gov/28346153/" },
  windred: { label: "Windred, Sleep, 2024", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10782501/" },
  tefft: { label: "Tefft, Sleep, 2018", url: "https://doi.org/10.1093/sleep/zsy144" },
  gardiner: { label: "Gardiner, Sleep Medicine Reviews, 2023", url: "https://pubmed.ncbi.nlm.nih.gov/36870101/" },
  drake: { label: "Drake, J. Clinical Sleep Medicine, 2013", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC3805807/" },
  ding: { label: "Ding, Lancet Public Health, 2025", url: "https://pubmed.ncbi.nlm.nih.gov/40713949/" },
  who: { label: "World Health Organization, 2020", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7719906/" },
  valtin: { label: "Valtin, American J. of Physiology, 2002", url: "https://pubmed.ncbi.nlm.nih.gov/12376390/" },
  oneSec: { label: "Grüning, PNAS, 2023", url: "https://synosys.github.io/publication/phillipp-2023-smartphone" },
  lockntype: { label: "Kim, CHI, 2019", url: "https://koasas.kaist.ac.kr/handle/10203/263441" },
  wellspent: { label: "Wellspent trial, JMIR mHealth, 2026", url: "https://mhealth.jmir.org/2026/1/e56824" },
  restriction: { label: "Social media limits, review of 32 trials", url: "https://www.rti.org/publication/the-effects-of-social-media-restriction-meta-analytic-evidence-fr" },
  lemahieu: { label: "Lemahieu, Scientific Reports, 2025", url: "https://www.news-medical.net/news/20250306/Does-abstaining-from-social-media-make-us-happier-people-Probably-not.aspx" },
  hjetland: { label: "Hjetland, Frontiers in Psychiatry, 2025", url: "https://doi.org/10.3389/fpsyt.2025.1548273" },
  bedtimePhone: { label: "He, PLOS ONE, 2020", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7010281/" },
  reedSwap: { label: "Reed, J. of Technology in Behavioral Science, 2023", url: "https://link.springer.com/article/10.1007/s41347-023-00304-7" },
  bochumSwap: { label: "Ruhr University Bochum, 642 people, 2022", url: "https://www.sciencedaily.com/releases/2022/09/220907105433.htm" },
  biwer: { label: "Biwer, British J. of Educational Psychology, 2023", url: "https://pubmed.ncbi.nlm.nih.gov/36859717/" },
  breaks2025: { label: "Pomodoro and self-timed breaks, 2025", url: "https://www.mdpi.com/2076-328X/15/7/861" },
  albulescu: { label: "Albulescu, PLOS ONE, 2022", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9432722/" },
  bennett: { label: "Bennett, J. of Organizational Behavior, 2018", url: "https://repub.eur.nl/pub/105021" },
  buehler: { label: "Buehler, planning fallacy, 1994", url: "https://doi.org/10.1037/0022-3514.67.3.366" },
  forsyth: { label: "Forsyth and Burt, Memory & Cognition, 2008", url: "https://doi.org/10.3758/MC.36.4.791" },
  dalton: { label: "Dalton and Spiller, J. of Consumer Research, 2012", url: "https://doi.org/10.1086/664500" },
  sheeran: { label: "Sheeran, review of 642 tests, 2024", url: "https://kops.uni-konstanz.de/handle/123456789/69905" },
  harkin: { label: "Harkin, Psychological Bulletin, 2016", url: "https://doi.org/10.1037/bul0000025" },
  singh: { label: "Singh, review of 20 studies, 2024", url: "https://pubmed.ncbi.nlm.nih.gov/39685110/" },
  lally: { label: "Lally, University College London, 2009", url: "https://www.ucl.ac.uk/news/2009/aug/how-long-does-it-take-form-habit" },
  streaks: { label: "Silverman and Barasch, J. of Consumer Research, 2023", url: "https://doi.org/10.1093/jcr/ucac029" },
  reserves: { label: "Sharif and Shu, emergency reserves, 2019", url: "https://chibe.upenn.edu/publications/nudging-persistence-after-failure-through-emergency-reserves/" },
  breines: { label: "Breines and Chen, 2012", url: "https://pubmed.ncbi.nlm.nih.gov/22645164/" },
  vanguard: { label: "Vanguard emergency savings study, 2025", url: "https://corporate.vanguard.com/content/corporatesite/us/en/corp/articles/emergency-savings-may-hold-key-financial-well-being" },
  morningstar: { label: "Morningstar safe withdrawal research", url: "https://www.morningstar.com/retirement/morningstars-retirement-income-research-finding-your-safe-withdrawal-rate" },
  dates: { label: "The Date Night Opportunity, 2023", url: "https://wheatley.byu.edu/date-night-report" },
  dunbar: { label: "Lindenfors, Biology Letters, 2021", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8103230/" },
  reachingOut: { label: "Liu, J. of Personality and Social Psychology, 2023", url: "https://doi.org/10.1037/pspi0000402" },
  bandura: { label: "Bandura and Schunk, J. of Personality and Social Psychology, 1981", url: "https://doi.org/10.1037/0022-3514.41.3.586" },
  camuffo: { label: "Camuffo, Strategic Management Journal, 2024", url: "https://openaccess.city.ac.uk/id/eprint/32437" },
  mcii: { label: "Wang, planning for obstacles, 21 studies, 2021", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8149892/" },
  megastudy: { label: "Milkman, 61,293 gym members, 2021", url: "https://www.cmu.edu/dietrich/news/news-stories/2021/megastudy-exercise.html" },
  leroy: { label: "Leroy and Glomb, ready-to-resume plans, 2018", url: "https://www.washington.edu/news/2018/01/16/task-interrupted-a-plan-for-returning-helps-you-move-on/" },
  selfTrials: { label: "Self-trial of 447 people, 2020", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7336867/" },
  commitment: { label: "Commitment contracts, 1,629 people, 2023", url: "https://lup.lub.lu.se/search/files/173497229/WP23_4.pdf" },
  coulter: { label: "Exciting activities, 101 couples", url: "https://rune.une.edu.au/web/handle/1959.11/14155" },
  subtraction: { label: "Adams, Nature, 2021", url: "https://sciencedaily.com/releases/2021/04/210407135801.htm" },
  retrieval: { label: "Spaced retrieval, review of 29 studies, 2021", url: "https://link.springer.com/10.1007/s10648-020-09572-8" },
  forecasting: { label: "Forecast training, 2016", url: "https://core-cms.cambridgecore.org/core/product/123EB18425391D05FA6581FDBB3F309F/core-reader" },
  routines: { label: "Beshears, gym routines, Management Science, 2020", url: "https://www.hbs.edu/faculty/Pages/item.aspx?num=59135" },
  control: { label: "Dietvorst, Management Science, 2018", url: "https://repository.upenn.edu/marketing_papers/389" },
} satisfies Record<string, ResearchSource>;

const LIST = [
  // ── Sleep and energy ─────────────────────────────────────────────────────
  {
    id: "sleep-length",
    area: "Sleep and energy",
    rule: `Aim for ${hours(SLEEP_MIN_MINUTES)} hours asleep or more, most nights.`,
    basis: "strong",
    found:
      "The two US sleep-medicine societies recommend 7 or more hours for adults. In a lab study, people held to 6 hours in bed got steadily worse at thinking tasks over two weeks and mostly didn't notice.",
    limits: "It is a guideline for most adults. Some people need more, and one short night is not the problem.",
    sources: [S.aasm, S.vanDongen],
  },
  {
    id: "bedtime",
    area: "Sleep and energy",
    rule: "Work bedtime back from the wake time, allowing for time awake in bed.",
    basis: "mixed",
    found: `A sleep panel counts being asleep ${pct(EFFICIENCY_LOW)}% or more of the time in bed as good sleep, so ${hours(SLEEP_MIN_MINUTES)} hours asleep takes more than ${hours(SLEEP_MIN_MINUTES)} in bed.`,
    limits: `Aucosto assumes ${pct(EFFICIENCY_LOW)} to ${pct(EFFICIENCY_HIGH)}%. Your own share is only known once a ring or watch measures it.`,
    sources: [S.nsf, S.aasm],
  },
  {
    id: "steady-sleep",
    area: "Sleep and energy",
    rule: "Keep the same wake time, weekends included.",
    basis: "mixed",
    found:
      "In about 61,000 adults, how regular sleep was predicted the risk of dying early better than how long it was.",
    limits: "People were watched, not assigned, so steady sleep may be a sign of good health and not only a cause.",
    sources: [S.windred],
  },
  {
    id: "low-day",
    area: "Sleep and energy",
    rule: `Under ${hours(LOW_DAY_SHORT_SLEEP_MINUTES)} hours of sleep, offer a smaller day. Under 5, a word about driving.`,
    basis: "mixed",
    found:
      "Short sleep slows thinking, often without people noticing. Drivers who had slept 4 to 5 of the last 24 hours had about four times the crash risk of those who slept 7. After a setback, treating yourself kindly raised motivation in four experiments.",
    limits: `Nobody has tested a "low day" itself. The ${hours(LOW_DAY_SHORT_SLEEP_MINUTES)}-hour line and the list of steps come from what you said helps.`,
    sources: [S.vanDongen, S.tefft, S.breines],
  },
  {
    id: "coffee",
    area: "Sleep and energy",
    rule: `Last coffee about ${Math.round(CAFFEINE_HOURS_BEFORE_BED)} hours before bed.`,
    basis: "mixed",
    found: `Across 24 studies caffeine cut sleep by about 45 minutes, and one cup needed about ${CAFFEINE_HOURS_BEFORE_BED} hours to stop mattering. In a small trial, a large dose 6 hours before bed cost over an hour of sleep that people didn't notice losing.`,
    limits: "People clear caffeine at very different speeds. If you sleep 7 hours after a later cup, trust that.",
    sources: [S.gardiner, S.drake],
  },
  // ── Movement and food ────────────────────────────────────────────────────
  {
    id: "steps",
    area: "Movement and food",
    rule: `${STEPS_TARGET.toLocaleString("en-US")} steps a day.`,
    basis: "strong",
    found: `Pooling 57 studies, most of the benefit for early death, heart disease and dementia had arrived by 5,000 to ${STEPS_TARGET.toLocaleString("en-US")} steps. 10,000 is not a threshold.`,
    limits:
      "More still helped for some outcomes. These studies watched people and averaged many days, so the 3,000 used on a low day and the hour-by-hour pace are our defaults.",
    sources: [S.ding],
  },
  {
    id: "movement",
    area: "Movement and food",
    rule: `${MOVE_MINUTES_WEEK} minutes of movement a week, plus strength on ${STRENGTH_DAYS_WEEK} days.`,
    basis: "strong",
    found: `The World Health Organization advises adults to do ${MOVE_MINUTES_WEEK} to 300 minutes a week that raise the heart rate, and to train the major muscles on ${STRENGTH_DAYS_WEEK} or more days.`,
    limits: "A walk counts when it's brisk. Aucosto counts every session it sees, so slow strolls make this look better than it is.",
    sources: [S.who],
  },
  {
    id: "water",
    area: "Movement and food",
    rule: "Eight glasses of water is a counter, not a target to worry about.",
    basis: "thumb",
    found: "A review that looked for evidence behind eight glasses a day found none for healthy adults. Food and coffee count too.",
    limits: "Heat, long workouts and some health conditions do call for more.",
    sources: [S.valtin],
  },
  {
    id: "meal-gap",
    area: "Movement and food",
    rule: "Mini Josh looks hungry after 6 hours with no meal logged.",
    basis: "thumb",
    found: "This is a reminder to eat and to log it. We have no study showing that 6 hours is a limit.",
    limits: "Eating less often on purpose is fine.",
    sources: [],
  },
  // ── Phone and focus ──────────────────────────────────────────────────────
  {
    id: "phone-pause",
    area: "Phone and focus",
    rule: "A short wait and an easy way out before a watched app opens.",
    basis: "mixed",
    found:
      "In a six-week study of 280 people using a pause like this, they backed out 36% of the time and opened the apps 57% less by the end. The easy way out worked best and the wait helped. In another study even a single extra button cut use by 13%.",
    limits: "The message on the screen did nothing, so don't expect the words to work. The exact number of seconds is our default.",
    sources: [S.oneSec, S.lockntype],
  },
  {
    id: "phone-limit",
    area: "Phone and focus",
    rule: "Opening a watched app takes a number of minutes, and your phone tells you when they're up.",
    basis: "mixed",
    found:
      "In a three-week trial with 70 people, a reminder at a limit they had set themselves cut their worst app by about 29 minutes a day.",
    limits: "One short trial. The minutes on offer are our default.",
    sources: [S.wellspent],
  },
  {
    id: "better-picks",
    area: "Phone and focus",
    rule: "When an app is paused, offer one thing worth watching or reading.",
    basis: "mixed",
    found:
      "In a two-week trial with 642 people, cutting social media by half an hour a day helped mood, and doing that plus more exercise helped more. In a trial with 50 students, the group asked to swap in another activity mostly didn't do it.",
    limits: "Nobody tested videos or articles as the swap. Moving is the better proven choice. One at a time and about 15 minutes are our defaults.",
    sources: [S.bochumSwap, S.reedSwap],
  },
  {
    id: "phone-time",
    area: "Phone and focus",
    rule: "Mini Josh's mood drops as time on watched apps grows.",
    basis: "mixed",
    found: "Across 32 trials, limiting social media improved well-being a little. Another review of ten studies of quitting it found no change.",
    limits: "Expect time back more than happiness. The minutes where his mood changes are our default.",
    sources: [S.restriction, S.lemahieu],
  },
  {
    id: "phone-bed",
    area: "Phone and focus",
    rule: "From 9 PM the pause sends you to bed instead of a task, and phone time counts double.",
    basis: "mixed",
    found:
      "Among 45,000 students, each hour of screens in bed went with 24 minutes less sleep. In a small trial, no phone for the last 30 minutes helped people sleep longer.",
    limits: "The big study can't show cause and the trial had 38 people. Counting it double is our choice, 9 PM is your bedtime, and the phone day running 4 AM to 4 AM is your ask.",
    sources: [S.hjetland, S.bedtimePhone],
  },
  {
    id: "phone-lock",
    area: "Phone and focus",
    rule: `The app stays shut until your tasks are done, then opens for ${LOCK_UNLOCK_MINUTES} minutes.`,
    basis: "thumb",
    found: "You asked for this gate. Making an app harder to open does cut use, but we have no study of earning minutes with tasks.",
    limits: null,
    sources: [S.lockntype],
  },
  {
    id: "focus-length",
    area: "Phone and focus",
    rule: `Focus sessions of ${BLOCK_MINUTES} minutes.`,
    basis: "mixed",
    found:
      "Students on a fixed 24-minutes-on, 6-off rhythm got the same work done in less time and felt less tired than those who took breaks when they liked. A later study found no difference.",
    limits: `${BLOCK_MINUTES} is a convention, not a best length. If you're going well, keep going.`,
    sources: [S.biwer, S.breaks2025],
  },
  // ── Planning ─────────────────────────────────────────────────────────────
  {
    id: "right-now",
    area: "Planning",
    rule: "Suggest the tasks that fit where you are, the hour, the weather, your plan and the time left.",
    basis: "yours",
    found:
      "You asked for this, and the lines in it are yours: job tasks stay in work hours, early mornings are for Dash, evenings lean toward home. Anything that can't be done now waits, and each pick says why it's there.",
    limits: `No study sets the order. The points, the shop and calling hours, and the weather limits (${RAIN_LIKELY}% chance of rain, ${TOO_COLD}° to ${TOO_HOT}°) are our defaults.`,
    sources: [],
  },
  {
    id: "durations",
    area: "Planning",
    rule: `Size a block by how long it really took, once there are ${DURATION_MINIMUMS.usual} sessions.`,
    basis: "strong",
    found:
      "People guess their own tasks too short: in the classic study only about 30% finished when they said they would. Looking at how long it took last time is the usual fix.",
    limits: `Until there's history, work tasks get ${pct(WORK_OVERRUN - 1)}% extra, which is how far yours have run over.`,
    sources: [S.buehler],
  },
  {
    id: "built-day",
    area: "Planning",
    rule: "Draft the day from your own week, your goals' hours and what's due. You untick what doesn't fit.",
    basis: "mixed",
    found:
      "People were much more willing to follow an imperfect formula when they could change its answer, even slightly. In a gym experiment, people rewarded only for going at a set time went less often than people rewarded for going at any time. So a goal gets its usual hour when that's free, and another one near the hours you've done it before when it isn't.",
    limits: `Neither study is about planning a day. Sharing a goal's hours evenly over the days left, ${GOAL_BLOCK_MIN} to ${GOAL_BLOCK_MAX} minutes at a time and ${GOAL_BLOCKS_A_DAY} goals a day, is our default.`,
    sources: [S.control, S.routines],
  },
  {
    id: "block-cap",
    area: "Planning",
    rule: `At most ${PLAN_BLOCK_CAP} blocks a day.`,
    basis: "yours",
    found: `No study gives a number. Your own days came apart when the plan went past about ${PLAN_BLOCK_CAP}.`,
    limits: null,
    sources: [],
  },
  {
    id: "breather",
    area: "Planning",
    rule: `Leave ${WORK_BUFFER_MINUTES} minutes after a work block.`,
    basis: "mixed",
    found:
      "Across 22 samples, short breaks gave people a little more energy and less tiredness. After draining work, 10 minutes or less looked too short to bring performance back.",
    limits: `${WORK_BUFFER_MINUTES} is our pick above that 10. It also covers your work running over.`,
    sources: [S.albulescu],
  },
  {
    id: "planned-rest",
    area: "Planning",
    rule: "Put some rest in the day.",
    basis: "mixed",
    found: "Pooling 54 samples and about 26,000 workers, people who switched off from work in their free time were less tired and had more energy.",
    limits: "That's about switching off after work. Whether rest has to be planned wasn't tested.",
    sources: [S.bennett],
  },
  {
    id: "split-tasks",
    area: "Planning",
    rule: `Split long tasks into pieces of ${FIT_CHUNK_MINUTES} minutes or less.`,
    basis: "mixed",
    found: "People set aside more, and more realistic, time when they estimate the pieces instead of the whole.",
    limits: `Tested on tasks under two hours. ${FIT_CHUNK_MINUTES} minutes is our default.`,
    sources: [S.forsyth],
  },
  {
    id: "stale-tasks",
    area: "Planning",
    rule: `Move tasks untouched for ${NEXT_TO_LATER_DAYS} days out of the way.`,
    basis: "thumb",
    found: "This keeps the list short enough to read. We have no study behind the number of days, and every move can be undone.",
    limits: null,
    sources: [],
  },
  {
    id: "weekly-review",
    area: "Planning",
    rule: `Look back once a week and pick up to ${PRIORITY_LIMIT} things.`,
    basis: "strong",
    found: "In 138 randomized studies, checking progress helped people reach their goals, more so when it was written down.",
    limits: `Weekly, and ${PRIORITY_LIMIT} picks, are our defaults.`,
    sources: [S.harkin],
  },
  // ── Habits ───────────────────────────────────────────────────────────────
  {
    id: "few-habits",
    area: "Habits",
    rule: `From ${TRIM_OFFER_FROM} habits on, offer to keep about ${TRIM_KEEP}.`,
    basis: "mixed",
    found: "Planning when and where works well for one goal. Doing it for several at once mostly stopped helping, because people saw how hard it would be to fit them all.",
    limits: `The study compared one goal with several. ${TRIM_KEEP} is our number.`,
    sources: [S.dalton],
  },
  {
    id: "habit-cue",
    area: "Habits",
    rule: 'Tie a habit to something you already do: "after coffee, stretch".',
    basis: "strong",
    found: "Across 642 tests, deciding in advance \"when X happens, I'll do Y\" helped people follow through.",
    limits: "It works best for things you already want to do.",
    sources: [S.sheeran],
  },
  {
    id: "miss-twice",
    area: "Habits",
    rule: "One miss is fine. Aucosto speaks up at the second in a row.",
    basis: "mixed",
    found: "One missed day made little difference to forming a habit, while repeated misses did. It took about two months for the typical person, with a very wide spread.",
    limits: "Two in a row as the line is our reading. No study tested it.",
    sources: [S.lally, S.singh],
  },
  {
    id: "streak-slack",
    area: "Habits",
    rule: `A good week is ${STREAK_GOAL_DAYS} days of 7, and rest days don't break it.`,
    basis: "mixed",
    found: "Seeing a broken streak made people do less afterwards, and being able to repair it softened that. Goals with a few spare days built in kept people going after a slip.",
    limits: `${STREAK_GOAL_DAYS} of 7 is our choice.`,
    sources: [S.streaks, S.reserves],
  },
  {
    id: "green-day",
    area: "Habits",
    rule: `A day turns green at ${Math.round(GREEN_SHARE * 100)}% of your habits plus ${GOAL_BLOCK_MINUTES} minutes of Dash or a workout.`,
    basis: "mixed",
    found: "In 138 randomized studies, checking progress helped people reach their goals. Seeing a broken streak made people do less afterwards, so a miss is left blank and one miss doesn't end a run.",
    limits: `Nobody has tested the ${Math.round(GREEN_SHARE * 100)}% line or the ${GOAL_BLOCK_MINUTES} minutes. Both are defaults.`,
    sources: [S.harkin, S.streaks, S.reserves],
  },
  {
    id: "your-patterns",
    area: "Habits",
    rule: `Call a pattern in your days an early guess until each side has ${SURE_GROUP_DAYS} days and a clear gap.`,
    basis: "yours",
    found: "These compare your own ratings. With only a few days on each side, a gap is often luck.",
    limits: "Even a clear pattern shows two things go together, not that one causes the other.",
    sources: [],
  },
  // ── Money ────────────────────────────────────────────────────────────────
  {
    id: "emergency-fund",
    area: "Money",
    rule: `One month of must-pay costs first, then ${EMERGENCY_MONTHS} months.`,
    basis: "mixed",
    found: "In a survey of 12,400 Vanguard investors, having $2,000 set aside went with 21% higher financial well-being, and 3 to 6 months of costs with about 13% more, after allowing for income.",
    limits: `A survey can't show cause, and Vanguard sells savings products. ${EMERGENCY_MONTHS} months is the careful end of 3 to 6.`,
    sources: [S.vanguard],
  },
  {
    id: "money-order",
    area: "Money",
    rule: `Match first, then debt above ${HIGH_INTEREST_BPS / 100}%, then safety, then tax breaks.`,
    basis: "thumb",
    found: `This is arithmetic, not a study. An employer match adds money at once, and paying off a ${HIGH_INTEREST_BPS / 100}% debt saves ${HIGH_INTEREST_BPS / 100}% for certain, which stocks don't promise.`,
    limits: "Planners order the middle steps differently. The yearly limits were checked against tax sites, not the IRS page itself.",
    sources: [],
  },
  {
    id: "enough",
    area: "Money",
    rule: `${SPEND_MULTIPLE} times a year of spending, or about ${LONG_SPEND_MULTIPLE} times if it has to last 40 years.`,
    basis: "mixed",
    found: "Morningstar's research puts a safe first-year withdrawal near 4% for 30 years, and 3.5% for 40.",
    limits: "These are forecasts, updated every year. Being willing to spend less in bad years lowers the number you need.",
    sources: [S.morningstar],
  },
  // ── People ───────────────────────────────────────────────────────────────
  {
    id: "date-night",
    area: "People",
    rule: `Plan a date every ${DATE_CHORE_CADENCE_DAYS / 7} weeks.`,
    basis: "mixed",
    found: "In a US survey, about 84% of couples with regular dates said they were very happy together, against about 70% of the rest.",
    limits: "Happy couples may simply go out more.",
    sources: [S.dates],
  },
  {
    id: "keep-in-touch",
    area: "People",
    rule: "Nudge you when it's been longer than usual with someone.",
    basis: "mixed",
    found: "In 13 experiments with 5,900 people, a short message was welcomed more than the sender expected, most of all when it came as a surprise.",
    limits: "How long is too long comes from your own rhythm with each person.",
    sources: [S.reachingOut],
  },
  {
    id: "circle",
    area: "People",
    rule: `An inner circle of about ${CIRCLE_TARGET}.`,
    basis: "thumb",
    found: "The famous limits on how many friends people can keep don't hold up: a re-analysis got answers anywhere from 2 to 520.",
    limits: "Pick whoever matters. The number only keeps the list readable.",
    sources: [S.dunbar],
  },
  // ── Projects ─────────────────────────────────────────────────────────────
  {
    id: "step-time",
    area: "Projects",
    rule: "Give a project's next step a set time.",
    basis: "strong",
    found: "Across 642 tests, deciding in advance when and where you'll act helped people follow through.",
    limits: `It works best for things you already want to do. The ${STEP_MINUTES}-minute slot is a rule of thumb, so stretch it if the step needs more.`,
    sources: [S.sheeran],
  },
  {
    id: "one-project",
    area: "Projects",
    rule: "Today asks about one project at a time.",
    basis: "mixed",
    found: "Planning when and how worked well for one goal. Planning several at once mostly stopped helping, because people saw how hard it would be to fit them all.",
    limits: "The study was about everyday goals over a few days, not long projects.",
    sources: [S.dalton],
  },
  {
    id: "small-step",
    area: "Projects",
    rule: "Ask for the next small step, not the whole project.",
    basis: "mixed",
    found: "Children learning maths with a small goal for each session learned more, and grew more confident, than those given one far-off goal.",
    limits: "That was a small study of children, and later studies of near goals disagree.",
    sources: [S.bandura],
  },
  {
    id: "project-order",
    area: "Projects",
    rule: `Lead with a project due within ${STEP_DEADLINE_DAYS} days, then the one left longest.`,
    basis: "thumb",
    found: `We have no study behind this order or the ${STEP_DEADLINE_DAYS} days. It keeps a close date from being missed and a quiet project from being forgotten.`,
    limits: null,
    sources: [],
  },
  {
    id: "active-projects",
    area: "Projects",
    rule: `At most ${NOW_LIMIT} projects in Now.`,
    basis: "thumb",
    found: `We have no study that gives a best number of projects. ${NOW_LIMIT} is a default that keeps the list short enough to act on.`,
    limits: "Projects outside Now are parked, not lost.",
    sources: [],
  },
  {
    id: "outside-talks",
    area: "Projects",
    rule: "Count conversations with people outside the team.",
    basis: "mixed",
    found: "In four randomized trials with 759 firms, founders taught to test their ideas against evidence dropped weak ones sooner.",
    limits: "The trials taught a whole method, not a number of talks. The weekly number is yours.",
    sources: [S.camuffo],
  },
  {
    id: "if-then",
    area: "Planning",
    rule: "Decide ahead what you'll do when something gets in the way.",
    basis: "strong",
    found: "Across 21 studies with 15,907 people, naming the obstacle and an if-then plan for it helped people reach goals a little more often.",
    limits: "The effect is small to medium and may be smaller than published. It works best with your own obstacle and your own plan, so Aucosto only repeats what you wrote.",
    sources: [S.mcii, S.sheeran],
  },
  {
    id: "next-time",
    area: "Projects",
    rule: "Write one line on where to start next time when you stop.",
    basis: "mixed",
    found: "People interrupted mid-task who took a minute to note where they were and what came next paid better attention to what they did afterwards.",
    limits: "The studies looked at the next task the same day, not at picking a project up days later.",
    sources: [S.leroy],
  },
  {
    id: "comeback",
    area: "Habits",
    rule: `The first clean block after ${COMEBACK_AFTER_DAYS} or more days off earns ${PARTS.comeback} extra parts.`,
    basis: "mixed",
    found: "In a trial of 54 programs with 61,293 gym members, a small bonus for coming back after a missed workout was the best performer: about 27% more weekly visits.",
    limits: "It was tested on gym visits for four weeks, with a few cents of reward. The number of days and parts here are defaults.",
    sources: [S.megastudy],
  },
  {
    id: "trial",
    area: "Habits",
    rule: `Try one idea for ${TRIAL_DAYS} days and compare it with your own ${TRIAL_DAYS} days before.`,
    basis: "mixed",
    found: "Advice that works on average can do nothing for one person. In a trial of 447 people, ordinary people could run small tests on themselves and act on the answer.",
    limits: `Before and after isn't a fair coin toss: a busy week or the weather can move the number too. ${TRIAL_DAYS} days is a default, and with fewer than ${SURE_GROUP_DAYS} on a side Aucosto won't say.`,
    sources: [S.selfTrials],
  },
  {
    id: "decide-by",
    area: "Projects",
    rule: "Write down, while calm, what should have happened by a date for you to go on.",
    basis: "thumb",
    found: "The idea is that time already spent makes stopping harder, so the test is easier to set before you need it.",
    limits: "No trial was found that tested decide-by dates. You choose the sign and the day; Aucosto only asks.",
    sources: [],
  },
  {
    id: "someone-expecting",
    area: "Projects",
    rule: "Tell one person what you'll show them this week.",
    basis: "mixed",
    found: "In a study of 1,629 people, promising with nothing at stake raised follow-through by about 8%, and with something at stake by about 21%.",
    limits: "It wasn't about sharing work. A friend expecting something sits somewhere between the two, and that gap is a guess.",
    sources: [S.commitment],
  },
  {
    id: "take-off",
    area: "Planning",
    rule: "Take one thing off before adding three.",
    basis: "mixed",
    found: "Across eight experiments, people asked to improve something mostly added to it and missed the better answer of taking something away. A reminder that removing was allowed helped.",
    limits: "The tests were puzzles, essays and trips, not weekly plans. That one is the right number is a default.",
    sources: [S.subtraction],
  },
  {
    id: "something-new",
    area: "People",
    rule: "Do something new together, not only something nice.",
    basis: "mixed",
    found: "Among 101 couples, those who did exciting things together for 90 minutes a week over four weeks were happier with the relationship than those who didn't.",
    limits: "One small study, by their own ratings. Every two weeks is a default.",
    sources: [S.coulter],
  },
  {
    id: "own-lines",
    area: "Phone and focus",
    rule: "Your own lines come back on the pause screen, days apart.",
    basis: "mixed",
    found: "Meeting the same thing again with time in between helps people remember it: a review of 29 studies found a clear gain over cramming.",
    limits: "Those studies were about recalling facts from memory. Rereading a line is weaker, and nobody has shown it changes what you do.",
    sources: [S.retrieval],
  },
  {
    id: "decision-log",
    area: "Planning",
    rule: "Write down what you expect and how sure you are, then check.",
    basis: "mixed",
    found: "In forecasting contests, people given an hour of training in thinking with odds were 6 to 11% more accurate over the following year.",
    limits: `The questions were about world events, not life choices, and scores need many answers. Aucosto says nothing before ${DECISION_SCORE_FROM}.`,
    sources: [S.forecasting],
  },
  {
    id: "goal-hours",
    area: "Projects",
    rule: "Compare the hours you gave a goal with the hours you planned.",
    basis: "strong",
    found: "In 138 randomized studies, checking progress helped people reach their goals.",
    limits: "The hours are the ones you chose. No study says how many a goal needs.",
    sources: [S.harkin],
  },
  {
    id: "blocks-a-day",
    area: "Phone and focus",
    rule: `Mini Josh counts at most ${MAX_BLOCKS_A_DAY} clean blocks a day.`,
    basis: "thumb",
    found: `We have no study behind ${MAX_BLOCKS_A_DAY}. The cap is there so a long day never beats a good night's sleep.`,
    limits: "It only limits what he earns, not what you do.",
    sources: [],
  },
  {
    id: "good-week",
    area: "Phone and focus",
    rule: `A clean block on ${GOOD_WEEK_DAYS} days makes a good week for Mini Josh.`,
    basis: "thumb",
    found: `We have no study behind ${GOOD_WEEK_DAYS}. It leaves two days off in every week.`,
    limits: "Rest days lower the number.",
    sources: [],
  },
  {
    id: "room-days",
    area: "Habits",
    rule: `Mini Josh's rooms open something after ${ROOM_LADDERS[0]!.items.map((item) => item.days).join(", ").replace(/, (\d+)$/, " and $1")} good days.`,
    basis: "thumb",
    found: "We have no study behind these steps. They start close together so the first one comes within a week.",
    limits: "The days add up. They don't have to be in a row.",
    sources: [],
  },
] as const satisfies readonly Advice[];

export type AdviceId = (typeof LIST)[number]["id"];

export const ADVICE: readonly Advice[] = LIST;

export function adviceFor(id: AdviceId): Advice {
  return ADVICE.find((entry) => entry.id === id)!;
}

/** The list grouped by area, in the order above. */
export function adviceByArea(): Array<{ area: AdviceArea; entries: Advice[] }> {
  const areas = [...new Set(ADVICE.map((entry) => entry.area))];
  return areas.map((area) => ({ area, entries: ADVICE.filter((entry) => entry.area === area) }));
}
