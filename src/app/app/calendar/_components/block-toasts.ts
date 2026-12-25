// What the calendar says after a block is planned, changed or deleted.

import { showToast } from "../../_components/app-toast";
import { deleteCalendarItemAction } from "../actions";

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
