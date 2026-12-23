import { describe, expect, it } from "vitest";
import {
  phoneSetupRow,
  phoneSetupRows,
  phoneSetupState,
  placesLine,
  type PhoneSetupStatus,
} from "@/lib/phone-setup";

const fresh: PhoneSetupStatus = {
  push: "notDetermined",
  calendar: "notDetermined",
  calendarsOn: false,
  reminders: "notDetermined",
  contacts: "notDetermined",
  contactsDone: false,
  motion: "notDetermined",
  places: "notDetermined",
};

const allOn: PhoneSetupStatus = {
  push: "granted",
  calendar: "fullAccess",
  calendarsOn: true,
  reminders: "fullAccess",
  contacts: "authorized",
  contactsDone: true,
  motion: "authorized",
  places: "always",
};

describe("phoneSetupRows", () => {
  it("asks for everything on a fresh install, in order", () => {
    const rows = phoneSetupRows(fresh);
    expect(rows.map((row) => row.item)).toEqual(["notifications", "calendars", "reminders", "places", "motion", "contacts"]);
    expect(rows.every((row) => row.state === "ask")).toBe(true);
  });

  it("shows nothing once everything is on", () => {
    expect(phoneSetupRows(allOn)).toEqual([]);
  });

  it("drops rows put off with Not now", () => {
    const rows = phoneSetupRows(fresh, ["places", "contacts"]);
    expect(rows.map((row) => row.item)).toEqual(["notifications", "calendars", "reminders", "motion"]);
  });

  it("shows denied rows with where to turn them on", () => {
    const rows = phoneSetupRows({
      ...allOn,
      push: "denied",
      calendar: "denied",
      contacts: "denied",
      contactsDone: false,
      motion: "denied",
      places: "denied",
    });
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row.state).toBe("denied");
      expect(row.detail).toContain("iPhone Settings");
    }
  });

  it("hides what an older app build can't report", () => {
    const rows = phoneSetupRows({
      push: null,
      calendar: null,
      calendarsOn: false,
      reminders: null,
      contacts: null,
      contactsDone: false,
      motion: null,
      places: null,
    });
    expect(rows).toEqual([]);
  });
});

describe("phoneSetupState", () => {
  it("asks for calendars when allowed but never turned on", () => {
    expect(phoneSetupState("calendars", { ...allOn, calendarsOn: false })).toBe("ask");
    expect(phoneSetupState("calendars", { ...allOn, calendar: "writeOnly" })).toBe("ask");
  });

  it("keeps contacts until imported or checked with nothing new", () => {
    expect(phoneSetupState("contacts", { ...allOn, contactsDone: false })).toBe("ask");
    expect(phoneSetupState("contacts", { ...allOn, contacts: "notDetermined", contactsDone: true })).toBeNull();
  });

  it("asks for Always when places are only allowed while in use", () => {
    expect(phoneSetupState("places", { ...allOn, places: "whenInUse" })).toBe("ask");
    expect(phoneSetupState("places", { ...allOn, places: "unavailable" })).toBeNull();
  });

  it("leaves motion alone on a phone without motion history", () => {
    expect(phoneSetupState("motion", { ...fresh, motion: "unavailable" })).toBeNull();
  });

  it("gives a benefit sentence and a button for asks", () => {
    const row = phoneSetupRow("places", fresh);
    expect(row?.action).toBe("Allow");
    expect(row?.detail).toMatch(/arrive and leave/);
  });
});

describe("placesLine", () => {
  it("names the saved places", () => {
    expect(placesLine(["Home", "Office"])).toBe("Places: Home, Office · timers start and stop by themselves");
  });
  it("nudges to save one when none are saved", () => {
    expect(placesLine([])).toMatch(/Save one/);
  });
});
