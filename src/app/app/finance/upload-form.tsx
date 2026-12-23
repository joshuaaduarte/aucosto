"use client";

// One drop for every bank file: several at once, CSV or PDF. Each file gets
// an account (guessed from its name, remembered for next month), they go in
// one after the other, and a checking file newer than the balance you typed
// offers its own closing balance with one tap.

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MAX_FILE_BYTES, fileKey, guessFileAccount } from "@/lib/finance-file-account";
import { formatUSDFromCents } from "@/lib/money";
import { importMoneyFile, setBalanceFromFile, type UploadState } from "./actions";

export type ImportAccountOption = { id: string; name: string };

type Row = {
  key: string;
  file: File;
  accountId: string;
  state: "ready" | "importing" | "done" | "failed";
  result: UploadState;
  balance: "offer" | "saving" | "saved" | "failed";
};

const REMEMBER_KEY = "aucosto.money.file-accounts";

function readRemembered(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(REMEMBER_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

function remember(fileName: string, accountId: string) {
  const key = fileKey(fileName);
  if (!key) return;
  try {
    localStorage.setItem(REMEMBER_KEY, JSON.stringify({ ...readRemembered(), [key]: accountId }));
  } catch {
    // Private mode: the guess just isn't remembered.
  }
}

function summary(result: UploadState): string {
  if (!result) return "";
  if (!result.ok) return result.error;
  const parts = [result.imported > 0 ? `${result.imported} new ${result.imported === 1 ? "entry" : "entries"}` : "No new entries"];
  if (result.matched) {
    parts.push(
      `${result.matched} matched what you'd already logged${result.adjusted ? ` (${result.adjusted} with the bank's amount, like a tip)` : ""}`,
    );
  }
  if (result.deduped > 0) parts.push(`${result.deduped} already in`);
  if (result.skipped > 0) parts.push(`${result.skipped} skipped`);
  if (result.flipped) parts.push("purchases were listed as positive, so they were turned into spending");
  if (result.balanceCheck) {
    parts.push(
      result.balanceCheck.diffCents === 0
        ? `adds up: the file's balance on ${result.balanceCheck.day} matches yours`
        : `doesn't add up by ${formatUSDFromCents(Math.abs(result.balanceCheck.diffCents))} on ${result.balanceCheck.day}: a month may be missing, or a row is off`,
    );
  }
  return `${parts.join(" · ")}.`;
}

export function UploadForm({ accounts = [] }: { accounts?: ImportAccountOption[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const waiting = rows.filter((r) => r.state === "ready");
  const unpicked = accounts.length > 0 ? waiting.filter((r) => !r.accountId).length : 0;

  const patch = (key: string, next: Partial<Row>) =>
    setRows((current) => current.map((r) => (r.key === key ? { ...r, ...next } : r)));

  const add = (files: FileList | null) => {
    if (!files?.length) return;
    const remembered = readRemembered();
    const next = Array.from(files).map((file, i): Row => {
      const error = !/\.(csv|pdf)$/i.test(file.name)
        ? "This needs to be a CSV or PDF from your bank."
        : file.size > MAX_FILE_BYTES
          ? "This file is over 4 MB. Download a shorter date range."
          : null;
      return {
        key: `${Date.now()}-${i}-${file.name}`,
        file,
        accountId: guessFileAccount(file.name, accounts, remembered) ?? "",
        state: error ? "failed" : "ready",
        result: error ? { ok: false, error } : undefined,
        balance: "offer",
      };
    });
    setRows((current) => [...current, ...next]);
  };

  const run = async () => {
    setBusy(true);
    // One at a time: a payment out of checking and into a card must not race.
    for (const row of waiting) {
      patch(row.key, { state: "importing" });
      const form = new FormData();
      form.set("file", row.file);
      if (row.accountId) form.set("accountId", row.accountId);
      const result = await importMoneyFile(form).catch(
        (): UploadState => ({ ok: false, error: "The file didn't go through. Check your connection and try again." }),
      );
      if (result?.ok && row.accountId) remember(row.file.name, row.accountId);
      patch(row.key, { state: result?.ok ? "done" : "failed", result });
    }
    setBusy(false);
    router.refresh();
  };

  const takeBalance = async (row: Row, balance: { cents: number; dayKey: string }) => {
    patch(row.key, { balance: "saving" });
    const result = await setBalanceFromFile({
      accountId: row.accountId,
      balanceCents: balance.cents,
      dayKey: balance.dayKey,
    }).catch(() => ({ ok: false as const }));
    patch(row.key, { balance: result.ok ? "saved" : "failed" });
    if (result.ok) router.refresh();
  };

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
        className="block w-full rounded-md px-4 py-6 text-center transition-colors"
        style={{
          border: `1px dashed ${over ? "var(--accent)" : "var(--border)"}`,
          background: over ? "var(--accent-tint)" : "var(--bg-tint)",
        }}
      >
        <span className="block text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
          Add bank files
        </span>
        <span className="mt-1 block text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          CSV downloads or PDF statements, as many as you like. Anything already in is skipped.
        </span>
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept=".csv,.pdf,text/csv,application/pdf"
        aria-label="Bank files"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />

      {rows.length > 0 ? (
        <ul className="divide-y rounded-md border" style={{ borderColor: "var(--border-soft)" }}>
          {rows.map((row) => {
            const fileBalance = row.result?.ok ? row.result.fileBalance : null;
            const accountName = accounts.find((a) => a.id === row.accountId)?.name;
            return (
              <li key={row.key} className="space-y-1.5 px-3 py-2.5" style={{ borderColor: "var(--border-faint)" }}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 basis-40 truncate text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                    {row.file.name}
                  </p>
                  {row.state === "ready" && accounts.length > 0 ? (
                    <select
                      aria-label={`Account for ${row.file.name}`}
                      value={row.accountId}
                      disabled={busy}
                      onChange={(e) => patch(row.key, { accountId: e.target.value })}
                      className="field"
                    >
                      <option value="">Which account?</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  ) : accountName ? (
                    <span className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                      {accountName}
                    </span>
                  ) : null}
                  {!busy && row.state !== "done" ? (
                    <button type="button" className="btn-ghost" onClick={() => setRows((c) => c.filter((r) => r.key !== row.key))}>
                      Remove
                    </button>
                  ) : null}
                </div>
                {row.state === "importing" ? (
                  <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                    Reading…
                  </p>
                ) : row.result ? (
                  <p
                    className="text-[0.8125rem]"
                    role={row.result.ok ? "status" : "alert"}
                    style={{ color: row.result.ok ? "var(--text-muted)" : "var(--accent-strong)" }}
                  >
                    {summary(row.result)}
                  </p>
                ) : null}
                {fileBalance && accountName ? (
                  row.balance === "saved" ? (
                    <p className="text-[0.8125rem]" style={{ color: "var(--positive)" }}>
                      {accountName} is now {formatUSDFromCents(fileBalance.cents)}.
                    </p>
                  ) : (
                    <button
                      type="button"
                      className="btn-ink"
                      disabled={row.balance === "saving"}
                      onClick={() => takeBalance(row, fileBalance)}
                    >
                      {row.balance === "failed"
                        ? "Could not save. Try again"
                        : `Set ${accountName} to ${formatUSDFromCents(fileBalance.cents)} (${fileBalance.day})`}
                    </button>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {waiting.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-ink" disabled={busy} onClick={run}>
            {busy ? "Importing…" : `Import ${waiting.length} ${waiting.length === 1 ? "file" : "files"}`}
          </button>
          {unpicked > 0 ? (
            <p className="text-[0.75rem]" style={{ color: "var(--attention)" }}>
              Pick an account for {unpicked === 1 ? "the file" : `${unpicked} files`} without one, or its entries won&rsquo;t move a balance.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
