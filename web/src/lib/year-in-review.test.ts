import { describe, expect, it } from "vitest";
import {
  describeRegulars,
  findTwin,
  greetingName,
  initialsOf,
  nightDay,
  nightKey,
  nzDayRange,
  nzYearRange,
  rankByCount,
  rankByParts,
  rankFriendsByNights,
  rankTwins,
  summariseShifts,
  topPercent,
  TWIN_WEIGHTS,
  twinParts,
  twinScore,
  twinSimilarity,
  twinWeightShares,
  type VolunteerYearShape,
  volunteerYears,
} from "@/lib/year-in-review";

/** A shift starting at the given NZ wall-clock time (NZDT, UTC+13 in Jan). */
const shift = (
  utcStart: string,
  hours: number,
  location: string | null,
  role: string,
) => {
  const start = new Date(utcStart);
  return {
    start,
    end: new Date(start.getTime() + hours * 3_600_000),
    location,
    role,
  };
};

describe("nzYearRange", () => {
  it("spans NZ midnight to NZ midnight", () => {
    const { start, end } = nzYearRange(2026);
    expect(start.toISOString()).toBe("2025-12-31T11:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-31T11:00:00.000Z");
  });
});

describe("nzDayRange", () => {
  it("covers one NZ day, across a DST change", () => {
    // NZ daylight saving ends on Sunday 5 April 2026.
    const { start, end } = nzDayRange("2026-04-05");
    expect(start.toISOString()).toBe("2026-04-04T11:00:00.000Z");
    expect(end.toISOString()).toBe("2026-04-05T12:00:00.000Z");
  });
});

describe("nightKey", () => {
  it("keys by the NZ day, not the UTC day", () => {
    // 10:30am UTC on 6 Feb is 11:30pm NZ on 6 Feb; 11:30am UTC is 7 Feb NZ.
    expect(nightKey(new Date("2026-02-06T10:30:00Z"), "Wellington")).toBe(
      "2026-02-06|Wellington",
    );
    expect(nightKey(new Date("2026-02-06T11:30:00Z"), "Wellington")).toBe(
      "2026-02-07|Wellington",
    );
  });
});

describe("nightDay", () => {
  it("reads the NZ day back out of a night key", () => {
    // 11:30 UTC on Friday 2 Jan is 00:30 on Saturday 3 Jan in NZ (NZDT).
    const key = nightKey(new Date("2026-01-02T11:30:00Z"), "Onehunga");
    expect(nightDay(key)).toEqual({ month: 0, weekday: 6 });
  });

  it("copes with a night with no restaurant", () => {
    expect(nightDay(nightKey(new Date("2026-07-15T06:00:00Z"), null))).toEqual({
      month: 6,
      weekday: 3,
    });
  });
});

describe("rankByCount", () => {
  it("sorts busiest first, then alphabetically", () => {
    expect(rankByCount(["b", "a", "c", "c", "a"])).toEqual([
      { name: "a", count: 2 },
      { name: "c", count: 2 },
      { name: "b", count: 1 },
    ]);
  });
});

describe("summariseShifts", () => {
  const shifts = [
    // Fri 6 Feb 2026, 5:30pm NZ
    shift("2026-02-06T04:30:00Z", 3.5, "Wellington", "Kitchen Prep"),
    // Fri 13 Feb 2026, 5:30pm NZ, two shifts on the same night
    shift("2026-02-13T04:30:00Z", 3, "Wellington", "Dishwasher"),
    shift("2026-02-13T07:30:00Z", 2, "Wellington", "Kitchen Prep"),
    // Tue 3 Mar 2026, 5pm NZ
    shift("2026-03-03T04:00:00Z", 3, "Onehunga", "Kitchen Prep"),
  ];

  it("counts shifts, distinct nights and hours", () => {
    const summary = summariseShifts(shifts);
    expect(summary.completed).toBe(4);
    expect(summary.nights).toBe(3);
    // 11.5 hours, rounded down for display
    expect(summary.hours).toBe(11);
  });

  it("finds the first shift regardless of input order", () => {
    const summary = summariseShifts([...shifts].reverse());
    expect(summary.first).toEqual({
      date: "2026-02-06T04:30:00.000Z",
      location: "Wellington",
      role: "Kitchen Prep",
    });
  });

  it("buckets months and weekdays in NZ time", () => {
    const summary = summariseShifts(shifts);
    expect(summary.months.slice(0, 4)).toEqual([0, 3, 1, 0]);
    expect(summary.busiestMonth).toBe(1);
    expect(summary.favouriteWeekday).toBe(5);
    expect(summary.favouriteWeekdayCount).toBe(3);
  });

  it("ranks roles and locations", () => {
    const summary = summariseShifts(shifts);
    expect(summary.roles[0]).toEqual({ name: "Kitchen Prep", count: 3 });
    expect(summary.locations).toEqual([
      { name: "Wellington", count: 3 },
      { name: "Onehunga", count: 1 },
    ]);
  });

  it("leaves shifts without a location out of the location ranking", () => {
    const summary = summariseShifts([
      shift("2026-02-06T04:30:00Z", 3, null, "Media Role"),
    ]);
    expect(summary.locations).toEqual([]);
  });
});

describe("topPercent", () => {
  const everyone = Array.from({ length: 100 }, (_, i) => i + 1);

  it("puts the busiest volunteer in the top 1%", () => {
    expect(topPercent(100, everyone)).toBe(1);
  });

  it("gives tied volunteers the better rank", () => {
    expect(topPercent(10, [10, 10, 10, 1])).toBe(25);
  });

  it("stays quiet outside the top quarter", () => {
    expect(topPercent(76, everyone)).toBe(25);
    expect(topPercent(75, everyone)).toBeNull();
  });

  it("handles nobody volunteering", () => {
    expect(topPercent(0, [])).toBeNull();
  });
});

describe("rankFriendsByNights", () => {
  it("ranks friends by distinct shared nights", () => {
    const friends = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const ranked = rankFriendsByNights(friends, [
      { userId: "a", night: "n1" },
      { userId: "b", night: "n1" },
      { userId: "b", night: "n2" },
      // Two shifts on the same night count once
      { userId: "b", night: "n2" },
      { userId: "stranger", night: "n1" },
    ]);
    expect(ranked).toEqual([
      { id: "b", nights: 2 },
      { id: "a", nights: 1 },
    ]);
  });
});

describe("greetingName", () => {
  it("prefers the first name", () => {
    expect(greetingName({ firstName: " Mere ", name: "Mere Smith" })).toBe(
      "Mere",
    );
  });

  it("falls back to the first word of the full name", () => {
    expect(greetingName({ firstName: null, name: "Sam Taylor" })).toBe("Sam");
  });

  it("falls back to a friendly default", () => {
    expect(greetingName({ firstName: "", name: null })).toBe("there");
  });
});

describe("initialsOf", () => {
  it("takes the first and last names' first letters", () => {
    expect(
      initialsOf({ firstName: "mere", lastName: " Smith ", name: null }),
    ).toBe("MS");
  });

  it("falls back to the full name's first and last words", () => {
    expect(
      initialsOf({ firstName: null, lastName: "", name: "Aroha Te Rangi" }),
    ).toBe("AR");
  });

  it("gives one initial for a single name, and null for none", () => {
    expect(initialsOf({ firstName: "Āio", lastName: null, name: null })).toBe(
      "Ā",
    );
    expect(initialsOf({ firstName: " ", lastName: null, name: null })).toBe(
      null,
    );
  });
});

/** A year of `shifts` shifts, all in one role, weekday and month. */
const year = (
  userId: string,
  shifts: number,
  role: string,
  weekday: number,
  month = 5,
): VolunteerYearShape => {
  const weekdays = Array<number>(7).fill(0);
  const months = Array<number>(12).fill(0);
  weekdays[weekday] = shifts;
  months[month] = shifts;
  return { userId, shifts, roles: new Map([[role, shifts]]), weekdays, months };
};

describe("twinSimilarity", () => {
  it("scores identical years 1", () => {
    const a = year("a", 10, "Kitchen Prep", 4);
    expect(twinSimilarity(a, { ...a, userId: "b" })).toBeCloseTo(1);
  });

  it("weighs the mahi above the night of the week", () => {
    const me = year("me", 10, "Kitchen Prep", 4);
    const sameRole = year("r", 10, "Kitchen Prep", 1);
    const sameNight = year("n", 10, "Dishwasher", 4);
    expect(twinSimilarity(me, sameRole)).toBeGreaterThan(
      twinSimilarity(me, sameNight),
    );
  });

  it("compares habits as shares, not totals", () => {
    const me = year("me", 4, "Kitchen Prep", 4);
    const regular = year("r", 40, "Kitchen Prep", 4);
    const score = twinScore(me, regular);
    // Same role, night and month, whatever the totals.
    expect(score.roles).toBeCloseTo(1);
    expect(score.weekdays).toBeCloseTo(1);
    expect(score.months).toBeCloseTo(1);
    // The size of the year is the only thing docked, and it's enough to put
    // them out of band: ten times the shifts isn't a twin.
    expect(score.volume).toBeLessThan(0.6);
    expect(score.inBand).toBe(false);
  });

  it("rates a comparable year above a single shift on the same habits", () => {
    const regular = year("me", 200, "Kitchen Prep", 4);
    const oneShift = year("one", 1, "Kitchen Prep", 4);
    const otherRegular = year("reg", 150, "Kitchen Prep", 4);
    expect(twinSimilarity(regular, otherRegular)).toBeGreaterThan(
      twinSimilarity(regular, oneShift),
    );
  });

  it("can't rank a single shift down on the total alone", () => {
    // One shift lines up perfectly with a regular's top role, night and
    // month, so habits score 1 and the total stays high however little
    // volume counts. Keeping a regular off that match is the band's job
    // (see rankTwins), not the weights'.
    const regular = year("me", 200, "Kitchen Prep", 4);
    const oneShift = year("one", 1, "Kitchen Prep", 4);
    const differentNight = year("reg", 150, "Kitchen Prep", 2);
    expect(twinSimilarity(regular, oneShift)).toBeGreaterThan(
      twinSimilarity(regular, differentNight),
    );
    expect(twinScore(regular, oneShift).inBand).toBe(false);
    expect(twinScore(regular, differentNight).inBand).toBe(true);
  });

  it("counts shift volume on a log scale, so quiet years still differ", () => {
    const one = year("a", 1, "Kitchen Prep", 4);
    const few = year("b", 4, "Kitchen Prep", 4);
    const some = year("c", 12, "Kitchen Prep", 4);
    expect(twinScore(one, few).inBand).toBe(true);
    expect(twinScore(one, some).inBand).toBe(false);
  });
});

describe("twinWeightShares", () => {
  it("reads the four weights as shares of their total", () => {
    const shares = twinWeightShares({
      roles: 1,
      weekdays: 1,
      months: 1,
      volume: 1,
    });
    expect(shares.roles).toBeCloseTo(0.25);
    expect(Object.values(shares).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it("keeps the video's own weighting when nothing counts", () => {
    expect(
      twinWeightShares({ roles: 0, weekdays: 0, months: 0, volume: -1 }),
    ).toEqual({ ...TWIN_WEIGHTS });
  });
});

describe("a tuned weighting", () => {
  const me = year("me", 90, "Dishwasher", 2);
  // The same habits as a volunteer who came in half as often.
  const sameSize = year("same-size", 94, "Dishwasher", 2, 5);
  const quieter = year("quieter", 50, "Dishwasher", 2, 5);

  it("picks the closest year in size when size is all that counts", () => {
    const sizeOnly = {
      weights: { roles: 0, weekdays: 0, months: 0, volume: 1 },
      floor: 0.6,
    };
    expect(rankTwins(me, [quieter, sameSize], sizeOnly)[0].twin.userId).toBe(
      "same-size",
    );
  });

  it("moves where the band ends", () => {
    const parts = twinParts(me, quieter);
    expect(
      rankByParts(me.shifts, [{ ...quieter, parts }], {
        weights: TWIN_WEIGHTS,
        floor: parts.volume + 0.01,
      })[0].score.inBand,
    ).toBe(false);
    expect(
      rankByParts(me.shifts, [{ ...quieter, parts }], {
        weights: TWIN_WEIGHTS,
        floor: parts.volume - 0.01,
      })[0].score.inBand,
    ).toBe(true);
  });

  it("scores the same parts whatever the weighting", () => {
    const loose = { roles: 0.1, weekdays: 0.1, months: 0.1, volume: 0.7 };
    const a = twinScore(me, quieter);
    const b = twinScore(me, quieter, { weights: loose, floor: 0.6 });
    expect(b.roles).toBe(a.roles);
    expect(b.volume).toBe(a.volume);
    expect(b.total).not.toBeCloseTo(a.total);
  });
});

describe("ranking from the scores the admin page is sent", () => {
  // The page re-ranks the pool itself from part scores rounded to six
  // decimal places (`round` in year-in-review.server.ts). Ranking those
  // has to land where ranking the full-precision parts does, or the page
  // would name a twin the video doesn't use.
  const round = (value: number) => Math.round(value * 1e6) / 1e6;

  const pool = Array.from({ length: 60 }, (_, i) =>
    year(`v${i}`, 1 + ((i * 7) % 40), i % 2 ? "Dishwasher" : "Kitchen Prep", i % 7, i % 12),
  );
  const me = year("me", 23, "Dishwasher", 2, 5);

  it("lands on the same order as the full-precision parts", () => {
    const full = rankTwins(me, pool);
    const sent = rankByParts(
      me.shifts,
      full.map((r) => ({
        userId: r.twin.userId,
        shifts: r.twin.shifts,
        parts: {
          roles: round(r.score.roles),
          weekdays: round(r.score.weekdays),
          months: round(r.score.months),
          volume: round(r.score.volume),
        },
      })),
    );
    expect(sent.map((r) => r.userId)).toEqual(
      full.map((r) => r.twin.userId),
    );
  });

  it("keeps the same order under a weighting the admin is trying", () => {
    const tuned = {
      weights: { roles: 0.05, weekdays: 0.6, months: 0.3, volume: 0.05 },
      floor: 0.4,
    };
    const full = rankTwins(me, pool, tuned);
    const sent = rankByParts(
      me.shifts,
      full.map((r) => ({
        userId: r.twin.userId,
        shifts: r.twin.shifts,
        parts: {
          roles: round(r.score.roles),
          weekdays: round(r.score.weekdays),
          months: round(r.score.months),
          volume: round(r.score.volume),
        },
      })),
      tuned,
    );
    expect(sent.map((r) => r.userId)).toEqual(
      full.map((r) => r.twin.userId),
    );
  });
});

describe("findTwin", () => {
  const me = year("me", 10, "Kitchen Prep", 4);

  it("picks the most similar volunteer", () => {
    const twin = findTwin(me, [
      year("a", 10, "Dishwasher", 2),
      year("b", 9, "Kitchen Prep", 4),
      year("c", 12, "Front of House", 4),
    ]);
    expect(twin?.userId).toBe("b");
  });

  it("won't twin a regular with someone who came once", () => {
    const regular = year("me", 200, "Kitchen Prep", 4);
    const twin = findTwin(regular, [
      // An exact match on habits, but a year nothing like it.
      year("one", 1, "Kitchen Prep", 4),
      year("reg", 120, "Dishwasher", 2, 8),
    ]);
    expect(twin?.userId).toBe("reg");
  });

  it("falls back to the closest match when no one is in their band", () => {
    const regular = year("me", 200, "Kitchen Prep", 4);
    const twin = findTwin(regular, [
      year("far", 2, "Dishwasher", 1, 0),
      year("near", 30, "Kitchen Prep", 4),
    ]);
    expect(twin?.userId).toBe("near");
  });

  it("settles an exact tie on the id, so a video never changes twin", () => {
    const tied = [
      year("z", 10, "Dishwasher", 4, 1),
      year("x", 10, "Dishwasher", 4, 1),
      year("y", 10, "Dishwasher", 4, 1),
    ];
    expect(findTwin(me, tied)?.userId).toBe("x");
    expect(findTwin(me, [...tied].reverse())?.userId).toBe("x");
  });

  it("never picks the volunteer themselves, and may find no one", () => {
    expect(findTwin(me, [me])).toBeNull();
    expect(findTwin(me, [])).toBeNull();
  });
});

describe("rankTwins", () => {
  it("ranks everyone in band ahead of everyone out of it", () => {
    const me = year("me", 40, "Kitchen Prep", 4);
    const ranked = rankTwins(me, [
      year("perfect-but-tiny", 1, "Kitchen Prep", 4),
      year("in-band", 25, "Dishwasher", 1, 0),
    ]);
    expect(ranked.map((r) => r.twin.userId)).toEqual([
      "in-band",
      "perfect-but-tiny",
    ]);
    // The tiny year still scores higher on habits; the band is what decides.
    expect(ranked[1].score.total).toBeGreaterThan(ranked[0].score.total);
  });

  it("gives each part of the score, for tuning", () => {
    const me = year("me", 10, "Kitchen Prep", 4);
    const [first] = rankTwins(me, [year("b", 10, "Kitchen Prep", 4)]);
    expect(first.score).toMatchObject({
      roles: 1,
      weekdays: 1,
      months: 1,
      volume: 1,
      inBand: true,
    });
    expect(first.score.total).toBeCloseTo(1);
  });

  it("leaves out the volunteer and anyone with no shifts", () => {
    const me = year("me", 10, "Kitchen Prep", 4);
    expect(rankTwins(me, [me, year("none", 0, "Kitchen Prep", 4)])).toEqual([]);
  });
});

describe("volunteerYears", () => {
  it("folds grouped counts into each volunteer's year", () => {
    const years = volunteerYears([
      {
        userId: "a",
        location: "Onehunga",
        role: "Kitchen Prep",
        weekday: 4,
        month: 2,
        shifts: 3,
      },
      {
        userId: "a",
        location: "Glen Innes",
        role: "Dishwasher",
        weekday: 5,
        month: 2,
        shifts: 1,
      },
      {
        userId: "a",
        location: "Onehunga",
        role: "Dishwasher",
        weekday: 4,
        month: 6,
        shifts: 1,
      },
      {
        userId: "b",
        location: null,
        role: "Front of House",
        weekday: 0,
        month: 0,
        shifts: 2,
      },
    ]);
    const a = years.get("a")!;
    expect(a.shifts).toBe(5);
    expect(a.home).toBe("Onehunga");
    expect(a.topRole).toBe("Kitchen Prep");
    expect(a.favouriteWeekday).toBe(4);
    expect(a.busiestMonth).toBe(2);
    expect(a.roles.get("Dishwasher")).toBe(2);
    expect(years.get("b")!.home).toBeNull();
  });
});

describe("describeRegulars", () => {
  it("breaks each regular's shared nights down", () => {
    // 2026-03-05 and 2026-03-12 are Thursdays, 2026-07-04 a Saturday.
    const myRoles = new Map([
      ["2026-03-05|Wellington", new Set(["Kitchen Prep"])],
      ["2026-03-12|Wellington", new Set(["Kitchen Prep", "Dishwasher"])],
      ["2026-07-04|Wellington", new Set(["FOH"])],
    ]);
    const [mere] = describeRegulars(
      [{ id: "mere" }],
      [
        {
          userId: "mere",
          night: "2026-03-05|Wellington",
          role: "Kitchen Prep",
        },
        {
          userId: "mere",
          night: "2026-03-12|Wellington",
          role: "Kitchen Prep",
        },
        // A second shift the same night counts the night once
        { userId: "mere", night: "2026-03-12|Wellington", role: "Dishwasher" },
        {
          userId: "mere",
          night: "2026-07-04|Wellington",
          role: "Kitchen Prep",
        },
      ],
      myRoles,
    );
    expect(mere.nights).toBe(3);
    expect(mere.months[2]).toBe(2);
    expect(mere.months[6]).toBe(1);
    expect(mere.weekday).toBe(4);
    expect(mere.role).toBe("Kitchen Prep");
    expect(mere.roleNights).toBe(2);
  });

  it("has no shared role when they never worked the same one", () => {
    const [sam] = describeRegulars(
      [{ id: "sam" }],
      [{ userId: "sam", night: "2026-03-05|Wellington", role: "FOH" }],
      new Map([["2026-03-05|Wellington", new Set(["Kitchen Prep"])]]),
    );
    expect(sam.role).toBeNull();
    expect(sam.roleNights).toBe(0);
  });
});
