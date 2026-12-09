import { describe, expect, it } from "vitest";
import {
  calendarsStatus,
  contactsStatus,
  householdStatus,
  linkedPhonesStatus,
  lockScreenTimerStatus,
  motionStatus,
  passwordStatus,
  phoneAppUseStatus,
  phoneCalendarsStatus,
  phoneNotificationsStatus,
  placesStatus,
  privacyStatus,
  restDaysStatus,
  whoopStatus,
} from "@/lib/settings-status";

const member = (userId: string, name: string | null, email = `${userId}@example.com`, removed = false) => ({
  userId,
  name,
  email,
  removed,
});

describe("householdStatus", () => {
  const base = {
    ready: true,
    isDemoMode: false,
    household: { name: "Home" },
    viewerUserId: "josh",
    members: [member("josh", "Josh K"), member("ana", "Ana Maria")],
    pendingInvites: 0,
  };

  it("names the other people, by first name", () => {
    expect(householdStatus(base)).toBe("You and Ana");
    expect(householdStatus({ ...base, viewerUserId: "ana" })).toBe("You and Josh");
  });

  it("says not set up when there is no household or no tables", () => {
    expect(householdStatus({ ...base, household: null })).toBe("Not set up");
    expect(householdStatus({ ...base, ready: false })).toBe("Not set up");
  });

  it("leaves out removed members and falls back to the email name", () => {
    expect(householdStatus({ ...base, members: [member("josh", "Josh"), member("ana", "Ana", "a@x", true)] })).toBe(
      "Just you",
    );
    expect(
      householdStatus({ ...base, members: [member("josh", "Josh")], pendingInvites: 1 }),
    ).toBe("Just you, invite sent");
    expect(householdStatus({ ...base, members: [member("josh", "Josh"), member("ana", null, "ana.k@x.com")] })).toBe(
      "You and ana.k",
    );
  });

  it("says demo mode turns it off", () => {
    expect(householdStatus({ ...base, isDemoMode: true })).toBe("Off in demo mode");
  });
});

describe("restDaysStatus", () => {
  it("lists upcoming days, capped at three", () => {
    expect(restDaysStatus([])).toBe("None coming up");
    expect(restDaysStatus(["2026-12-24", "2026-12-25"])).toBe("Dec 24, Dec 25");
    expect(restDaysStatus(["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"])).toBe(
      "Dec 24, Dec 25, Dec 26 and 2 more",
    );
  });
});

describe("server-known rows", () => {
  it("calendars", () => {
    expect(calendarsStatus([])).toBe("None linked");
    expect(calendarsStatus([{ lastError: null }, { lastError: null }])).toBe("2 linked");
    expect(calendarsStatus([{ lastError: "HTTP 404" }, { lastError: null }])).toBe("2 linked, 1 needs a look");
    expect(calendarsStatus(null)).toBe("Needs a database step");
  });

  it("whoop", () => {
    expect(whoopStatus({ configured: false, connected: false })).toBe("Needs setup on the server");
    expect(whoopStatus({ configured: true, connected: true })).toBe("Connected");
    expect(whoopStatus({ configured: true, connected: false })).toBe("Not connected");
  });

  it("password and privacy", () => {
    expect(passwordStatus(true)).toBe("Email and password");
    expect(passwordStatus(false)).toMatch(/Google/);
    expect(privacyStatus({ financeVisible: true, isDemoMode: false })).toBe("Money shown");
    expect(privacyStatus({ financeVisible: false, isDemoMode: true })).toBe("Money hidden, demo workspace on");
  });

  it("phone app use: time today, yesterday, or a date", () => {
    const now = new Date(2026, 11, 9, 16, 0);
    expect(phoneAppUseStatus(null, now)).toBe("Not set up");
    expect(phoneAppUseStatus(new Date(2026, 11, 9, 14, 14), now)).toBe("Last heard 2:14 PM");
    expect(phoneAppUseStatus(new Date(2026, 11, 8, 23, 0), now)).toBe("Last heard yesterday");
    expect(phoneAppUseStatus(new Date(2026, 11, 1, 9, 0), now)).toBe("Last heard Dec 1");
  });
});

describe("phone-known rows", () => {
  it("notifications, lock screen, contacts, motion", () => {
    expect(phoneNotificationsStatus("granted")).toBe("On");
    expect(phoneNotificationsStatus("notDetermined")).toBe("Not on yet");
    expect(lockScreenTimerStatus(true)).toBe("On");
    expect(contactsStatus("authorized")).toBe("Allowed");
    expect(motionStatus("authorized")).toBe("On");
    expect(motionStatus("denied")).toBe("Off");
  });

  it("phone calendars are on only with full access and settings saved", () => {
    expect(phoneCalendarsStatus({ access: "fullAccess", settings: { read: true, write: false } })).toBe("On");
    expect(phoneCalendarsStatus({ access: "fullAccess", settings: null })).toBe("Off");
    expect(phoneCalendarsStatus({ access: "writeOnly", settings: { read: true, write: true } })).toBe("Off");
  });

  it("places name what is saved", () => {
    expect(placesStatus({ status: "always", places: [{ name: "Home" }, { name: "Office" }] })).toBe("Home, Office");
    expect(placesStatus({ status: "always", places: [] })).toBe("On, no places saved");
    expect(placesStatus({ status: "denied", places: [{ name: "Home" }] })).toBe("Off");
  });

  it("linked phones", () => {
    expect(linkedPhonesStatus({ count: 0, thisPhoneLinked: false })).toBe("None");
    expect(linkedPhonesStatus({ count: 1, thisPhoneLinked: true })).toBe("This phone");
    expect(linkedPhonesStatus({ count: 3, thisPhoneLinked: true })).toBe("This phone and 2 more");
    expect(linkedPhonesStatus({ count: 2, thisPhoneLinked: false })).toBe("2 phones");
  });
});
