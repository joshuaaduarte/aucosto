// Assistant action executor — Dispatch tables + public API (previewAction / executeAction).
// (Split out of the former single-file assistant-action-executor.ts.)

import "server-only";
import { executeCreateCalendarBlock, executeDeleteCalendarEvent, executeDraftDayFromTemplate, executeFitTasksIntoDay, previewFitTasksIntoDay, executePlanDays, previewPlanDays,
  previewShiftRestOfDay,
  previewJoinActivityNames,
  executeShiftRestOfDay,
  executeJoinActivityNames, executeLockDayPlan, executeUpdateCalendarEvent, previewCreateCalendarBlock, previewDeleteCalendarEvent, previewDraftDayFromTemplate, previewLockDayPlan, previewUpdateCalendarEvent } from "./calendar";
import {
  executeArchiveHabit,
  executeCreateHabit,
  executeLogHabit,
  executeMergeHabits,
  executeStartChallenge,
  previewStartChallenge,
  executeSetLowDay,
  previewSetLowDay,
  previewArchiveHabit,
  previewCreateHabit,
  previewLogHabit,
  previewMergeHabits,
  previewUpdateHabit,
  executeUpdateHabit,
} from "./habits";
import {
  executeSuggestPurchase,
  executeSuggestPurchases,
  previewSuggestPurchase,
  previewSuggestPurchases,
} from "./finance";
import { executeAddHomeListItems, previewAddHomeListItems } from "./home";
import { executeLogDrink, executeLogMeal, executeLogWeight, previewLogDrink, previewLogMeal, previewLogWeight } from "./health";
import { executeSetGoals, previewSetGoals } from "./goals";
import { executeSavePlace, previewSavePlace } from "./places";
import { executeAddPick, previewAddPick } from "./picks";
import { executeSaveTrip, previewSaveTrip } from "./trips";
import { executeAnswerStop, previewAnswerStop } from "./stops";
import { executeLogSleep, executeLogWakeTime, previewLogSleep, previewLogWakeTime } from "./rhythms";
import { executeSetJobSwitch, previewSetJobSwitch } from "./work";
import { executeAddProjectBlocker, executeAddProjectMilestone, executeAddProjectQuestion, executeCreateProject, executeDeleteProject, executeLinkTimeToProject, executeSetSeason, executeSetProjectLinks, executeLogProjectTalk, executeSetProjectTimeline, executeSetProjectWork, executeSetProjectNextAction, executeUpdateProject, executeUpdateProjectPlan, previewAddProjectBlocker, previewAddProjectMilestone, previewAddProjectQuestion, previewCreateProject, previewDeleteProject, previewLinkTimeToProject, previewSetSeason, previewSetProjectLinks, previewLogProjectTalk, previewSetProjectTimeline, previewSetProjectWork, previewSetProjectNextAction, previewUpdateProject, previewUpdateProjectPlan } from "./projects";
import { executeAddReflection, previewAddReflection } from "./reflect";
import { executeAddGiftIdea, executeAddPersonFollowup, executeAddRolodexInteraction, executeCreateRolodexPerson, executeUpdateRolodexPerson, previewAddGiftIdea, previewAddPersonFollowup, previewAddRolodexInteraction, previewCreateRolodexPerson, previewUpdateRolodexPerson } from "./rolodex";
import {
  executeAddGiftToList,
  executeRelinkPeople,
  executeSetKeepInTouch,
  executeUpdateGift,
  previewAddGiftToList,
  previewRelinkPeople,
  previewSetKeepInTouch,
  previewUpdateGift,
} from "./people";
import { err, err2 } from "./shared";
import { executeCompleteTask, executeCreateTask, executeTidyTasks, executeUpdateTask, previewCompleteTask, previewCreateTask, previewTidyTasks, previewUpdateTask } from "./tasks";
import { executeDeleteTimeEntry, executeEditTimeEntry, executeLogTimeEntries, executeLogTimeEntry, previewDeleteTimeEntry, previewEditTimeEntry, previewLogTimeEntries, previewLogTimeEntry } from "./time-entries";
import { executeStartTimer, executeStopTimer, executeSwapTimer, previewStartTimer, previewStopTimer, previewSwapTimer } from "./time-timers";
import { ExecuteResult, PreviewResult } from "./types";

// Public surface (unchanged from the single-file module).
export type { AmbiguityCandidate, PreviewResult, ExecuteResult, LogTimeEntryBatchResult } from "./types";
export { ACTION_INPUT_SCHEMAS } from "./schemas";
export { classifyNameMatch, type NameMatchKind, type NameMatch, type ResolvedNames } from "./shared";

const PREVIEWS: Record<
  string,
  (userId: string, raw: unknown) => Promise<PreviewResult>
> = {
  create_task: previewCreateTask,
  complete_task: previewCompleteTask,
  update_task: previewUpdateTask,
  tidy_tasks: previewTidyTasks,
  create_calendar_block: previewCreateCalendarBlock,
  update_calendar_event: previewUpdateCalendarEvent,
  delete_calendar_event: previewDeleteCalendarEvent,
  lock_day_plan: previewLockDayPlan,
  draft_day_from_template: previewDraftDayFromTemplate,
  plan_days: previewPlanDays,
  fit_tasks_into_day: previewFitTasksIntoDay,
  shift_rest_of_day: previewShiftRestOfDay,
  join_activity_names: previewJoinActivityNames,
  start_timer: previewStartTimer,
  stop_timer: previewStopTimer,
  swap_timer: previewSwapTimer,
  edit_time_entry: previewEditTimeEntry,
  log_time_entry: previewLogTimeEntry,
  log_time_entries: previewLogTimeEntries,
  delete_time_entry: previewDeleteTimeEntry,
  log_habit: previewLogHabit,
  start_challenge: previewStartChallenge,
  set_goals: previewSetGoals,
  set_low_day: previewSetLowDay,
  create_habit: previewCreateHabit,
  archive_habit: previewArchiveHabit,
  update_habit: previewUpdateHabit,
  merge_habits: previewMergeHabits,
  add_reflection: previewAddReflection,
  update_project: previewUpdateProject,
  create_project: previewCreateProject,
  delete_project: previewDeleteProject,
  // project planning
  update_project_plan: previewUpdateProjectPlan,
  add_project_milestone: previewAddProjectMilestone,
  add_project_question: previewAddProjectQuestion,
  add_project_blocker: previewAddProjectBlocker,
  set_project_next_action: previewSetProjectNextAction,
  link_time_to_project: previewLinkTimeToProject,
  set_season: previewSetSeason,
  set_project_links: previewSetProjectLinks,
  log_project_talk: previewLogProjectTalk,
  set_project_timeline: previewSetProjectTimeline,
  set_project_work: previewSetProjectWork,
  set_job_switch: previewSetJobSwitch,
  save_trip: previewSaveTrip,
  add_pick: previewAddPick,
  save_place: previewSavePlace,
  answer_stop: previewAnswerStop,
  // rolodex
  create_rolodex_person: previewCreateRolodexPerson,
  update_rolodex_person: previewUpdateRolodexPerson,
  add_rolodex_interaction: previewAddRolodexInteraction,
  add_person_followup: previewAddPersonFollowup,
  add_gift_idea: previewAddGiftIdea,
  set_keep_in_touch: previewSetKeepInTouch,
  relink_people: previewRelinkPeople,
  add_gift_to_list: previewAddGiftToList,
  update_gift: previewUpdateGift,
  // home + rhythms
  add_home_list_items: previewAddHomeListItems,
  log_wake_time: previewLogWakeTime,
  log_sleep: previewLogSleep,
  log_meal: previewLogMeal,
  log_drink: previewLogDrink,
  log_weight: previewLogWeight,
  suggest_purchase: previewSuggestPurchase,
  suggest_purchases: previewSuggestPurchases,
};

const EXECUTES: Record<
  string,
  (userId: string, n: Record<string, unknown>) => Promise<ExecuteResult>
> = {
  create_task: executeCreateTask,
  complete_task: executeCompleteTask,
  update_task: executeUpdateTask,
  tidy_tasks: executeTidyTasks,
  create_calendar_block: executeCreateCalendarBlock,
  update_calendar_event: executeUpdateCalendarEvent,
  delete_calendar_event: executeDeleteCalendarEvent,
  lock_day_plan: executeLockDayPlan,
  draft_day_from_template: executeDraftDayFromTemplate,
  plan_days: executePlanDays,
  fit_tasks_into_day: executeFitTasksIntoDay,
  shift_rest_of_day: executeShiftRestOfDay,
  join_activity_names: executeJoinActivityNames,
  start_timer: executeStartTimer,
  stop_timer: executeStopTimer,
  swap_timer: executeSwapTimer,
  edit_time_entry: executeEditTimeEntry,
  log_time_entry: executeLogTimeEntry,
  log_time_entries: executeLogTimeEntries,
  delete_time_entry: executeDeleteTimeEntry,
  log_habit: executeLogHabit,
  start_challenge: executeStartChallenge,
  set_goals: executeSetGoals,
  set_low_day: executeSetLowDay,
  create_habit: executeCreateHabit,
  archive_habit: executeArchiveHabit,
  update_habit: executeUpdateHabit,
  merge_habits: executeMergeHabits,
  add_reflection: executeAddReflection,
  update_project: executeUpdateProject,
  create_project: executeCreateProject,
  delete_project: executeDeleteProject,
  // project planning
  update_project_plan: executeUpdateProjectPlan,
  add_project_milestone: executeAddProjectMilestone,
  add_project_question: executeAddProjectQuestion,
  add_project_blocker: executeAddProjectBlocker,
  set_project_next_action: executeSetProjectNextAction,
  link_time_to_project: executeLinkTimeToProject,
  set_season: executeSetSeason,
  set_project_links: executeSetProjectLinks,
  log_project_talk: executeLogProjectTalk,
  set_project_timeline: executeSetProjectTimeline,
  set_project_work: executeSetProjectWork,
  set_job_switch: executeSetJobSwitch,
  save_trip: executeSaveTrip,
  add_pick: executeAddPick,
  save_place: executeSavePlace,
  answer_stop: executeAnswerStop,
  // rolodex
  create_rolodex_person: executeCreateRolodexPerson,
  update_rolodex_person: executeUpdateRolodexPerson,
  add_rolodex_interaction: executeAddRolodexInteraction,
  add_person_followup: executeAddPersonFollowup,
  add_gift_idea: executeAddGiftIdea,
  set_keep_in_touch: executeSetKeepInTouch,
  relink_people: executeRelinkPeople,
  add_gift_to_list: executeAddGiftToList,
  update_gift: executeUpdateGift,
  // home + rhythms
  add_home_list_items: executeAddHomeListItems,
  log_wake_time: executeLogWakeTime,
  log_sleep: executeLogSleep,
  log_meal: executeLogMeal,
  log_drink: executeLogDrink,
  log_weight: executeLogWeight,
  suggest_purchase: executeSuggestPurchase,
  suggest_purchases: executeSuggestPurchases,
};

// ── Public API ────────────────────────────────────────────────────────────

export async function previewAction(
  userId: string,
  action: string,
  rawInput: Record<string, unknown>,
): Promise<PreviewResult> {
  const handler = PREVIEWS[action];
  if (!handler) {
    return err(`Unknown action: ${action}`);
  }
  try {
    return await handler(userId, rawInput);
  } catch (error) {
    return err(error instanceof Error ? error.message : String(error));
  }
}

export async function executeAction(
  userId: string,
  action: string,
  rawInput: Record<string, unknown>,
): Promise<ExecuteResult> {
  // Always re-validate and re-normalize input before executing.
  const preview = await previewAction(userId, action, rawInput);
  if (!preview.ok) {
    return { ok: false, error: preview.error, recordId: null, recordType: null, summary: "" };
  }

  const handler = EXECUTES[action];
  if (!handler) {
    return err2(`Unknown action: ${action}`);
  }
  try {
    return await handler(userId, preview.normalizedInput);
  } catch (error) {
    return err2(error instanceof Error ? error.message : String(error));
  }
}
