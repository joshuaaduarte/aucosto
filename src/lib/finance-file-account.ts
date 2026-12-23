// Which account is a dropped bank file from? Bank downloads keep the same
// start of the name every month ("Chase1234_Activity_20261220.CSV"), so the
// account picked last time is remembered by that start; the first time, the
// name is compared with your account names. A wrong guess would put a file on
// the wrong account, so an unclear one stays unpicked.
// Pure; tested in tests/finance-file-account.test.ts.

export const MAX_FILE_BYTES = 4_000_000;

/** The part of the name that stays the same between downloads. */
export function fileKey(fileName: string): string {
  return fileName
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, "")
    .replace(/\(\d+\)|\bcopy\b/g, " ")
    // Dates and long numbers change each month; a 4-digit card ending stays.
    .replace(/\d{4}[-_. ]\d{1,2}[-_. ]\d{1,2}|\d{1,2}[-_. ]\d{1,2}[-_. ]\d{4}|\d{5,}/g, " ")
    .replace(/(^|[^a-z0-9])(19|20)\d{2}(?=$|[^0-9])/g, " ")
    .replace(/(^|[^a-z])(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?=$|[^a-z])/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const COMMON = new Set(["account", "card", "credit", "bank", "activity", "statement", "statements", "transactions", "the", "my", "csv", "pdf"]);

function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z]+|\d{4}/g) ?? []).filter((w) => w.length > 2 && !COMMON.has(w));
}

export function guessFileAccount(
  fileName: string,
  accounts: Array<{ id: string; name: string }>,
  remembered: Record<string, string> = {},
): string | null {
  const key = fileKey(fileName);
  const known = key ? remembered[key] : undefined;
  if (known && accounts.some((a) => a.id === known)) return known;
  const inFile = new Set(words(key));
  const scored = accounts
    .map((a) => ({ id: a.id, score: words(a.name).reduce((s, w) => s + (inFile.has(w) ? (/^\d/.test(w) ? 5 : 1) : 0), 0) }))
    .filter((a) => a.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0 || (scored[1] && scored[1].score === scored[0]!.score)) return null;
  return scored[0]!.id;
}
