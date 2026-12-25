// Human-readable labels for the event log. Lives outside server-only so the
// activity widget and any future read-only consumer can import it without
// pulling in Prisma. Keep this in sync with the type strings used by the
// services that call recordEvent(); the rule of thumb: if you write a new
// "<tool>.<verb>" event type, add the label here too.

const EVENT_LABELS: Record<string, string> = {
  // time
  "time.started": "started a timer",
  "time.overrun_notified": "was asked about a timer running long",
  "time.overrun_snoozed": "kept a long timer going for a bit",
  "time.auto_stopped": "stopped a timer that ran long with no answer",
  "time.stopped": "stopped a timer",
  "time.activity_alias_set": "joined two activity names",
  "time.activity_alias_declined": "kept two activity names apart",
  "time.deleted": "deleted a time entry",
  "time.restored": "brought back a deleted time entry",
  "time.logged": "backfilled a time entry",
  "time.updated": "edited a time entry",
  "time.resumed": "set a stopped timer running again",
  "time.category_created": "added a time category",
  "time.category_updated": "updated a time category",
  "time.mac_rule_set": "set Mac time to log itself",
  "time.mac_rule_stopped": "stopped Mac time logging itself",
  "time.mac_auto_day": "checked a day's Mac time against your answers",
  "time.mac_auto_logged": "logged Mac time from your answer",
  "time.mac_auto_undone": "took back Mac time that logged itself",
  "time.quiet_day_filled": "filled in a quiet day from the usual day",
  "time.quiet_day_undone": "took back a filled-in quiet day",
  "time.quiet_day_dismissed": "skipped filling in a quiet day",

  // reflect
  "reflect.saved": "saved a daily reflection",

  // day plan
  "plan.saved": "planned the day",
  "plan.confirmed": "confirmed the day's plan",

  // finance — manual edits
  "finance.purchase_suggested": "suggested a purchase",
  "finance.purchase_suggestion_approved": "approved a suggested purchase",
  "finance.purchase_suggestion_dismissed": "dismissed a suggested purchase",
  "finance.account_created": "added a finance account",
  "finance.account_updated": "updated a finance account",
  "finance.goal_created": "added a goal bucket",
  "finance.goal_updated": "updated a goal bucket",
  "finance.category_updated": "recategorized a transaction",
  "finance.rule_saved": "remembered a shop",
  "finance.rule_removed": "forgot a shop rule",
  "finance.category_bulk_updated": "recategorized matching transactions",

  // finance — imports and clears
  "finance.imported": "imported transactions",
  "finance.import_undone": "undid an import",
  "finance.cleared": "cleared finance data",

  // finance — linked banks
  "finance.connection_linked": "linked a bank",
  "finance.connection_synced": "synced linked accounts",
  "finance.connection_disconnected": "disconnected a linked bank",
  "finance.webhook_transactions_processed": "new linked transactions",

  // finance — household sharing + planning
  "finance.moved_in": "moved accounts into this space",
  "finance.moved_out": "moved accounts out of this space",
  "finance.budget_saved": "set a monthly budget",
  "finance.budget_deleted": "removed a budget",
  "finance.bill_created": "added a bill",
  "finance.bill_updated": "updated a bill",
  "finance.bill_paid": "marked a bill paid",
  "finance.bill_archived": "removed a bill",
  "finance.money_date_done": "finished the weekly money date",
  "finance.enough_set": "set the enough number",
  "finance.ladder_set": "updated the money ladder",

  // finance — day-to-day tracking
  "finance.entry_added": "logged spending",
  "finance.entry_updated": "edited an entry",
  "finance.entry_deleted": "removed an entry",
  "finance.balance_updated": "updated an account balance",
  "finance.statement_checked": "checked a statement",
  "finance.plan_saved": "updated projection settings",
  "finance.shortcut_key_created": "made a new iPhone Shortcut key",
  "finance.money_moved": "moved money between accounts",
  "finance.paychecks_saved": "set up paychecks",
  "finance.set_aside": "set money aside",
  "finance.entry_pot_set": "paid a purchase from a set-aside",
  "finance.card_statement_set": "entered a card statement",
  "finance.card_paid": "marked a card bill paid",
  "finance.caught_up": "caught up account balances",

  // account
  "user.password_changed": "changed their password",

  // household
  "household.created": "set up the household",
  "household.invited": "invited someone to the household",
  "household.joined": "joined the household",
  "household.member_removed": "removed someone from the household",

  // home
  "home.list_created": "made a list",
  "home.list_deleted": "deleted a list",
  "home.items_added": "added to a list",
  "home.task_created": "added a home task",
  "home.task_updated": "edited a home task",
  "home.task_done": "finished a home task",
  "home.task_archived": "removed a home task",
  "home.apartment_saved": "updated an apartment",
  "home.apartment_rated": "rated an apartment",
  "home.move_set": "changed the move plan",

  // calendar
  "calendar.created": "added a calendar block",
  "calendar.updated": "updated a calendar block",
  "calendar.deleted": "deleted a calendar block",
  "calendar.restored": "brought back a deleted calendar block",
  "calendar.plan_baseline": "kept the original plan for a moved block",
  "calendar.day_locked": "locked the day's plan",
  "calendar.day_drafted": "drafted a day from days you planned",
  "calendar.day_draft_undone": "took back a drafted day",
  "calendar.tasks_fitted": "fit Today tasks into open time",
  "calendar.tasks_fit_undone": "took back fitted task blocks",
  "calendar.day_shifted": "shifted the rest of the day",
  "calendar.day_shift_undone": "took back a shift of the day",
  "calendar.day_shift_dismissed": "kept the day's times as planned",
  "calendar.block_fixed_set": "set a block as fixed or flexible",
  "calendar.completed": "completed a calendar block",
  "calendar.feed_added": "linked a calendar feed",
  "calendar.feed_removed": "removed a calendar feed",
  "calendar.phone_synced": "synced the iPhone's calendars",
  "calendar.confirm_logged": "logged a calendar event as time",
  "calendar.confirm_skipped": "marked a calendar event as skipped",

  // do
  "do.created": "added a do item",
  "do.updated": "updated a do item",
  "do.completed": "completed a do item",
  "do.deleted": "deleted a do item",
  "do.restored": "brought back a deleted do item",
  "do.bulk_deleted": "deleted a project's linked tasks",
  "do.timer_started": "started a timer from a do item",
  "do.reminder_copied": "added a task from iPhone Reminders",
  "do.dates_set": "set a task's date",
  "do.repeat_spawned": "filed the next copy of a repeating task",
  "do.repeat_withdrawn": "took back a repeating task's next copy",
  "do.tidied": "moved old tasks down a lane",
  "do.tidy_undone": "moved old tasks back",
  "do.later_cap_snoozed": "kept the Later list as it is",
  "do.tidy_dismissed": "dismissed the old-tasks note",
  "do.closeout_dismissed": "kept a task open after tracked work",

  // habits
  "habit.created": "added a habit",
  "habit.updated": "updated a habit",
  "habit.logged": "logged habit progress",
  "habit.time_matched": "ticked a habit from tracked time",
  "habit.health_synced": "synced habits from Apple Health",
  "habit.unlogged": "undid today's habit log",
  "habit.archived": "archived a habit",
  "habit.reopened": "reopened a habit",
  "habit.trimmed": "trimmed the habit list",
  "habit.trim_undone": "brought trimmed habits back",
  "habit.trim_snoozed": "kept the habit list as it is",
  "habit.merged": "merged two habits",
  "habit.unmerged": "undid a habit merge",
  "habit.timer_started": "started a timer from a habit",

  // projects
  "project.created": "added a project",
  "project.updated": "updated a project",
  "project.deleted": "deleted a project",
  "project.area_created": "added a project area",
  "project.task_created": "added a project task",
  "project.task_completed": "completed a project task",
  "project.entry_tagged": "tagged a time entry to a project",
  "project.time_linked": "counted past time toward a project",
  "project.season_set": "set the project season",
  "project.links_set": "linked a project's tools",
  "project.work_set": "marked a project as work or not",
  "project.talk_goal_set": "set how many outside conversations a project wants",
  "project.talk_logged": "logged an outside conversation",
  "project.talk_removed": "took back a logged conversation",
  "project.timer_started": "started a timer for a project",

  // rhythms
  "rhythm.started": "started a rhythm",
  "rhythm.ended": "completed a rhythm",
  "rhythm.updated": "corrected a wake time",

  // rolodex
  "rolodex.person_created": "Created contact",
  "rolodex.contacts_imported": "Imported iPhone contacts",
  "rolodex.person_updated": "Updated contact",
  "rolodex.interaction_added": "Logged interaction",
  "rolodex.mention_resolved": "Resolved @mention",
  "rolodex.followup_added": "Added follow-up",
  "rolodex.gift_idea_added": "Added gift idea",
  "rolodex.keep_in_touch_set": "Set how often to keep in touch",
  "rolodex.circle_set": "Changed your inner circle",
  "rolodex.hidden_set": "Hid or showed a contact",
  "rolodex.people_merged": "Merged two contacts",
  "rolodex.merge_undone": "Undid a merge",
  "rolodex.cleanup_skipped": "Reviewed contact clean-up",
  "rolodex.gift_saved": "Updated a gift list",
  "rolodex.gift_budget_set": "Set a gift budget",
  "rolodex.auto_linked": "Logged contact from your day",
  "rolodex.auto_link_removed": "Removed an automatic contact",
  "rolodex.learned_nudge_snoozed": "Snoozed a keep-in-touch nudge",
  "rolodex.mention_name_dismissed": "Marked a name as not a person",

  // insights
  "insight.captured": "captured an insight",

  // weekly review
  "goals.set": "set the weekly hours for goals",
  "goals.counted_as": "said which goal an activity counts toward",
  "review.saved": "did the weekly review",
  "review.shipped": "shared the week's one thing",

  // streaks
  "streak.rest_days_set": "changed rest days",
  "streak.challenge_started": "started a 7-day challenge",
  "streak.challenge_stopped": "stopped a 7-day challenge",
  "streak.low_day_set": "switched to a low day or back",
  "streak.low_day_step": "ticked a low-day step",
  "streak.rest_menu_set": "changed the rest menu",

  // push notifications
  "push.subscribed": "enabled notifications on a device",
  "push.device_linked": "linked the iPhone app",
  "push.device_unlinked": "signed out the iPhone app",
  "push.unsubscribed": "disabled notifications on a device",

  // whoop
  "whoop.connected": "connected Whoop",
  "whoop.disconnected": "disconnected Whoop",

  // location signals
  "trip.saved": "saved a trip",
  "trip.removed": "removed a trip",
  "user.zone_changed": "changed time zone",
  "location.arrived": "arrived at a place",
  "location.left": "left a place",
  "location.place_saved": "saved a place",
  "location.place_removed": "removed a place",
  "location.stop_seen": "noticed a stop from the phone",
  "location.stop_confirmed": "confirmed where a stop was",
  "location.stop_skipped": "skipped a stop",
  "location.stop_undone": "undid an answer about a stop",
  "location.stop_save_declined": "passed on saving a place",
  "location.stops_erased": "erased the stops from the phone",
  "location.stops_auto_logged": "logged the stops nobody answered",
  "location.visit_logged": "logged time at a place",
  "location.visit_skipped": "skipped a place visit",
  "location.motion_synced": "synced drives and walks from the phone",
  "location.motion_checked": "checked the phone for drives and walks",
  "location.trip_logged": "logged a drive or walk",
  "location.trip_skipped": "skipped a drive or walk",
  "location.auto_stopped": "stopped a forgotten timer from the phone",
  "location.auto_logged": "logged a drive from the phone",
  "location.auto_undone": "undid a change from the phone",
  "location.auto_started": "started a timer on arriving at a place",
  "location.auto_resumed": "picked a timer back up after a walk",

  // Apple Health (iPhone app)
  "health.synced": "synced Apple Health",
  "health.totals_synced": "sent steps and sleep from Apple Health",
  "health.block_logged": "logged a workout from Apple Health",
  "health.block_skipped": "skipped an Apple Health session",
  "health.weight_logged": "logged weight",
  "health.meal_logged": "logged a meal",
  "health.drink_logged": "logged a drink",
  "health.log_removed": "removed a meal or drink",
  "mini.item_bought": "bought something for Mini Josh with parts",
  "mini.reward_opened": "opened something Mini Josh earned",
  "mini.build_set": "picked what Mini Josh builds",
  "mini.start_set": "changed where Mini Josh's room starts from",
  "mini.week_banked": "added up Mini Josh's week",
  "mini.fit_worn": "picked what Mini Josh wears",
  "mini.layout_set": "rearranged Mini Josh's room",

  // work
  "work.job_switch_set": "set the date for a new job",
  "work.job_switch_cleared": "called off a job switch",
  "work.job_leftovers_snoozed": "put off tidying an old job's tasks",
  "work.area_created": "added a work area",
  "work.area_updated": "updated a work area",
  "work.project_created": "added a work project",
  "work.project_updated": "updated a work project",
  "work.person_created": "added a work contact",
  "work.person_updated": "updated a work contact",
  "work.person_linked": "connected a Rolodex contact to work",
  "work.person_removed": "removed a contact from a work workspace",
  "work.project_linked": "linked a project to a work workspace",
  "work.project_unlinked": "unlinked a project from a work workspace",
  "work.meeting_created": "added a work meeting",
  "work.meeting_updated": "updated a work meeting",
  "work.task_created": "added a work task",
  "work.task_updated": "updated a work task",
  "work.task_completed": "completed a work task",
  "work.task_reopened": "reopened a work task",
  "work.task_deleted": "deleted a work task",
  "work.note_created": "logged a work note",
  "work.note_deleted": "deleted a work note",
  "work.decision_logged": "logged a work decision",
  "work.decision_resolved": "resolved a work decision",
  "work.review_saved": "saved a work review",

  // phone app use (iOS Shortcuts App automations)
  "phone.app_opened": "opened an app on the phone",
  "phone.app_closed": "closed an app on the phone",
  "phone.screen_time_synced": "synced phone Screen Time from the Mac",
  "phone.device_activity_synced": "synced device activity from the Mac",
  "phone.watch_set": "changed which phone apps get interrupted",
  "phone.pause_shown": "was paused before opening an app",
  "phone.pause_answered": "answered the pause before an app",
  "phone.lock_tasks_set": "picked the tasks that unlock an app",
  "phone.lock_tasks_auto": "used the top of Today for the app lock",
  "phone.lock_emergency": "used an emergency unlock",

  // user
  "user.privacy_updated": "updated privacy settings",
  "user.login_failed": "had a failed sign-in attempt",
};

export function describeEventType(type: string): string {
  return EVENT_LABELS[type] ?? type;
}
