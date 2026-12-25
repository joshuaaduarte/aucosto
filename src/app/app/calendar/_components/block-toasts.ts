// What the calendar says after a block is planned, changed or deleted.

import { showToast } from "../../_components/app-toast";
import { deleteCalendarItemAction, restoreCalendarItemAction } from "../actions";

/** "Planned Read a chapter · Undo". A block tied to a task has no Undo: planning it also marked the task scheduled. */
export function announcePlanned(block: { id: string; title: string }, linkedToTask: boolean) {
  showToast({
    message: `Planned ${block.title}`,
    onUndo: linkedToTask
      ? undefined
      : () => {
          const formData = new FormData();
          formData.set("id", block.id);
          return deleteCalendarItemAction(formData);
        },
  });
}

type DeletableBlock = { id: string; title: string; recurrenceParentId?: string | null };

/** Delete a block, one day of a repeating one, or the whole series, and offer it back. Throws when it didn't save. */
export async function deleteBlockWithUndo(block: DeletableBlock, series = false) {
  const formData = new FormData();
  formData.set("id", block.id);
  if (series) {
    formData.set("scope", "series");
    if (block.recurrenceParentId) formData.set("seriesId", block.recurrenceParentId);
  }
  const deleted = await deleteCalendarItemAction(formData);
  showToast({
    message: `Deleted ${series ? "every " : ""}${block.title}`,
    onUndo: deleted ? () => restoreCalendarItemAction(deleted) : undefined,
  });
}
