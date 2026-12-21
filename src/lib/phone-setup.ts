// "Finish setting up your phone": which iPhone features still need a yes,
// worked out from what the phone reports. Pure, so the Today card, the
// Calendar and Rolodex lines and the Time page all agree on it (tested in
// tests/phone-setup.test.ts). The asks themselves live in
// src/app/app/_components/phone-actions.ts.

export type PhoneSetupItem = "notifications" | "calendars" | "contacts" | "motion" | "places" | "reminders";

export const PHONE_SETUP_ITEMS: PhoneSetupItem[] = [
  "notifications",
  "calendars",
  "reminders",
  "places",
  "motion",
  "contacts",
];

/** What the phone said. Null means "this app build can't tell": no row. */
export type PhoneSetupStatus = {
  push: "granted" | "denied" | "notDetermined" | null;
  calendar: "fullAccess" | "writeOnly" | "denied" | "notDetermined" | null;
  /** Phone calendar settings saved on this phone (read or write on). */
  calendarsOn: boolean;
  /** The "Aucosto" Reminders list (Siri). */
  reminders: "fullAccess" | "denied" | "notDetermined" | null;
  contacts: "authorized" | "limited" | "denied" | "notDetermined" | null;
  /** Contacts were imported, or checked with nothing new to add. */
  contactsDone: boolean;
  motion: "authorized" | "denied" | "notDetermined" | "unavailable" | null;
  places: "always" | "whenInUse" | "denied" | "notDetermined" | "unavailable" | null;
};

/** "ask": one tap shows the iOS sheet. "denied": only iPhone Settings can change it. */
export type PhoneSetupRowState = "ask" | "denied";

export type PhoneSetupRow = {
  item: PhoneSetupItem;
  state: PhoneSetupRowState;
  title: string;
  /** One sentence on what it's for, or where to turn it on when denied. */
  detail: string;
  /** Button text for "ask" rows. */
  action: string;
};

const COPY: Record<PhoneSetupItem, { title: string; benefit: string; denied: string; action: string }> = {
  notifications: {
    title: "Notifications",
    benefit: "Get nudges you can answer from the lock screen.",
    denied: "Off. Turn on in iPhone Settings → Aucosto → Notifications.",
    action: "Turn on",
  },
  calendars: {
    title: "Phone calendars",
    benefit: "See every calendar on this phone (iCloud, Google, work) next to your plan.",
    denied: "Off. Allow full access in iPhone Settings → Aucosto → Calendars.",
    action: "Use phone calendars",
  },
  reminders: {
    title: "Add tasks with Siri",
    benefit: 'Say "add call the dentist to my Aucosto list" and it becomes a task. Only that list is read.',
    denied: "Off. Allow Reminders in iPhone Settings → Aucosto → Reminders.",
    action: "Turn on",
  },
  contacts: {
    title: "Contacts",
    benefit: "Bring the people from your phone into the Rolodex, so meetings land on the right person.",
    denied: "Off. Allow contacts in iPhone Settings → Aucosto → Contacts.",
    action: "Check contacts",
  },
  motion: {
    title: "Drives and walks",
    benefit: "Close a timer you forgot and log the drive. No location is read.",
    denied: "Off. Turn on Motion & Fitness in iPhone Settings → Aucosto.",
    action: "Allow",
  },
  places: {
    title: "Places",
    benefit: "Let timers start and stop when you arrive and leave.",
    denied: "Off. Set Location to Always in iPhone Settings → Aucosto.",
    action: "Allow",
  },
};

/** The state of one item, or null when there is nothing left to do for it. */
export function phoneSetupState(item: PhoneSetupItem, status: PhoneSetupStatus): PhoneSetupRowState | null {
  switch (item) {
    case "notifications":
      if (status.push === "notDetermined") return "ask";
      if (status.push === "denied") return "denied";
      return null;
    case "calendars":
      if (status.calendar === null) return null;
      if (status.calendar === "denied") return "denied";
      if (status.calendar === "fullAccess" && status.calendarsOn) return null;
      return "ask";
    case "reminders":
      if (status.reminders === "notDetermined") return "ask";
      if (status.reminders === "denied") return "denied";
      return null;
    case "contacts":
      if (status.contacts === null || status.contactsDone) return null;
      if (status.contacts === "denied") return "denied";
      return "ask";
    case "motion":
      if (status.motion === "notDetermined") return "ask";
      if (status.motion === "denied") return "denied";
      return null;
    case "places":
      if (status.places === null || status.places === "unavailable" || status.places === "always") return null;
      if (status.places === "denied") return "denied";
      return "ask";
  }
}

export function phoneSetupRow(item: PhoneSetupItem, status: PhoneSetupStatus): PhoneSetupRow | null {
  const state = phoneSetupState(item, status);
  if (!state) return null;
  const copy = COPY[item];
  return {
    item,
    state,
    title: copy.title,
    detail: state === "denied" ? copy.denied : copy.benefit,
    action: copy.action,
  };
}

/** The Today card's rows, in order, minus the ones put off with "Not now". */
export function phoneSetupRows(status: PhoneSetupStatus, dismissed: Iterable<string> = []): PhoneSetupRow[] {
  const skip = new Set(dismissed);
  return PHONE_SETUP_ITEMS.filter((item) => !skip.has(item))
    .map((item) => phoneSetupRow(item, status))
    .filter((row): row is PhoneSetupRow => row !== null);
}

/** "Places: Home, Office · timers start and stop by themselves" */
export function placesLine(names: string[]): string {
  if (names.length === 0) return "Places are on. Save one so timers start and stop by themselves.";
  return `Places: ${names.join(", ")} · timers start and stop by themselves`;
}
