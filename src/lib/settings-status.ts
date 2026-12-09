// One-line "current status" text for each collapsed row on Settings
// (src/app/app/settings/page.tsx). Settings is a short list of rows you open
// to change something; the status line is what makes it scannable without
// opening anything. Server-known rows are computed in the page, phone-known
// rows in the iPhone panel from the native bridge.
//
// Pure (no DB, no window): importable from server and client, tested in
// tests/settings-status.test.ts.

export type HouseholdStatusInput = {
  ready: boolean;
  isDemoMode: boolean;
  household: { name: string } | null;
  viewerUserId: string;
  members: Array<{ userId: string; name: string | null; email: string; removed: boolean }>;
  pendingInvites: number;
};

function firstName(member: { name: string | null; email: string }): string {
  const name = member.name?.trim();
  if (name) return name.split(/\s+/)[0]!;
  return member.email.split("@")[0]!;
}

export function householdStatus(input: HouseholdStatusInput): string {
  if (!input.ready || !input.household) return "Not set up";
  if (input.isDemoMode) return "Off in demo mode";
  const others = input.members
    .filter((member) => !member.removed && member.userId !== input.viewerUserId)
    .map(firstName);
  if (others.length === 0) {
    return input.pendingInvites > 0 ? "Just you, invite sent" : "Just you";
  }
  if (others.length === 1) return `You and ${others[0]}`;
  return `You, ${others.slice(0, -1).join(", ")} and ${others.at(-1)}`;
}

function dayKeyLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** `upcoming` is sorted YYYY-MM-DD keys, today or later. */
export function restDaysStatus(upcoming: string[]): string {
  if (upcoming.length === 0) return "None coming up";
  const shown = upcoming.slice(0, 3).map(dayKeyLabel).join(", ");
  return upcoming.length > 3 ? `${shown} and ${upcoming.length - 3} more` : shown;
}

export function passwordStatus(hasPassword: boolean): string {
  return hasPassword ? "Email and password" : "Google only, no password";
}

export function privacyStatus(input: { financeVisible: boolean; isDemoMode: boolean }): string {
  const money = input.financeVisible ? "Money shown" : "Money hidden";
  return input.isDemoMode ? `${money}, demo workspace on` : money;
}

/** `feeds` is null when the feeds table is missing on this database. */
export function calendarsStatus(feeds: Array<{ lastError: string | null }> | null): string {
  if (feeds === null) return "Needs a database step";
  if (feeds.length === 0) return "None linked";
  const failing = feeds.filter((feed) => feed.lastError).length;
  const linked = `${feeds.length} linked`;
  if (failing === 0) return linked;
  return `${linked}, ${failing} ${failing === 1 ? "needs" : "need"} a look`;
}

export function whoopStatus(input: { configured: boolean; connected: boolean }): string {
  if (!input.configured) return "Needs setup on the server";
  return input.connected ? "Connected" : "Not connected";
}

function clockLabel(at: Date): string {
  return at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  );
}

/** Phone app use (iOS Shortcuts automations): when Aucosto last heard from one. */
export function phoneAppUseStatus(lastReceivedAt: Date | null, now: Date): string {
  if (!lastReceivedAt) return "Not set up";
  if (sameLocalDay(lastReceivedAt, now)) return `Last heard ${clockLabel(lastReceivedAt)}`;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (sameLocalDay(lastReceivedAt, yesterday)) return "Last heard yesterday";
  return `Last heard ${lastReceivedAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

// ── Phone-known rows (filled from the native bridge) ────────────────────────

export function phoneNotificationsStatus(push: "granted" | "denied" | "notDetermined"): string {
  if (push === "granted") return "On";
  if (push === "denied") return "Off in iPhone Settings";
  return "Not on yet";
}

export function lockScreenTimerStatus(liveActivities: boolean): string {
  return liveActivities ? "On" : "Off in iPhone Settings";
}

export function phoneCalendarsStatus(input: {
  access: "fullAccess" | "writeOnly" | "denied" | "notDetermined";
  settings: { read: boolean; write: boolean } | null;
}): string {
  if (input.access !== "fullAccess" || !input.settings) return "Off";
  if (!input.settings.read && !input.settings.write) return "Off";
  return "On";
}

export function contactsStatus(access: "authorized" | "limited" | "denied" | "notDetermined"): string {
  if (access === "authorized") return "Allowed";
  if (access === "limited") return "Some contacts allowed";
  if (access === "denied") return "Off in iPhone Settings";
  return "Not checked yet";
}

export function motionStatus(status: "authorized" | "denied" | "notDetermined" | "unavailable"): string {
  return status === "authorized" ? "On" : "Off";
}

export function placesStatus(input: {
  status: "always" | "whenInUse" | "denied" | "notDetermined" | "unavailable";
  places: Array<{ name: string }>;
}): string {
  if (input.status !== "always") return "Off";
  if (input.places.length === 0) return "On, no places saved";
  const names = input.places.map((place) => place.name);
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
}

export function linkedPhonesStatus(input: { count: number; thisPhoneLinked: boolean }): string {
  if (input.count === 0) return "None";
  if (input.thisPhoneLinked) {
    return input.count === 1 ? "This phone" : `This phone and ${input.count - 1} more`;
  }
  return input.count === 1 ? "1 phone" : `${input.count} phones`;
}
