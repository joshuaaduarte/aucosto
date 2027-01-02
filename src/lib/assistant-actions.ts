import "server-only";

export type RiskLevel = "low" | "medium" | "high";

export interface ActionDef {
  action: string;
  risk: RiskLevel;
  confirmationRequired: boolean;
  supported: boolean;
  description: string;
}

export const ACTION_REGISTRY: Record<string, ActionDef> = {
  create_task: {
    action: "create_task",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Create a new task/do item. Optional startOn / dueOn (YYYY-MM-DD local day) and repeat (\"every week\", \"every 3 days\", \"every saturday\")",
  },
  complete_task: {
    action: "complete_task",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Mark an existing task as done",
  },
  update_task: {
    action: "update_task",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Update task title, lane, area (work / home / dash / personal; null = worked out by rules), project, or dates (startOn / dueOn as YYYY-MM-DD, repeat like \"every week\"; null clears)",
  },
  tidy_tasks: {
    action: "tidy_tasks",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Run the daily stale-task sink now: ready tasks untouched 30+ days move Next → Later, 90+ days Later → Someday (skips dated, repeating, habit and Now-project tasks). preview: true only lists them. Undo is on the hub.",
  },
  create_calendar_block: {
    action: "create_calendar_block",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Add a planned calendar block",
  },
  update_calendar_event: {
    action: "update_calendar_event",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Update a calendar event's title, time, or notes",
  },
  delete_calendar_event: {
    action: "delete_calendar_event",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Delete a calendar event",
  },
  start_timer: {
    action: "start_timer",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Start a new time entry. Supports categoryName, habitName, personNames (Rolodex people to link), and calendarEventId / calendarTitle (link a planned calendar block).",
  },
  stop_timer: {
    action: "stop_timer",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Stop the currently running timer",
  },
  swap_timer: {
    action: "swap_timer",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Stop the running timer and start a new one in one step. Optional note is saved on the stopped entry; supports categoryName, habitName, and personNames (linked to the new timer).",
  },
  edit_time_entry: {
    action: "edit_time_entry",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Edit a completed time entry's title, times, category, or linked people (personNames replaces the link set).",
  },
  log_time_entry: {
    action: "log_time_entry",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Log a completed time entry with explicit start and end times (backfill). Supports categoryName, personNames, and calendarEventId / calendarTitle (link a planned calendar block).",
  },
  delete_time_entry: {
    action: "delete_time_entry",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Delete one completed time entry by id. Refuses running timers (stop_timer first); removes linked people (TimeEntryPerson).",
  },
  log_time_entries: {
    action: "log_time_entries",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Log multiple completed time entries in one call — backfill a day without N round trips. 1–50 entries, all-or-nothing validation; per-entry fields are the same as log_time_entry (categoryName, notes, personNames, calendarEventId / calendarTitle).",
  },
  log_habit: {
    action: "log_habit",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Log progress or completion for a habit",
  },
  start_challenge: {
    action: "start_challenge",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Start a 7-day challenge today, only when the owner asked for one: habitName (exact habit), accountedFor: true (days with 80% of waking time accounted for on the day strip) or showUp: true (show up in the app), and target days of 7 (3-7, default 7). One runs at a time; a new one replaces the running one. stop: true ends the running challenge. Progress shows on Today and in the snapshot (facts.game)",
  },
  set_goals: {
    action: "set_goals",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Set the owner's life goals and their weekly hours, only with numbers the owner gave or agreed to. goals: [{ name, hours, words, newName }]: a name that exists is updated (left-out fields stay), a new name is added and needs hours; replace: true drops goals not in the list. words are what makes tracked time count (label, category or project name). startsWeek (YYYY-MM-DD, moved to that week's Monday; default this week) is the first week judged by these hours. 6 goals max. Read progress at GET /api/assistant/goals",
  },
  set_low_day: {
    action: "set_low_day",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Switch today to a low day (on: true) or back to a full day (on: false). A low day is a deliberately tiny day: shower, coffee, one 25-minute block, a walk, one must-do; finishing that list counts as a full day. Use it after a short night (under 6 hours) or a heavy week, when the owner agrees. Optional step + done ticks one step (shower, coffee, block, walk). State shows in facts.today.lowDay",
  },
  create_habit: {
    action: "create_habit",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Create a new habit",
  },
  archive_habit: {
    action: "archive_habit",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description:
      "Archive a habit (habitName or habitId); its history is kept and it stops showing. reopen: true brings an archived habit back. Undo from the hub",
  },
  update_habit: {
    action: "update_habit",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description:
      "Rename a habit or change how much counts as done (habitName or habitId, plus title and/or target). Its history is kept and read against the new target",
  },
  merge_habits: {
    action: "merge_habits",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description:
      "Merge a duplicate habit into the one to keep (fromHabitName/fromHabitId → intoHabitName/intoHabitId): moves its check-ins, linked tasks and timed entries, then archives it. Undo from the hub puts everything back",
  },
  add_reflection: {
    action: "add_reflection",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Add or update today's reflection note and mood. Without a mood the day stays unrated (Josh still gets his evening check-in); only pass mood when he told you how the day felt.",
  },
  update_project: {
    action: "update_project",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Update project status or notes",
  },
  create_project: {
    action: "create_project",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Create a new project",
  },
  delete_project: {
    action: "delete_project",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Delete a project and optionally its tasks (confirmation required)",
  },
  add_home_list_items: {
    action: "add_home_list_items",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Add one or more items to a shared Home list (e.g. shopping). Input: items (comma separated), listName (optional when there is one list)",
  },
  lock_day_plan: {
    action: "lock_day_plan",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Lock a day's plan (date YYYY-MM-DD, default today) — the morning \"go\". After this, moving or deleting a block that day keeps its original times for planned vs actual. Blocks also lock on their own once they start",
  },
  draft_day_from_template: {
    action: "draft_day_from_template",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description:
      "Draft a day (date YYYY-MM-DD, default tomorrow) from the usual day: blocks planned on at least 4 of the last 6 matching days (workday or weekend), at their usual time, sized by how long they really take. Adds tentative blocks; skips any already on that day. Preview shows the blocks first",
  },
  plan_days: {
    action: "plan_days",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description:
      "Plan one or more whole days by Aucosto's own rules; use this instead of working out a plan yourself and writing blocks one by one. Input: date (YYYY-MM-DD, default tomorrow), days (1-7, default 1), preview (true to only look). Per day: the blocks planned on the last same weekday, what's due, goals still short of their weekly hours, then a couple of Today tasks; max 8 blocks, around everything already there, with room for drives and wind down. Days that already have 3 or more blocks, trips and days off are left alone. Adds tentative blocks and returns each block with its reason, what did not fit and notes. Undo from the hub",
  },
  fit_tasks_into_day: {
    action: "fit_tasks_into_day",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description:
      "Give Today tasks with no time a slot in a day's open time (date YYYY-MM-DD, default today; taskIds to pick tasks instead of the Today lane; preview: true to only look). Today starts at now (rounded up to 5 min); a future day starts at its first open time after 8:00; ends 20:30. Length: the task's estimate, else its usual length, else 30 min (10–120). First fit, 5 min after anything busy, never moves existing blocks, max 6. Adds task blocks (sourceTool do) and returns the placed blocks and the tasks that did not fit. Undo from the hub",
  },
  shift_rest_of_day: {
    action: "shift_rest_of_day",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description:
      "Apply the live forecast to the rest of today (preview: true to only look; GET /api/assistant/live-day shows the same forecast). Only when tracked time says the day is behind: flexible blocks still ahead move later (never earlier), fixed blocks (linked calendars, other people, mass, dinner, bedtime, or pinned by the owner) never move; when time is short before a fixed block the least important block is shortened (to no less than a third; travel never) or moved past it, and past 21:00 it gets a copy tomorrow. Locks the day first so original times are kept for planned vs actual. Returns moved and tomorrow blocks. Undo from the hub. Never move started or past blocks by hand",
  },
  join_activity_names: {
    action: "join_activity_names",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Say two activity names are the same thing (from, into: block or entry titles), so they share one learned-durations history, past sessions included. Nothing is renamed. undo: true with from gives a name its own history back. Use the existing name when filing blocks: GET /api/assistant/durations lists names (label, aliases) and sameNameOffers",
  },
  log_wake_time: {
    action: "log_wake_time",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Log today's wake time (wakeTime HH:MM, 24-hour). Calling again corrects it",
  },
  log_sleep: {
    action: "log_sleep",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Log a finished night of sleep: bedDate + bedTime, wakeDate + wakeTime (local)",
  },
  log_meal: {
    action: "log_meal",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Log a meal the person said they ate: text (what it was, a few words), date + time (local, default now), optional meal (breakfast|lunch|dinner|snack), protein, vegOrFruit, ateOut (true/false; left out = read from the words). Never calories. id changes a meal already logged (ids in GET /api/assistant/health). An eating time entry already counts as a meal, so to add what it was pass its meal id instead of logging twice",
  },
  log_drink: {
    action: "log_drink",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Log one glass of water or one coffee the person said they had: drink (water|coffee), date + time (local, default now)",
  },
  log_weight: {
    action: "log_weight",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Log today's weight as the person gave it: pounds",
  },
  suggest_purchase: {
    action: "suggest_purchase",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Suggest a purchase (amount in dollars, description, optional category and date). Nothing is logged: it waits in Money → Needs you until the owner approves or dismisses it",
  },
  suggest_purchases: {
    action: "suggest_purchases",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Statement drop: suggest up to 60 purchases at once ({ source?, purchases: [{ amount, description, date, category? }] }). Rows already logged or already waiting are skipped. Nothing is logged until the owner approves in Money → Needs you",
  },
  finance_write: {
    action: "finance_write",
    risk: "high",
    confirmationRequired: true,
    supported: false,
    description: "Finance write operations (not yet supported)",
  },

  // Project planning actions
  update_project_plan: {
    action: "update_project_plan",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Update project planning fields (goal, next action, milestone, notes)",
  },
  add_project_milestone: {
    action: "add_project_milestone",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Set or update the project's next milestone",
  },
  add_project_question: {
    action: "add_project_question",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Add an open question to a project",
  },
  add_project_blocker: {
    action: "add_project_blocker",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Add a blocker to a project",
  },
  link_time_to_project: {
    action: "link_time_to_project",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description:
      "Count past time toward a project: links every entry under a time category (e.g. \"Dash\") with no project yet, since a date (default 90 days).",
  },
  set_season: {
    action: "set_season",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Set the projects season: the named stretch of weeks (name, start, end as YYYY-MM-DD, 16 weeks max) the three Now projects are chosen for. Replaces the current season.",
  },
  set_project_links: {
    action: "set_project_links",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Link a project to its outside tools so Aucosto shows one-tap buttons and what waits on you: github (owner/repo or URL), linear (linear.app team or project URL), vercel (team/project or URL), slack (channel URL), notion (page URL). Fields left out stay as they are; \"\" clears one.",
  },
  log_project_talk: {
    action: "log_project_talk",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Log an outside conversation (customer, investor, anyone not on the team) for a project: projectName or projectId, who, learned (what they said, optional). perWeek (0 to 10) sets how many the project wants a week, only when the person says so; 0 stops counting. Only log what the person said happened.",
  },
  set_project_timeline: {
    action: "set_project_timeline",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Set the dated stages drawn as bars on Projects → Timeline: projectName or projectId, stages (up to 8, each name, start and end as YYYY-MM-DD, both days included). Replaces the project's whole list, so read GET /api/assistant/projects first and send back the stages that stay; [] clears it.",
  },
  set_project_work: {
    action: "set_project_work",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Say which area a project's tasks belong to (area: work / home / dash / personal; work: true or false still works). Tasks in a work project are only suggested in working hours (weekdays 8 to 5:30) unless due today or overdue. Undo by setting it back.",
  },
  set_job_switch: {
    action: "set_job_switch",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Set the date the person changes jobs: to (the new employer), lastDay and startDay as YYYY-MM-DD, from (default: the current Work workspace). Nothing changes until startDay; from then the Work page, the employer cue and \"Work\" on a block mean the new job, and the old workspace stays readable. The latest wins; clear: true calls it off before startDay. Only from what the person said.",
  },
  save_trip: {
    action: "save_trip",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Save or update a trip by name: startOn and endOn (YYYY-MM-DD, both included), zone (the destination's IANA time zone, null = same as home), budgetDollars (null clears). Same name updates that trip; left-out fields stay. remove: true deletes it. While a trip is on, its days are rest days, the usual day isn't drafted, work tasks show only when due and chores don't push. Pack with add_home_list_items on the list \"Pack: <name>\".",
  },
  add_pick: {
    action: "add_pick",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Put a video or article on the owner's Watch and read list, which the phone's pause screen offers instead of a feed: title, url, by (channel or author), minutes, topic (making, engineering, dash, arlo, ana, faith, body, money, other), kind (watch / read, guessed from the link). Open the link first and give its real length; keep most under 15 minutes. Read what's there, finished and hidden at GET /api/assistant/picks, and don't add things like the hidden ones. The same link twice is not added again.",
  },
  save_place: {
    action: "save_place",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Save or update a place on the Places map by name: address (looked up) or latitude+longitude for a new one, notes (hours, schedules like mass times, anything useful; \"\" or null clears), watch (true = the iPhone watches it and arrivals start timers, 18 max; default false for new places). Same name updates that place; left-out fields stay. Read places and drive times at GET /api/assistant/places.",
  },
  answer_stop: {
    action: "answer_stop",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description:
      "Answer a phone stop from GET /api/assistant/stops for the person, only from what they told you: answer \"confirm\" (logs the stop as guessed, or as `name`; name Home marks it home and logs nothing), \"skip\", or \"undo\" (takes back a wrong answer and deletes the time entry it logged).",
  },
  set_project_next_action: {
    action: "set_project_next_action",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Set the next concrete action for a project",
  },

  // Rolodex actions
  create_rolodex_person: {
    action: "create_rolodex_person",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Create a new contact in the Rolodex",
  },
  update_rolodex_person: {
    action: "update_rolodex_person",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description: "Update a contact's details in the Rolodex",
  },
  add_rolodex_interaction: {
    action: "add_rolodex_interaction",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Log an interaction with a Rolodex contact",
  },
  add_person_followup: {
    action: "add_person_followup",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Add a follow-up reminder for a Rolodex contact",
  },
  add_gift_idea: {
    action: "add_gift_idea",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Add a gift idea for a Rolodex contact",
  },
  set_keep_in_touch: {
    action: "set_keep_in_touch",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Set how often to keep in touch with a contact (days), or turn it off with null",
  },
  relink_people: {
    action: "relink_people",
    risk: "medium",
    confirmationRequired: true,
    supported: true,
    description:
      "Catch-up: link Rolodex people named in finished time entries, done blocks and completed tasks from the last `days` days (default 30, max 120), and resolve old @mentions that now match one person. `preview: true` only reports. Safe to run twice.",
  },
  add_gift_to_list: {
    action: "add_gift_to_list",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Add a gift for a contact to an occasion's gift list (e.g. \"Christmas 2026\")",
  },
  update_gift: {
    action: "update_gift",
    risk: "low",
    confirmationRequired: false,
    supported: true,
    description: "Mark a gift bought or back to idea, or change its price or wording (giftId from /api/assistant/gifts)",
  },
};
