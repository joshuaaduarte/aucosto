"use client";

import Link from "@/components/app-link";
import { usePathname } from "next/navigation";
import { NAV_GROUPS, NavIcon, navActive, navSection, SETTINGS_PATHS, visibleTools, type NavTool } from "./_components/nav-model";
import { ThemeToggle } from "@/components/theme-toggle";
import { openCommandPalette } from "./_components/command-palette";
import { openQuickCapture } from "./_components/quick-capture";
import { SignOutButton } from "./sign-out-button";

function NavLink({
  tool,
  pathname,
}: {
  tool: NavTool;
  pathname: string;
}) {
  const active = navActive(tool.href, pathname);
  return (
    <Link href={tool.href} aria-current={active ? "page" : undefined} className="nav-item group">
      <span className="shrink-0" style={{ color: active ? "var(--text)" : "var(--text-faint)" }}>
        <NavIcon paths={tool.paths} />
      </span>
      <span className="truncate">{tool.label}</span>
    </Link>
  );
}

interface NavProps {
  showFinance: boolean;
  isDemoMode: boolean;
  isPartner?: boolean;
  workspaceLabel?: string;
}

function SidebarContents({
  showFinance,
  isDemoMode,
  isPartner = false,
  workspaceLabel = "Your workspace",
}: NavProps) {
  const pathname = usePathname();
  const tools = visibleTools({ showFinance, isPartner });
  const groups = NAV_GROUPS.map((group) => ({ ...group, tools: tools.filter((t) => t.group === group.id) })).filter(
    (group) => group.tools.length > 0,
  );

  return (
    <>
      {/* Workspace header */}
      <div className="mb-3 flex items-center gap-2 px-2 pt-0.5">
        <span
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[0.6875rem] font-semibold"
          style={{
            background: "var(--text)",
            color: "var(--bg-page)",
            letterSpacing: "-0.02em",
          }}
        >
          A
        </span>
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-[0.8125rem] font-semibold tracking-tight"
            style={{ color: "var(--text)" }}
          >
            {workspaceLabel}
          </p>
        </div>
        {isDemoMode && (
          <span
            className="shrink-0 rounded px-1.5 py-0.5 text-[0.625rem] font-medium uppercase tracking-wider"
            style={{
              background: "var(--accent-tint)",
              color: "var(--accent-strong)",
            }}
          >
            Demo
          </span>
        )}
      </div>

      {/* Quick capture: the desktop twin of the phone's centre "+". */}
      <button
        type="button"
        onClick={() => openQuickCapture()}
        className="mb-1 flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[0.8125rem] font-medium transition-colors hover:bg-bg-hover"
        style={{ color: "var(--text)" }}
      >
        <span
          className="inline-flex h-4 w-4 items-center justify-center rounded-full"
          style={{ background: "var(--accent)", color: "#fff" }}
          aria-hidden
        >
          <svg width="10" height="10" viewBox="0 0 15 15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M7.5 3v9M3 7.5h9" />
          </svg>
        </span>
        <span>New</span>
        <span className="ml-auto font-mono text-[0.6875rem]" style={{ color: "var(--text-ghost)" }}>
          N
        </span>
      </button>

      {/* Search affordance — opens the global command palette */}
      {isPartner ? null : (
      <button
        type="button"
        onClick={() => openCommandPalette()}
        className="mb-4 flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[0.8125rem] transition-colors hover:bg-bg-hover"
        style={{ color: "var(--text-faint)" }}
      >
        <svg width="14" height="14" viewBox="0 0 15 15" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" aria-hidden>
          <circle cx="6.5" cy="6.5" r="4" />
          <path d="m9.5 9.5 3 3" />
        </svg>
        <span>Search</span>
        <span
          className="ml-auto font-mono text-[0.6875rem]"
          style={{ color: "var(--text-ghost)" }}
        >
          ⌘K
        </span>
      </button>
      )}

      <nav className="mb-2 flex flex-col gap-4" aria-label="Tools">
        {groups.map((group) => (
          <div key={group.id}>
            {isPartner ? null : (
              <p
                className="mb-1 px-2 text-[0.6875rem] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-faint)" }}
              >
                {group.label}
              </p>
            )}
            <div className="flex flex-col gap-0.5">
              {group.tools.map((tool) => (
                <NavLink key={tool.href} tool={tool} pathname={pathname} />
              ))}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="mt-auto pt-3" style={{ borderTop: "1px solid var(--border-faint)" }}>
        <Link
          href="/app/settings"
          aria-current={pathname.startsWith("/app/settings") ? "page" : undefined}
          className="nav-item"
        >
          <span style={{ color: "var(--text-faint)" }}>
            <NavIcon paths={SETTINGS_PATHS} />
          </span>
          Settings
        </Link>
        <div className="mt-2 flex items-center justify-between px-1">
          <ThemeToggle />
          <SignOutButton />
        </div>
      </div>
    </>
  );
}

/* ──────────────────────────────────────────────────────────────────
   Public components
   ────────────────────────────────────────────────────────────────── */

export function AppSidebar(props: NavProps) {
  return (
    <aside
      className="hidden lg:flex shrink-0 flex-col"
      style={{
        width: "240px",
        position: "sticky",
        top: 0,
        height: "100vh",
        overflowY: "auto",
        background: "var(--bg-app)",
        borderRight: "1px solid var(--border-faint)",
        padding: "0.875rem 0.625rem",
      }}
    >
      <SidebarContents {...props} />
    </aside>
  );
}

/**
 * The slim bar on top of every phone page: the logo (back to Today), the
 * page's name and Search. PageHeader leaves the name out on a phone because
 * it's here. Pages, theme and sign out live in the tab bar's More sheet; a
 * household partner has no More sheet, so theirs stay here.
 */
export function MobileNav({ isDemoMode, isPartner = false }: NavProps) {
  const section = navSection(usePathname());
  return (
    <header
      className="lg:hidden sticky top-0 z-20 flex shrink-0 items-center gap-2 px-4"
      style={{
        background: "var(--bg-page)",
        // Installed-app mode extends under the iOS status bar
        // (black-translucent): pad the header down past it. 0 in Safari.
        paddingTop: "var(--safe-area-top)",
        height: "calc(2.75rem + var(--safe-area-top))",
      }}
    >
      <Link href={isPartner ? "/app/home" : "/app"} className="flex min-h-[2.75rem] items-center gap-2">
        <span
          className="inline-flex h-6 w-6 items-center justify-center rounded text-[0.6875rem] font-semibold"
          style={{ background: "var(--text)", color: "var(--bg-page)" }}
          aria-hidden
        >
          A
        </span>
        <span className="sr-only">{isPartner ? "Home" : "Today"}</span>
      </Link>
      <Link
        href={section.href}
        className="flex min-h-[2.75rem] items-center text-[1rem] font-semibold tracking-tight"
        style={{ color: "var(--text)" }}
        data-testid="mobile-section"
      >
        {section.label}
      </Link>
      {isDemoMode && (
        <span
          className="rounded px-1.5 py-0.5 text-[0.625rem] font-medium uppercase tracking-wider"
          style={{ background: "var(--accent-tint)", color: "var(--accent-strong)" }}
        >
          Demo
        </span>
      )}
      <div className="ml-auto flex items-center gap-1">
        {isPartner ? (
          <>
            <ThemeToggle />
            <SignOutButton />
          </>
        ) : (
          <button
            type="button"
            onClick={() => openCommandPalette()}
            className="-mr-2 inline-flex min-h-[2.75rem] items-center gap-1.5 px-2 text-[0.8125rem]"
            style={{ color: "var(--text-muted)" }}
            data-testid="mobile-search"
          >
            <svg width="16" height="16" viewBox="0 0 15 15" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" aria-hidden>
              <circle cx="6.5" cy="6.5" r="4" />
              <path d="m9.5 9.5 3 3" />
            </svg>
            Search
          </button>
        )}
      </div>
    </header>
  );
}
