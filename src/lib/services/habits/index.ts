// Public surface for the habits service. Callers should keep importing from
// `@/lib/services/habits` — the split into sibling files is an internal
// reorganization. Internal helpers (shared.ts, plus the non-re-exported parts
// of derive.ts) are deliberately not re-exported.

export { listHabitDays, listHabitEntriesBetween, listHabits, listHabitTaskItems, listSuggestedHabits } from "./reads";
export {
  archiveHabit,
  createHabit,
  deleteHabit,
  logHabitProgress,
  markHabitDoneFromTimer,
  mergeHabits,
  removeHabitEntryAt,
  removeLatestHabitEntryCreatedBetween,
  removeTodayHabitEntries,
  startTimerForHabit,
  unmergeHabit,
  updateHabit,
  type HabitMergeMoved,
  type SaveHabitInput,
} from "./mutations";
export type { HabitSummary, HabitTaskSummary } from "./derive";
export {
  applyHealthDay,
  habitPreferencesReady,
  listHabitPreferences,
  setHabitPreference,
  HabitPreferencesUnavailableError,
  type HabitFocus,
} from "./preferences";
