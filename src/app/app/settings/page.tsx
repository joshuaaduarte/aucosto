import { headers } from "next/headers";
import { getViewerContext } from "@/lib/viewer-context";
import {
  getHouseholdMembership,
  listHouseholdInvites,
  listHouseholdMembers,
} from "@/lib/household";
import { isHomeReady } from "@/lib/services/home";
import { summarizeMovableFinance } from "@/lib/services/finance";
import { getPushConfig } from "@/lib/services/push";
import { hasPassword } from "@/lib/services/user";
import { HouseholdPanel, type HouseholdPanelData } from "./household-panel";
import { PasswordPanel } from "./password-panel";
import { getWhoopConfig } from "@/lib/whoop";
import { getWhoopStatus } from "@/lib/services/whoop";
import { PrivacyPanel } from "../privacy-panel";
import { NotificationsPanel } from "./notifications-panel";
import { WhoopPanel } from "./whoop-panel";
import { CalendarFeedsPanel } from "./calendar-feeds-panel";
import { RestDaysPanel } from "./rest-days-panel";
import { IphonePanel } from "./iphone-panel";
import { LinkedPhonesRow } from "./linked-phones-row";
import { SettingsGroup, SettingsLinkRow, SettingsRow } from "./settings-row";
import { SettingsHashOpener } from "./settings-hash-opener";
import { REST_DAYS_MAX_AHEAD, streakDayKey, upcomingRestDays } from "@/lib/app-streak";
import { listRestDays } from "@/lib/services/streaks";
import { listCalendarFeeds } from "@/lib/services/calendar-feeds";
import { isNativeAppUserAgent } from "@/lib/native-app";
import {
  calendarsStatus,
  householdStatus,
  passwordStatus,
  privacyStatus,
  restDaysStatus,
  whoopStatus,
} from "@/lib/settings-status";
import { PageHeader } from "@/components/ui";

// Settings: a short list of things you can change, in up to three groups
// (This iPhone, You, Connections). Every row is collapsed to its name and a
// one-line status and opens in place; /app/settings#<anchor> opens the row it
// names (SettingsHashOpener, which also forwards anchors that moved away).
//
// What belongs here: a switch with no tool page of its own. Places live on
// /app/places, phone app use under Time → Phone, contacts on Rolodex. A row
// that can't do anything yet (Whoop or browser push without server keys, no
// linked phones) is left out instead of explaining itself.
//
// Anchors: #phone-notifications #phone-calendars #motion | #household
// #rest-days #notifications #finance #password #linked-phones | #calendars
// #whoop #assistant

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ whoop?: string }>;
}) {
  const [context, { whoop: whoopFlag }, requestHeaders] = await Promise.all([
    getViewerContext(),
    searchParams,
    headers(),
  ]);

  const isPartner = context?.role === "partner";
  const native = isNativeAppUserAgent(requestHeaders.get("user-agent"));
  const whoopConfigured = !isPartner && getWhoopConfig().enabled;
  const now = new Date();
  const [household, passwordSet, calendarFeeds, restDays, whoopState] = await Promise.all([
    context ? loadHouseholdPanel(context) : null,
    context ? hasPassword(context.ownerUserId) : true,
    context && !isPartner ? listCalendarFeeds(context.effectiveUserId) : [],
    context ? listRestDays(context.effectiveUserId, now) : new Set<string>(),
    context && whoopConfigured
      ? getWhoopStatus(context.effectiveUserId)
      : { connected: false, lastSyncedAt: null, since: null },
  ]);
  const upcoming = upcomingRestDays(restDays, now);
  const maxRestDay = new Date(now);
  maxRestDay.setDate(maxRestDay.getDate() + REST_DAYS_MAX_AHEAD);
  // Inside the app the phone's own notifications replace the browser's.
  const browserPush = !native && getPushConfig().enabled;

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
      {browserPush ? (
        <SettingsRow id="notifications" title="Notifications" status="In this browser">
          <NotificationsPanel />
        </SettingsRow>
      ) : null}
      {isPartner ? null : (
        <SettingsRow
          id="finance"
          title="Privacy"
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
      )}
      <SettingsRow id="password" title="Sign-in" status={passwordStatus(passwordSet)}>
        <PasswordPanel hasPassword={passwordSet} />
      </SettingsRow>
      <LinkedPhonesRow />
    </SettingsGroup>
  );

  const connections = isPartner ? null : (
    <SettingsGroup title="Connections">
      <SettingsRow id="calendars" title="Calendar links" status={calendarsStatus(calendarFeeds)}>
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
      {whoopConfigured ? (
        <SettingsRow
          id="whoop"
          title="Whoop"
          status={whoopStatus(whoopState.connected)}
        >
          <WhoopPanel
            connected={whoopState.connected}
            lastSyncedAt={whoopState.lastSyncedAt?.toISOString() ?? null}
            flag={whoopFlag ?? null}
          />
        </SettingsRow>
      ) : null}
      <SettingsLinkRow
        id="assistant"
        href="/app/assistant"
        title="Assistant"
        status="What connected agents did and can see"
      />
    </SettingsGroup>
  );

  return (
    <div className="space-y-8">
      <SettingsHashOpener />
      <PageHeader title="Settings" />

      {native ? (
        <SettingsGroup id="iphone" title="This iPhone">
          <IphonePanel isPartner={isPartner} />
        </SettingsGroup>
      ) : null}
      {you}
      {connections}
      {native ? null : (
        <p className="px-1 text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
          {isPartner
            ? "Phone notifications are in Settings in the iPhone app."
            : "Phone notifications, phone calendars and drives are in Settings in the iPhone app."}
        </p>
      )}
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
