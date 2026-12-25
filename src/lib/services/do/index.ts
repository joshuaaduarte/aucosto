// Public surface for the do service. Callers should keep importing from
// `@/lib/services/do` — the split into sibling files is an internal
// reorganization. Internal helpers (shared.ts) are deliberately not
// re-exported, except the DoItemSummary type.

export type { DoItemSummary } from "./shared";
export type { DoItemText } from "./reads";
export {
  countDoTasksByProject,
  getDoItemSummary,
  getDoItemText,
  listCompletedDoItemsSince,
  listDoItems,
  listDoItemTexts,
  listDoTasksByProject,
  listDoTasksForProject,
  listSuggestedDoItems,
} from "./reads";
export {
  createDoItem,
  deleteDoItem,
  restoreDoItem,
  deleteDoItemsByProject,
  moveDoItemLanes,
  reflectOnDoItemSession,
  startTimerForDoItem,
  updateDoItem,
  type SaveDoItemInput,
} from "./mutations";
export { loadDoDates, setDoItemDates, type TaskDatesPatch } from "./dates";
