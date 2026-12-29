"use client";

// Search: every page, quick actions, and your open tasks, projects and people
// (read when it opens; ranking in src/lib/search-rank.ts). Opens with ⌘K /
// Ctrl+K, the sidebar's Search button or the phone's top bar, all through
// `openCommandPalette()`. A single module-level trigger ref stands in for a
// lifted-state/event-emitter — there's only ever one <CommandPalette/> in the
// tree (mounted from the app layout), so this is simpler than plumbing
// context through the sidebar.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { rankSearch } from "@/lib/search-rank";
import { SectionLabel } from "@/components/ui";
import { visibleTools } from "./nav-model";
import type { CaptureMode } from "@/lib/quick-capture";
import { openQuickCapture } from "./quick-capture";
import { loadSearchRecordsAction, type SearchRecords } from "./search-actions";
import { useBodyScrollLock } from "./use-body-scroll-lock";

type PaletteItem = {
  id: string;
  label: string;
  section: string;
  href: string;
  /** Extra words that should find this item (old names, synonyms). */
  keywords?: string;
  /** Opens the "+" sheet on this kind instead of a page. */
  capture?: CaptureMode;
};

/** Other words people reach for, by page. The page list itself is the nav. */
const PAGE_KEYWORDS: Record<string, string> = {
  "/app": "hub home dashboard",
  "/app/plan": "schedule tomorrow",
  "/app/review": "week recap",
  "/app/goals": "hours budget",
  "/app/calendar": "events schedule blocks",
  "/app/do": "tasks todo list",
  "/app/time": "timer sessions tracked",
  "/app/day": "stops places visited",
  "/app/health": "sleep steps weight meals water coffee",
  "/app/places": "map locations",
  "/app/trips": "travel packing",
  "/app/picks": "videos articles youtube scroll instead later",
  "/app/me": "room closet character",
  "/app/reflect": "journal mood",
  "/app/insights": "trends patterns charts",
  "/app/home": "household chores lists groceries",
  "/app/finance": "finance budget spending accounts bills",
  "/app/work": "job meetings",
  "/app/rolodex": "people contacts",
};

/** Pages that sit under another one, so the menu doesn't list them. */
const SUBPAGES: Array<{ label: string; href: string; keywords?: string; finance?: boolean }> = [
  { label: "Month calendar", href: "/app/calendar/month", keywords: "agenda" },
  { label: "Spending", href: "/app/finance?tab=spending", keywords: "transactions categories", finance: true },
  { label: "Accounts", href: "/app/finance?tab=accounts", keywords: "balances bank cards", finance: true },
  { label: "Money plan", href: "/app/finance?tab=plan", keywords: "salary pots bills enough", finance: true },
  { label: "Apartments", href: "/app/home/apartments", keywords: "move rent lease tour" },
  { label: "Gifts", href: "/app/rolodex/gifts", keywords: "presents birthday" },
  { label: "Your people", href: "/app/rolodex/circle", keywords: "inner circle keep in touch" },
  { label: "Reflection history", href: "/app/reflect/history", keywords: "journal mood past" },
  { label: "App usage", href: "/app/insights/usage", keywords: "streak year challenge" },
  { label: "Settings", href: "/app/settings", keywords: "theme password notifications" },
  { label: "Assistant", href: "/app/assistant", keywords: "agent api mcp" },
];

const ACTIONS: Array<{ label: string; capture: CaptureMode; keywords?: string; finance?: boolean }> = [
  { label: "New task", capture: "task", keywords: "add todo" },
  { label: "New calendar event", capture: "event", keywords: "add block" },
  { label: "Start a timer", capture: "timer", keywords: "track" },
  { label: "Log a purchase", capture: "spend", keywords: "spend expense money", finance: true },
];

const PER_SECTION = 6;

let triggerOpen: (() => void) | null = null;

export function openCommandPalette() {
  triggerOpen?.();
}

export function CommandPalette({ showFinance }: { showFinance: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [records, setRecords] = useState<SearchRecords | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    triggerOpen = () => setOpen(true);
    return () => {
      triggerOpen = null;
    };
  }, []);

  // Reset the palette whenever it opens (render-time adjustment instead of an
  // effect that calls setState).
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setQuery("");
      setActiveIndex(0);
    }
  }

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  // Your own things are read each time it opens; the last copy shows meanwhile.
  useEffect(() => {
    if (!open) return;
    let live = true;
    loadSearchRecordsAction()
      .then((next) => {
        if (live) setRecords(next);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open]);

  const filtered = useMemo(() => {
    const pages: PaletteItem[] = [
      ...visibleTools({ showFinance, isPartner: false }).map((tool) => ({
        id: `page:${tool.href}`,
        label: tool.label,
        section: "Pages",
        href: tool.href,
        keywords: PAGE_KEYWORDS[tool.href],
      })),
      ...SUBPAGES.filter((page) => showFinance || !page.finance).map((page) => ({
        id: `page:${page.href}`,
        section: "Pages",
        ...page,
      })),
    ];
    const actions: PaletteItem[] = ACTIONS.filter((action) => showFinance || !action.finance).map((action) => ({
      id: `action:${action.capture}`,
      section: "Quick actions",
      href: "",
      ...action,
    }));
    if (!query.trim()) return [...actions, ...pages];
    const own = (section: string, rows: Array<{ id: string; label: string }>, href: (id: string) => string) =>
      rankSearch(
        query,
        rows.map((row): PaletteItem => ({ id: `${section}:${row.id}`, label: row.label, section, href: href(row.id) })),
        PER_SECTION,
      );
    return [
      ...rankSearch(query, pages, PER_SECTION),
      ...own("Tasks", records?.tasks ?? [], (id) => `/app/do?task=${id}`),
      ...own("Projects", records?.projects ?? [], (id) => `/app/projects/${id}`),
      ...own("People", records?.people ?? [], (id) => `/app/rolodex/${id}`),
      ...rankSearch(query, actions),
    ];
  }, [query, records, showFinance]);

  const close = useCallback(() => setOpen(false), []);

  const activate = useCallback(
    (item: PaletteItem) => {
      setOpen(false);
      if (item.capture) openQuickCapture(item.capture);
      else router.push(item.href);
    },
    [router],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const isMod = event.metaKey || event.ctrlKey;
      if (isMod && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
        return;
      }
      if (!open) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((index) => Math.min(index + 1, filtered.length - 1));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((index) => Math.max(index - 1, 0));
      } else if (event.key === "Enter") {
        event.preventDefault();
        const item = filtered[activeIndex];
        if (item) activate(item);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, filtered, activeIndex, close, activate]);

  if (!open) return null;

  const sections = [...new Set(filtered.map((item) => item.section))];

  function renderRow(item: PaletteItem) {
    const index = filtered.indexOf(item);
    const active = index === activeIndex;
    return (
      <button
        key={item.id}
        type="button"
        role="option"
        aria-selected={active}
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => activate(item)}
        className="flex w-full items-center min-h-[2.75rem] px-4 py-2 text-left text-[0.875rem] transition-colors sm:min-h-0"
        style={{
          background: active ? "var(--bg-hover)" : "transparent",
          color: "var(--text)",
        }}
      >
        <span className="truncate">{item.label}</span>
      </button>
    );
  }

  return createPortal(
    <div
      className="z-50 flex items-start justify-center px-4 pt-[calc(var(--safe-area-top)+0.75rem)] sm:pt-[12vh]"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15,15,15,0.36)",
        backdropFilter: "blur(6px)",
      }}
      role="presentation"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        className="w-full max-w-[560px] overflow-hidden rounded-xl border"
        style={{
          background: "var(--bg-page)",
          borderColor: "var(--border-soft)",
          boxShadow: "var(--shadow-pop)",
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <div
          className="flex items-center gap-2 border-b px-4 py-3"
          style={{ borderColor: "var(--border-faint)" }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 15 15"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            aria-hidden
            style={{ color: "var(--text-faint)" }}
          >
            <circle cx="6.5" cy="6.5" r="4" />
            <path d="m9.5 9.5 3 3" />
          </svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            placeholder="Search pages, tasks, people…"
            className="w-full bg-transparent text-[1rem] outline-none"
            style={{ color: "var(--text)" }}
            aria-label="Search"
          />
          <span className="hidden font-mono text-[0.6875rem] sm:inline" style={{ color: "var(--text-ghost)" }}>
            Esc
          </span>
          <button
            type="button"
            className="shrink-0 px-1 text-[0.8125rem] sm:hidden"
            style={{ color: "var(--text-muted)" }}
            onClick={close}
          >
            Close
          </button>
        </div>

        <div role="listbox" className="max-h-[60vh] overflow-y-auto py-1.5">
          {sections.map((section) => (
            <div key={section}>
              <SectionLabel className="px-4 pb-1 pt-2">{section}</SectionLabel>
              {filtered.filter((item) => item.section === section).map(renderRow)}
            </div>
          ))}
          {filtered.length === 0 && (
            <p
              className="px-4 py-8 text-center text-[0.8125rem]"
              style={{ color: "var(--text-faint)" }}
            >
              {records ? "Nothing matches that." : "Looking…"}
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
