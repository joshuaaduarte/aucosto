// Ranking for the Search box (⌘K on a computer, "Search" on the phone's top
// bar). Pure: src/app/app/_components/command-palette.tsx feeds it pages,
// actions and the person's own tasks, projects and people.

export type Searchable = {
  label: string;
  /** Extra words that should find it (old names, synonyms). */
  keywords?: string;
};

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const words = (text: string) => fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * How well a query fits, higher is better, null when it doesn't: starts the
 * name (4), starts a word in it with every query word (3), sits inside it (2),
 * starts a keyword (1). No letter-skipping: with 200 people in the list that
 * finds everyone for "an".
 */
export function searchScore(query: string, item: Searchable): number | null {
  const q = fold(query);
  if (!q) return 0;
  const label = fold(item.label);
  if (label.startsWith(q)) return 4;
  const labelWords = words(item.label);
  const parts = words(query);
  if (parts.length > 0 && parts.every((part) => labelWords.some((word) => word.startsWith(part)))) return 3;
  if (label.includes(q)) return 2;
  if (q.length > 1 && words(item.keywords ?? "").some((word) => word.startsWith(q))) return 1;
  return null;
}

/** The matches, best first; ties keep their given order. */
export function rankSearch<T extends Searchable>(query: string, items: T[], limit = Infinity): T[] {
  return items
    .map((item, index) => ({ item, index, score: searchScore(query, item) }))
    .filter((row): row is { item: T; index: number; score: number } => row.score !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((row) => row.item);
}
