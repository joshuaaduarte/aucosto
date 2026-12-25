import { describe, expect, it } from "vitest";
import { dropFeedTwins } from "@/lib/calendar-twins";

const item = (id: string, title: string, sourceTool: string | null = "feed", hour = 0) => ({
  id,
  title,
  sourceTool,
  allDay: true,
  startsAt: new Date(2026, 11, 25, hour),
  endsAt: new Date(2026, 11, 25, 23, 59),
});

describe("dropFeedTwins", () => {
  it("shows an event from two connected calendars once, whatever the apostrophe", () => {
    const got = dropFeedTwins([item("a", "New Year's Eve"), item("b", "New Year\u2019s Eve"), item("c", "Kwanzaa")]);
    expect(got.map((i) => i.id)).toEqual(["a", "c"]);
  });
  it("keeps your own blocks and events at another time", () => {
    const got = dropFeedTwins([item("a", "Gym"), item("b", "Gym", null), item("c", "Gym", null), item("d", "Gym", "feed", 5)]);
    expect(got).toHaveLength(4);
  });
});
