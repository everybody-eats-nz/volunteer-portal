import { describe, it, expect } from "vitest";
import {
  MAX_CHART_DAYS,
  percent,
  summariseEngagement,
  type EngagementEvent,
} from "./year-in-review-engagement";

const at = (iso: string) => new Date(iso);

const event = (
  userId: string,
  kind: EngagementEvent["kind"],
  createdAt: string,
  platform: EngagementEvent["platform"] = "WEB",
): EngagementEvent => ({ userId, kind, platform, createdAt: at(createdAt) });

const people = [
  { userId: "a", shifts: 1 },
  { userId: "b", shifts: 3 },
  { userId: "c", shifts: 12 },
  { userId: "d", shifts: 40 },
];

// Midday 12 December NZ time.
const now = at("2026-12-12T00:00:00Z");

describe("summariseEngagement", () => {
  it("counts each person once at each step, however often they came back", () => {
    const result = summariseEngagement({
      year: 2026,
      people,
      now,
      events: [
        event("a", "OPENED", "2026-12-10T01:00:00Z"),
        event("a", "OPENED", "2026-12-11T01:00:00Z"),
        event("a", "PLAYED", "2026-12-10T01:01:00Z"),
        event("a", "PLAYED", "2026-12-11T01:01:00Z"),
        event("a", "FINISHED", "2026-12-10T01:03:00Z"),
        event("b", "OPENED", "2026-12-10T02:00:00Z"),
        event("b", "PLAYED", "2026-12-10T02:01:00Z"),
      ],
    });
    expect(result.reach).toEqual({
      opened: 2,
      played: 2,
      finished: 1,
      kept: 0,
    });
    expect(result.plays).toBe(3);
    expect(result.people).toBe(4);
  });

  it("counts someone further along at every step before it, even with a missed open", () => {
    const result = summariseEngagement({
      year: 2026,
      people,
      now,
      events: [event("c", "SHARED", "2026-12-10T03:00:00Z", "APP")],
    });
    expect(result.reach.opened).toBe(1);
    expect(result.reach.kept).toBe(1);
    expect(result.shared).toBe(1);
    expect(result.platforms).toEqual({ web: 0, app: 1, both: 0 });
  });

  it("counts people on both platforms in each, and once as both", () => {
    const result = summariseEngagement({
      year: 2026,
      people,
      now,
      events: [
        event("a", "OPENED", "2026-12-10T01:00:00Z", "WEB"),
        event("a", "OPENED", "2026-12-10T05:00:00Z", "APP"),
        event("b", "OPENED", "2026-12-10T01:00:00Z", "APP"),
      ],
    });
    expect(result.platforms).toEqual({ web: 1, app: 2, both: 1 });
  });

  it("puts first visits on their NZ day, with quiet days as zeros", () => {
    const result = summariseEngagement({
      year: 2026,
      people,
      now,
      events: [
        // 9 December 11:30pm in NZ.
        event("a", "OPENED", "2026-12-09T10:30:00Z"),
        // 10 December 11:30am NZ, still 9 December in UTC.
        event("b", "OPENED", "2026-12-09T22:30:00Z"),
        event("b", "DOWNLOADED", "2026-12-12T00:00:00Z"),
        // A second visit doesn't count again.
        event("a", "OPENED", "2026-12-12T00:00:00Z"),
      ],
    });
    expect(result.daily).toEqual([
      { date: "2026-12-09", opened: 1, kept: 0 },
      { date: "2026-12-10", opened: 1, kept: 0 },
      { date: "2026-12-11", opened: 0, kept: 0 },
      { date: "2026-12-12", opened: 0, kept: 1 },
    ]);
    expect(result.trackedSince).toBe("2026-12-09T10:30:00.000Z");
  });

  it("keeps the chart to the most recent days", () => {
    const result = summariseEngagement({
      year: 2026,
      people,
      now,
      events: [event("a", "OPENED", "2026-08-01T00:00:00Z")],
    });
    expect(result.daily).toHaveLength(MAX_CHART_DAYS);
    expect(result.daily.at(-1)?.date).toBe("2026-12-12");
  });

  it("splits people by how many shifts they did", () => {
    const result = summariseEngagement({
      year: 2026,
      people,
      now,
      events: [
        event("a", "OPENED", "2026-12-10T01:00:00Z"),
        event("d", "SHARED", "2026-12-10T01:00:00Z"),
      ],
    });
    expect(result.bands).toEqual([
      { label: "1 shift", people: 1, opened: 1, kept: 0 },
      { label: "2-4 shifts", people: 1, opened: 0, kept: 0 },
      { label: "5-9 shifts", people: 0, opened: 0, kept: 0 },
      { label: "10-24 shifts", people: 1, opened: 0, kept: 0 },
      { label: "25 or more", people: 1, opened: 1, kept: 1 },
    ]);
  });

  it("has nothing to chart before anyone opens theirs", () => {
    const result = summariseEngagement({ year: 2026, people, now, events: [] });
    expect(result.trackedSince).toBeNull();
    expect(result.daily).toEqual([]);
    expect(result.reach).toEqual({
      opened: 0,
      played: 0,
      finished: 0,
      kept: 0,
    });
  });
});

describe("percent", () => {
  it("rounds, and never divides by zero or passes 100", () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(5, 0)).toBe(0);
    expect(percent(5, 4)).toBe(100);
  });
});
