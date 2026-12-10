"use client";

import { useCallback, useState } from "react";
import { KnownNameHint, type KnownNames } from "../_components/known-name-hint";
import { formatMinutes } from "@/lib/do";
import { fillIsoWindowFields } from "@/lib/wall-clock";
import { MentionTextarea } from "@/components/mention-textarea";
import { createCalendarBlockAction } from "./actions";
import { CategoryPicker, type PickableCategory } from "./_components/category-picker";
import { useBodyScrollLock } from "../_components/use-body-scroll-lock";
import { usePageAdd } from "../_components/page-add-button";

const QUICK_TEMPLATES = [
  { title: "Deep work", start: "09:00", end: "10:30" },
  { title: "Workout", start: "06:00", end: "07:00" },
  { title: "Admin", start: "11:00", end: "11:45" },
  { title: "Wedding planning", start: "19:00", end: "20:00" },
];
const WEEKDAYS = [
  { value: 1, label: "M" },
  { value: 2, label: "T" },
  { value: 3, label: "W" },
  { value: 4, label: "T" },
  { value: 5, label: "F" },
  { value: 6, label: "S" },
  { value: 0, label: "S" },
];

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

/**
 * Sensible default window when the modal opens cold (no drag): start at the
 * next upcoming half-hour mark (:00 or :30, carrying into the next hour), and
 * run for one hour. e.g. 2:17 → 2:30–3:30, 2:45 → 3:00–4:00.
 */
function nextHalfHourWindow(): { start: string; end: string } {
  const start = new Date();
  start.setMinutes(Math.ceil(start.getMinutes() / 30) * 30, 0, 0);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return {
    start: `${pad2(start.getHours())}:${pad2(start.getMinutes())}`,
    end: `${pad2(end.getHours())}:${pad2(end.getMinutes())}`,
  };
}

export function CalendarQuickAddModal({
  todayDateValue,
  categories = [],
  suggestedTasks = [],
  suggestedHabits = [],
  gapSuggestions = [],
  knownNames,
}: {
  /** Activities with history, to offer the existing name while typing. */
  knownNames?: KnownNames;
  todayDateValue: string;
  categories?: PickableCategory[];
  suggestedTasks?: Array<{
    id: string;
    title: string;
    estimatedMinutes: number | null;
  }>;
  suggestedHabits?: Array<{
    id: string;
    title: string;
    defaultDurationMinutes: number | null;
  }>;
  gapSuggestions?: Array<{
    taskId: string;
    title: string;
    estimateMinutes: number | null;
    gapLabel: string;
    start: string;
    end: string;
  }>;
}) {
  const [open, setOpen] = useState(false);
  useBodyScrollLock(open);
  const [title, setTitle] = useState("");
  const [doItemId, setDoItemId] = useState("");
  const [habitId, setHabitId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState(todayDateValue);
  const [start, setStart] = useState(() => nextHalfHourWindow().start);
  const [end, setEnd] = useState(() => nextHalfHourWindow().end);
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [repeat, setRepeat] = useState("none");

  // Recompute the default window each time the modal opens cold, so it always
  // anchors to the next half-hour from *now*, not from page load.
  const openModal = useCallback(() => {
    const range = nextHalfHourWindow();
    setStart(range.start);
    setEnd(range.end);
    setOpen(true);
  }, []);
  // Opened by the header's "New event" button (the centre "+" is the only floating add button).
  usePageAdd("calendar-block", openModal);

  function applyTemplate(template: (typeof QUICK_TEMPLATES)[number]) {
    setTitle(template.title);
    setDoItemId("");
    setHabitId("");
    setStart(template.start);
    setEnd(template.end);
  }

  function applySuggestedTask(task: {
    id: string;
    title: string;
    estimatedMinutes: number | null;
  }) {
    setDoItemId(task.id);
    setHabitId("");
    setTitle(task.title);
    if (task.estimatedMinutes && start) {
      const [rawHour = 9, rawMinute = 0] = start.split(":").map(Number);
      const hour = Number.isFinite(rawHour) ? rawHour : 9;
      const minute = Number.isFinite(rawMinute) ? rawMinute : 0;
      const next = new Date();
      next.setHours(hour, minute, 0, 0);
      next.setMinutes(next.getMinutes() + task.estimatedMinutes);
      const endValue = `${String(next.getHours()).padStart(2, "0")}:${String(next.getMinutes()).padStart(2, "0")}`;
      setEnd(endValue);
    }
  }

  function applySuggestedHabit(habit: {
    id: string;
    title: string;
    defaultDurationMinutes: number | null;
  }) {
    setHabitId(habit.id);
    setDoItemId("");
    setTitle(habit.title);
    if (habit.defaultDurationMinutes && start) {
      const [rawHour = 9, rawMinute = 0] = start.split(":").map(Number);
      const next = new Date();
      next.setHours(rawHour, rawMinute, 0, 0);
      next.setMinutes(next.getMinutes() + habit.defaultDurationMinutes);
      setEnd(`${String(next.getHours()).padStart(2, "0")}:${String(next.getMinutes()).padStart(2, "0")}`);
    }
  }

  function applyGapSuggestion(task: {
    taskId: string;
    title: string;
    estimateMinutes: number | null;
    start: string;
    end: string;
  }) {
    setDoItemId(task.taskId);
    setHabitId("");
    setTitle(task.title);
    setStart(task.start);
    setEnd(task.end);
  }

  function resetForm() {
    setTitle("");
    setDoItemId("");
    setHabitId("");
    setCategoryId("");
    setDate(todayDateValue);
    const range = nextHalfHourWindow();
    setStart(range.start);
    setEnd(range.end);
    setLocation("");
    setNotes("");
    setRepeat("none");
  }

  return (
    <>
      {open ? (
        <div
          className="calendar-modal-backdrop"
          role="presentation"
          onClick={() => setOpen(false)}
        >
          <div
            id="calendar-quick-add"
            role="dialog"
            aria-modal="true"
            aria-labelledby="calendar-quick-add-title"
            className="calendar-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p
                  className="text-[0.6875rem] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-faint)" }}
                >
                  Add a block
                </p>
                <h2
                  id="calendar-quick-add-title"
                  className="mt-1 text-[1.125rem] font-semibold tracking-tight"
                  style={{ color: "var(--text)" }}
                >
                  Plan the next event
                </h2>
              </div>

              <button
                type="button"
                className="btn-icon h-8 w-8 rounded-full border"
                style={{ borderColor: "var(--border-faint)" }}
                onClick={() => setOpen(false)}
                aria-label="Close add block modal"
              >
                x
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {QUICK_TEMPLATES.map((template) => (
                <button
                  key={template.title}
                  type="button"
                  className="pill cursor-pointer"
                  onClick={() => applyTemplate(template)}
                >
                  {template.title}
                </button>
              ))}
            </div>

            {suggestedTasks.length > 0 ? (
              <div className="mt-4">
                <p
                  className="text-[0.6875rem] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-faint)" }}
                >
                  From your Do List
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {suggestedTasks.map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      className="pill cursor-pointer"
                      onClick={() => applySuggestedTask(task)}
                    >
                      {task.title}
                      {task.estimatedMinutes ? ` · ${formatMinutes(task.estimatedMinutes)}` : ""}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {suggestedHabits.length > 0 ? (
              <div className="mt-4">
                <p
                  className="text-[0.6875rem] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-faint)" }}
                >
                  From your habits
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {suggestedHabits.map((habit) => (
                    <button
                      key={habit.id}
                      type="button"
                      className="pill cursor-pointer"
                      onClick={() => applySuggestedHabit(habit)}
                    >
                      {habit.title}
                      {habit.defaultDurationMinutes ? ` · ${formatMinutes(habit.defaultDurationMinutes)}` : ""}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {gapSuggestions.length > 0 ? (
              <div className="mt-4">
                <p
                  className="text-[0.6875rem] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-faint)" }}
                >
                  Fits your open time
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {gapSuggestions.map((suggestion) => (
                    <button
                      key={`${suggestion.taskId}-${suggestion.start}`}
                      type="button"
                      className="pill cursor-pointer"
                      onClick={() => applyGapSuggestion(suggestion)}
                    >
                      {suggestion.title}
                      {suggestion.estimateMinutes
                        ? ` · ${formatMinutes(suggestion.estimateMinutes)}`
                        : ""}
                      {` · ${suggestion.gapLabel}`}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <form
              action={createCalendarBlockAction}
              className="mt-5 space-y-4"
              onSubmit={(event) => {
                // Convert wall-clock fields to absolute timestamps in the
                // browser's timezone before the server sees them.
                fillIsoWindowFields(event.currentTarget);
                setOpen(false);
                resetForm();
              }}
            >
              <div className="space-y-1.5">
                <input type="hidden" name="doItemId" value={doItemId} />
                <input type="hidden" name="habitId" value={habitId} />
                <input type="hidden" name="categoryId" value={categoryId} />
                <input type="hidden" name="startsAtIso" defaultValue="" />
                <input type="hidden" name="endsAtIso" defaultValue="" />
                <label
                  className="block text-[0.75rem] font-medium"
                  style={{ color: "var(--text-muted)" }}
                  htmlFor="quick-title"
                >
                  Title
                </label>
                <input
                  id="quick-title"
                  name="title"
                  required
                  placeholder="Deep work, long run, wedding planning..."
                  className="field"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
                <KnownNameHint typed={title} known={knownNames} onUse={setTitle} />
              </div>

              <CategoryPicker
                categories={categories}
                value={categoryId}
                onChange={setCategoryId}
              />

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label
                    className="block text-[0.75rem] font-medium"
                    style={{ color: "var(--text-muted)" }}
                    htmlFor="quick-date"
                  >
                    Date
                  </label>
                  <input
                    id="quick-date"
                    name="date"
                    type="date"
                    required
                    className="field"
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    className="block text-[0.75rem] font-medium"
                    style={{ color: "var(--text-muted)" }}
                    htmlFor="quick-start"
                  >
                    Start
                  </label>
                  <input
                    id="quick-start"
                    name="start"
                    type="time"
                    required
                    className="field"
                    value={start}
                    onChange={(event) => setStart(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    className="block text-[0.75rem] font-medium"
                    style={{ color: "var(--text-muted)" }}
                    htmlFor="quick-end"
                  >
                    End
                  </label>
                  <input
                    id="quick-end"
                    name="end"
                    type="time"
                    required
                    className="field"
                    value={end}
                    onChange={(event) => setEnd(event.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    className="block text-[0.75rem] font-medium"
                    style={{ color: "var(--text-muted)" }}
                    htmlFor="quick-location"
                  >
                    Location
                  </label>
                  <input
                    id="quick-location"
                    name="location"
                    className="field"
                    value={location}
                    onChange={(event) => setLocation(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    className="block text-[0.75rem] font-medium"
                    style={{ color: "var(--text-muted)" }}
                    htmlFor="quick-notes"
                  >
                    Notes
                  </label>
                  <MentionTextarea
                    id="quick-notes"
                    name="notes"
                    rows={2}
                    className="field min-h-[64px] resize-y"
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    helperText="Type @ to link a Rolodex person."
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    className="block text-[0.75rem] font-medium"
                    style={{ color: "var(--text-muted)" }}
                    htmlFor="quick-repeat"
                  >
                    Repeat
                  </label>
                  <select
                    id="quick-repeat"
                    name="repeat"
                    className="field"
                    value={repeat}
                    onChange={(event) => setRepeat(event.target.value)}
                  >
                    <option value="none">Does not repeat</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="weekdays">Weekdays</option>
                    <option value="custom">Custom weekdays</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label
                    className="block text-[0.75rem] font-medium"
                    style={{ color: "var(--text-muted)" }}
                    htmlFor="quick-repeat-until"
                  >
                    Repeat until
                  </label>
                  <input
                    id="quick-repeat-until"
                    name="repeatUntil"
                    type="date"
                    className="field"
                    disabled={repeat === "none"}
                  />
                </div>
              </div>

              {repeat === "custom" ? (
                <div className="flex flex-wrap gap-2">
                  {WEEKDAYS.map((day) => (
                    <label key={day.value} className="pill cursor-pointer">
                      <input
                        type="checkbox"
                        name="repeatWeekdays"
                        value={day.value}
                        className="mr-1"
                        defaultChecked={day.value >= 1 && day.value <= 5}
                      />
                      {day.label}
                    </label>
                  ))}
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    resetForm();
                    setOpen(false);
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-ink">
                  Save block
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
