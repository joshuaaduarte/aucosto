import Link from "next/link";
import { headers } from "next/headers";
import { getViewerContext } from "@/lib/viewer-context";
import {
  getHouseholdMembership,
  listHouseholdInvites,
  listHouseholdMembers,
} from "@/lib/household";
import { isHomeReady } from "@/lib/services/home";
import { summarizeMovableFinance } from "@/lib/services/finance";
import { hasPassword } from "@/lib/services/user";
import { HouseholdPanel, type HouseholdPanelData } from "./household-panel";
import { PasswordPanel } from "./password-panel";
import { getWhoopConfig } from "@/lib/whoop";
import { getWhoopStatus } from "@/lib/services/whoop";
import { PrivacyPanel } from "../privacy-panel";
import { LocationPanel } from "./location-panel";
import { PhoneAppUsePanel } from "./phone-app-use-panel";
import { summarizeAppUse } from "@/lib/services/phone";
import { NotificationsPanel } from "./notifications-panel";
import { WhoopPanel } from "./whoop-panel";
import { CalendarFeedsPanel } from "./calendar-feeds-panel";
import { RestDaysPanel } from "./rest-days-panel";
import { IphonePanel } from "./iphone-panel";
import { SettingsGroup, SettingsRow } from "./settings-row";
import { SettingsHashOpener } from "./settings-hash-opener";
import { REST_DAYS_MAX_AHEAD, streakDayKey, upcomingRestDays } from "@/lib/app-streak";
import { listRestDays } from "@/lib/services/streaks";
import { listCalendarFeeds } from "@/lib/services/calendar-feeds";
import { isNativeAppUserAgent } from "@/lib/native-app";
import {
  calendarsStatus,
  householdStatus,
  passwordStatus,
  phoneAppUseStatus,
  privacyStatus,
  restDaysStatus,
  whoopStatus,
} from "@/lib/settings-status";

// Settings: a short list of things you can change, in four groups (You, This
// iPhone, Connections, Advanced). Every row is collapsed to its name and a
// one-line status and opens in place; /app/settings#<anchor> opens the row it
// names (SettingsHashOpener). Inside the iPhone app the phone's group comes
// first and the browser-only panels (web push, browser check-ins) are hidden.
//
// Anchors: #household #rest-days #password | #iphone #phone-notifications
// #lock-screen-timer #phone-calendars #phone-contacts #motion #places
// #phone-apps #linked-phones | #calendars #whoop | #finance #notifications
// #location #assistant

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ whoop?: string }>;
}) {
  const context = await getViewerContext();
  const { whoop: whoopFlag } = await searchParams;

  const isPartner = context?.role === "partner";
  const whoopConfigured = !isPartner && getWhoopConfig().enabled;
  const whoopState =
    context && whoopConfigured
      ? await getWhoopStatus(context.effectiveUserId)
      : { connected: false, lastSyncedAt: null, since: null };

  const household = context ? await loadHouseholdPanel(context) : null;
  const passwordSet = context ? await hasPassword(context.ownerUserId) : true;
  const calendarFeeds =
    context && !isPartner ? await listCalendarFeeds(context.effectiveUserId) : [];
  const now = new Date();
  const appUse = context && !isPartner ? await summarizeAppUse(context.effectiveUserId, now) : null;
  const requestHeaders = await headers();
  const native = isNativeAppUserAgent(requestHeaders.get("user-agent"));
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "aucosto.com";
  const proto = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const appUseEndpoint = `${proto}://${host}/api/phone/app-use`;
  const restDays = context ? await listRestDays(context.effectiveUserId, now) : new Set<string>();
  const upcoming = upcomingRestDays(restDays, now);
  const maxRestDay = new Date(now);
  maxRestDay.setDate(maxRestDay.getDate() + REST_DAYS_MAX_AHEAD);

  const you = (
    <SettingsGroup title="You">
      {household ? (
        <SettingsRow
          id="household"
          title="Household"
          status={householdStatus({
            ready: household.ready,
            isDemoMode: household.isDemoMode,
            household: household.household,
            viewerUserId: household.viewerUserId,
            members: household.members,
            pendingInvites: household.invites.filter((invite) => invite.status === "valid").length,
          })}
        >
          <p className="mb-4 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            Who shares Money and Home with you.
          </p>
          <HouseholdPanel data={household} />
        </SettingsRow>
      ) : null}
      <SettingsRow id="rest-days" title="Rest days" status={restDaysStatus(upcoming)}>
        <RestDaysPanel
          todayKey={streakDayKey(now)}
          maxKey={streakDayKey(maxRestDay)}
          upcoming={upcoming}
        />
      </SettingsRow>
      <SettingsRow id="password" title="Sign-in" status={passwordStatus(passwordSet)}>
        <PasswordPanel hasPassword={passwordSet} />
      </SettingsRow>
    </SettingsGroup>
  );

  const iphone = (
    <SettingsGroup
      id="iphone"
      title="This iPhone"
      intro={
        native
          ? null
          : isPartner
            ? "Open Aucosto on your iPhone to turn on its notifications and the lock-screen timer."
            : "Open Aucosto on your iPhone for its notifications, calendars, contacts, drives and places."
      }
    >
      <IphonePanel
        isPartner={isPartner}
        nativeHint={native}
        phoneAppUse={
          appUse
            ? {
                status: phoneAppUseStatus(
                  appUse.lastReceivedAt ? new Date(appUse.lastReceivedAt) : null,
                  now,
                ),
                content: <PhoneAppUsePanel initial={appUse} endpoint={appUseEndpoint} />,
              }
            : null
        }
      />
    </SettingsGroup>
  );

  const connections = isPartner ? null : (
    <SettingsGroup title="Connections">
      <SettingsRow id="calendars" title="Calendars" status={calendarsStatus(calendarFeeds)}>
        <p className="mb-4 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Show your Google or Outlook calendar here with its private iCal link.
        </p>
        <CalendarFeedsPanel
          feeds={
            calendarFeeds === null
              ? null
              : calendarFeeds.map((feed) => ({
                  id: feed.id,
                  name: feed.name,
                  host: feed.host,
                  lastSyncedAt: feed.lastSyncedAt?.toISOString() ?? null,
                  lastError: feed.lastError,
                  eventCount: feed.eventCount,
                }))
          }
        />
      </SettingsRow>
      <SettingsRow
        id="whoop"
        title="Whoop"
        status={whoopStatus({ configured: whoopConfigured, connected: whoopState.connected })}
      >
        <WhoopPanel
          configured={whoopConfigured}
          connected={whoopState.connected}
          lastSyncedAt={whoopState.lastSyncedAt?.toISOString() ?? null}
          flag={whoopFlag ?? null}
        />
      </SettingsRow>
    </SettingsGroup>
  );

  // Inside the app the phone's own notifications and places replace the
  // browser's, so a partner in the app has nothing here.
  const advancedRows = [
    isPartner ? null : (
      <SettingsRow
        key="finance"
        id="finance"
        title="Privacy and demo workspace"
        status={privacyStatus({
          financeVisible: context?.financeVisible ?? false,
          isDemoMode: context?.isDemoMode ?? false,
        })}
      >
        <PrivacyPanel
          financeVisible={context?.financeVisible ?? false}
          isDemoMode={context?.isDemoMode ?? false}
        />
      </SettingsRow>
    ),
    native ? null : (
      <SettingsRow
        key="notifications"
        id="notifications"
        title="Browser notifications"
        status="Nudges in this browser"
      >
        <p className="mb-4 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Morning plan, two quick time check-ins and an evening wrap-up, on this device.
        </p>
        <NotificationsPanel />
      </SettingsRow>
    ),
    native || isPartner ? null : (
      <SettingsRow
        key="location"
        id="location"
        title="Browser location check-ins"
        status="Check in from this browser"
      >
        <LocationPanel />
      </SettingsRow>
    ),
    isPartner ? null : (
      <SettingsRow
        key="assistant"
        id="assistant"
        title="Assistant"
        status="What connected agents can see and do"
      >
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          The snapshot agents read, the actions they can take, and a log of everything they did.
        </p>
        <Link href="/app/assistant" className="btn-ghost mt-3 inline-flex">
          Open the assistant panel →
        </Link>
      </SettingsRow>
    ),
  ].filter(Boolean);

  const advanced =
    advancedRows.length > 0 ? <SettingsGroup title="Advanced">{advancedRows}</SettingsGroup> : null;

  return (
    <div className="space-y-8">
      <SettingsHashOpener />
      <header className="fade-in flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p
            className="text-[0.75rem] font-medium uppercase tracking-wider"
            style={{ color: "var(--text-faint)" }}
          >
            Settings
          </p>
          <h1
            className="mt-1 text-[1.5rem] font-bold tracking-tight sm:text-[1.875rem]"
            style={{ color: "var(--text)", letterSpacing: "-0.025em" }}
          >
            Settings
          </h1>
        </div>
        <p
          className="text-[0.8125rem] sm:max-w-[38rem] sm:text-right"
          style={{ color: "var(--text-muted)" }}
        >
          Change how things work here. Anything you need day to day is also offered where you
          use it.
        </p>
      </header>

      {native ? (
        <>
          {iphone}
          {you}
        </>
      ) : (
        <>
          {you}
          {iphone}
        </>
      )}
      {connections}
      {advanced}
    </div>
  );
}

async function loadHouseholdPanel(
  context: NonNullable<Awaited<ReturnType<typeof getViewerContext>>>,
): Promise<HouseholdPanelData> {
  const ready = await isHomeReady(context.ownerUserId).catch(() => false);
  const membership = ready ? await getHouseholdMembership(context.ownerUserId) : null;
  const active = membership && !membership.removed ? membership : null;
  const [members, invites, personal, shared] = active
    ? await Promise.all([
        listHouseholdMembers(active.householdId),
        context.role === "owner" ? listHouseholdInvites(active.householdId) : Promise.resolve([]),
        context.financeVisible ? summarizeMovableFinance(context.ownerUserId) : Promise.resolve(null),
        context.financeVisible ? summarizeMovableFinance(active.dataUserId) : Promise.resolve(null),
      ])
    : [[], [], null, null];
  return {
    ready,
    role: context.role,
    isDemoMode: context.isDemoMode,
    household: active ? { name: active.householdName } : null,
    members: members.map((m) => ({ ...m, joinedAt: undefined })),
    invites: invites.map((invite) => ({
      id: invite.id,
      email: invite.email,
      expiresAt: invite.expiresAt.toISOString(),
      status: invite.status,
    })),
    viewerUserId: context.ownerUserId,
    personal,
    shared,
  };
}
