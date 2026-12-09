import { TZDate } from "@date-fns/tz";
import { formatInNZT, toNZT } from "@/lib/timezone";
import { displayHours, totalShiftHours } from "@/lib/volunteer-hours";

/**
 * Pure aggregation for the volunteer "Everybody Eats, Served" video. The Prisma
 * side lives in `year-in-review.server.ts`; everything here works on plain rows
 * so it can be unit tested.
 */

const NZ_TIMEZONE = "Pacific/Auckland";

/** Only show "top X%" when it's something to celebrate. */
export const TOP_PERCENT_THRESHOLD = 25;

export type CompletedShift = {
  start: Date;
  end: Date;
  location: string | null;
  role: string;
};

export type Ranked = { name: string; count: number };

/** [start, end) of a calendar year in NZ time, as UTC instants. */
export function nzYearRange(year: number): { start: Date; end: Date } {
  return {
    start: new Date(new TZDate(year, 0, 1, NZ_TIMEZONE).getTime()),
    end: new Date(new TZDate(year + 1, 0, 1, NZ_TIMEZONE).getTime()),
  };
}

/** [start, end) of one NZ calendar day ("yyyy-MM-dd"), as UTC instants. */
export function nzDayRange(day: string): { start: Date; end: Date } {
  const [y, m, d] = day.split("-").map(Number);
  return {
    start: new Date(new TZDate(y, m - 1, d, NZ_TIMEZONE).getTime()),
    end: new Date(new TZDate(y, m - 1, d + 1, NZ_TIMEZONE).getTime()),
  };
}

/**
 * Identifies one service night: the NZ day a shift starts on plus its
 * restaurant. Matches how MealsServed keys its day reports.
 */
export function nightKey(date: Date, location: string | null): string {
  return `${formatInNZT(date, "yyyy-MM-dd")}|${location ?? ""}`;
}

/**
 * The NZ calendar day a {@link nightKey} is on: its month (0 = January)
 * and weekday (0 = Sunday).
 */
export function nightDay(key: string): { month: number; weekday: number } {
  const [y, m, d] = key.slice(0, key.indexOf("|")).split("-").map(Number);
  return { month: m - 1, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** Counts by name, busiest first, ties broken alphabetically. */
export function rankByCount(names: Iterable<string>): Ranked[] {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Index of the largest value; the earliest wins a tie. */
function indexOfMax(values: number[]): number {
  return values.reduce((best, v, i) => (v > values[best] ? i : best), 0);
}

export function summariseShifts(shifts: CompletedShift[]) {
  const sorted = [...shifts].sort(
    (a, b) => a.start.getTime() - b.start.getTime(),
  );
  const months = Array<number>(12).fill(0);
  const weekdays = Array<number>(7).fill(0);
  for (const shift of sorted) {
    const nz = toNZT(shift.start);
    months[nz.getMonth()]++;
    weekdays[nz.getDay()]++;
  }
  const favouriteWeekday = indexOfMax(weekdays);
  const first = sorted[0];

  return {
    completed: sorted.length,
    hours: displayHours(totalShiftHours(sorted)),
    nights: new Set(sorted.map((s) => nightKey(s.start, s.location))).size,
    first: first
      ? {
          date: first.start.toISOString(),
          location: first.location,
          role: first.role,
        }
      : null,
    months,
    busiestMonth: indexOfMax(months),
    favouriteWeekday,
    favouriteWeekdayCount: weekdays[favouriteWeekday],
    roles: rankByCount(sorted.map((s) => s.role)),
    locations: rankByCount(
      sorted.flatMap((s) => (s.location ? [s.location] : [])),
    ),
  };
}

/**
 * "Top X%" by completed shifts among everyone who volunteered this year.
 * Volunteers tied on the same count share the better rank. Returns null when
 * the volunteer sits outside {@link TOP_PERCENT_THRESHOLD}, so the video only
 * mentions it when it's worth celebrating.
 */
export function topPercent(mine: number, everyone: number[]): number | null {
  if (everyone.length === 0 || mine <= 0) return null;
  const ahead = everyone.filter((count) => count > mine).length;
  const percent = Math.max(1, Math.ceil(((ahead + 1) / everyone.length) * 100));
  return percent <= TOP_PERCENT_THRESHOLD ? percent : null;
}

/**
 * Friends ranked by how many of the volunteer's nights they also worked.
 * `coVolunteerNights` holds one entry per (other volunteer, night) pair.
 */
export function rankFriendsByNights<T extends { id: string }>(
  friends: T[],
  coVolunteerNights: { userId: string; night: string }[],
  limit = 3,
): (T & { nights: number })[] {
  const nightsByUser = new Map<string, Set<string>>();
  for (const { userId, night } of coVolunteerNights) {
    const nights = nightsByUser.get(userId) ?? new Set<string>();
    nights.add(night);
    nightsByUser.set(userId, nights);
  }
  return friends
    .map((friend) => ({
      ...friend,
      nights: nightsByUser.get(friend.id)?.size ?? 0,
    }))
    .filter((friend) => friend.nights > 0)
    .sort((a, b) => b.nights - a.nights)
    .slice(0, limit);
}

/** One shift another volunteer worked on one of the volunteer's nights. */
export type SharedShift = { userId: string; night: string; role: string };

/** How a regular's shared nights break down. */
export type SharedNights = {
  nights: number;
  /** Shared nights per month, January first. */
  months: number[];
  /** The weekday they most often shared, 0 = Sunday (NZ time). */
  weekday: number;
  /** The shift type they most often both worked on a shared night. */
  role: string | null;
  /** Shared nights they both worked {@link SharedNights.role}. */
  roleNights: number;
};

/**
 * The volunteer's regular crew: friends ranked by shared nights (see
 * {@link rankFriendsByNights}), each with when they shared them and the
 * shift type they most often worked side by side. `myRoles` maps each of
 * the volunteer's nights to the shift types they worked that night.
 */
export function describeRegulars<T extends { id: string }>(
  friends: T[],
  shared: SharedShift[],
  myRoles: Map<string, Set<string>>,
  limit = 3,
): (T & SharedNights)[] {
  return rankFriendsByNights(friends, shared, limit).map((friend) => {
    const rows = shared.filter((row) => row.userId === friend.id);
    const nights = [...new Set(rows.map((row) => row.night))];
    const months = Array<number>(12).fill(0);
    const weekdays = Array<number>(7).fill(0);
    for (const night of nights) {
      const { month, weekday } = nightDay(night);
      months[month]++;
      weekdays[weekday]++;
    }
    // The nights each shift type had both of them on it.
    const nightsByRole = new Map<string, Set<string>>();
    for (const row of rows) {
      if (!myRoles.get(row.night)?.has(row.role)) continue;
      const set = nightsByRole.get(row.role) ?? new Set<string>();
      nightsByRole.set(row.role, set.add(row.night));
    }
    const [top] = [...nightsByRole]
      .map(([name, set]) => ({ name, count: set.size }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return {
      ...friend,
      months,
      weekday: weekdays.indexOf(Math.max(...weekdays)),
      role: top?.name ?? null,
      roleNights: top?.count ?? 0,
    };
  });
}

/** First name for the greeting, falling back gracefully. */
export function greetingName(user: {
  firstName: string | null;
  name: string | null;
}): string {
  return user.firstName?.trim() || user.name?.trim().split(/\s+/)[0] || "there";
}

/**
 * Up to two initials ("MS" for Mere Smith) from the first and last names,
 * falling back to the full name's first and last words, or null with no
 * name at all.
 */
export function initialsOf(user: {
  firstName: string | null;
  lastName: string | null;
  name: string | null;
}): string | null {
  const words = [user.firstName, user.lastName]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part));
  const parts =
    words.length > 0 ? words : (user.name?.trim().split(/\s+/) ?? []);
  const named = parts.filter(Boolean);
  if (named.length === 0) return null;
  const first = named[0];
  const last = named.length > 1 ? named[named.length - 1] : "";
  return (Array.from(first)[0] + (Array.from(last)[0] ?? "")).toUpperCase();
}

/**
 * One volunteer's year in the shape twins are compared on. `months` is
 * January first; `weekdays` Sunday first (NZ time).
 */
export type VolunteerYearShape = {
  userId: string;
  shifts: number;
  roles: Map<string, number>;
  weekdays: number[];
  months: number[];
};

/** Cosine similarity of two count vectors; 0 when either is empty. */
function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return aa === 0 || bb === 0 ? 0 : dot / Math.sqrt(aa * bb);
}

function roleVectors(
  a: Map<string, number>,
  b: Map<string, number>,
): [number[], number[]] {
  const names = [...new Set([...a.keys(), ...b.keys()])];
  return [names.map((n) => a.get(n) ?? 0), names.map((n) => b.get(n) ?? 0)];
}

/** How much each part of a year counts towards a twin match. */
export const TWIN_WEIGHTS = {
  /** The mix of shift types they worked. */
  roles: 0.35,
  /** The nights of the week they came in. */
  weekdays: 0.25,
  /** The months they were busy. */
  months: 0.1,
  /** How big a year each of them put in. */
  volume: 0.3,
} as const;

export type TwinWeight = keyof typeof TWIN_WEIGHTS;

export type TwinWeights = Record<TwinWeight, number>;

/** The parts of a match, in the order they're weighed up and shown. */
export const TWIN_PARTS = [
  "roles",
  "weekdays",
  "months",
  "volume",
] as const satisfies readonly TwinWeight[];

/**
 * How close two shift counts are, 0 to 1, on a log scale: 12 shifts and 20
 * are close, 1 and 300 are not. A plain min/max ratio put every quiet year
 * the same tiny distance from a regular's, so volume never moved the score
 * and a single shift could win on habits alone.
 */
function volumeCloseness(a: number, b: number): number {
  // +2 so the first few shifts are still told apart: log(1) is 0.
  const lo = Math.log(Math.min(a, b) + 2);
  const hi = Math.log(Math.max(a, b) + 2);
  return lo / hi;
}

/**
 * Below this, two years are too far apart in size to be twins: roughly a
 * three to fourfold difference in shifts. Volunteers with no one in their
 * band still get the closest match going, so the scene never empties.
 */
export const TWIN_VOLUME_FLOOR = 0.6;

/**
 * What a match is scored on: how much each part counts, and how close two
 * years have to be in size to be twins at all. Admins can tune both at
 * /admin/year-in-review; {@link DEFAULT_TWIN_WEIGHTING} is what they start
 * from.
 */
export type TwinWeighting = {
  weights: TwinWeights;
  floor: number;
};

export const DEFAULT_TWIN_WEIGHTING: TwinWeighting = {
  weights: { ...TWIN_WEIGHTS },
  floor: TWIN_VOLUME_FLOOR,
};

/**
 * The weights as shares of their total, so a tuner can pull one of them
 * without having to keep all four adding up to 1. Negative weights count as
 * zero, and weights that are all zero fall back to the video's own, which
 * beats scoring every candidate the same.
 */
export function twinWeightShares(weights: TwinWeights): TwinWeights {
  const total = TWIN_PARTS.reduce(
    (sum, part) => sum + Math.max(0, weights[part]),
    0,
  );
  if (total <= 0) return { ...TWIN_WEIGHTS };
  return Object.fromEntries(
    TWIN_PARTS.map((part) => [part, Math.max(0, weights[part]) / total]),
  ) as TwinWeights;
}

/** Each part of a twin match, 0 to 1, before any weighting. */
export type TwinParts = Record<TwinWeight, number>;

/** Each part of a twin match, 0 to 1, before its weight. */
export type TwinScore = TwinParts & {
  /** The weighted total, 0 to 1. */
  total: number;
  /** False when the two years are too far apart in size (see the floor). */
  inBand: boolean;
};

/**
 * How alike two volunteers' years were, part by part: the mahi they did, the
 * nights of the week they came in, the months they were busy, and how big a
 * year each put in. Habits are compared as shares, not totals, so a quiet
 * year and a busy one with the same rhythm still match on rhythm; size is
 * its own part, so a regular twins with a regular.
 */
export function twinParts(
  a: VolunteerYearShape,
  b: VolunteerYearShape,
): TwinParts {
  return {
    roles: cosine(...roleVectors(a.roles, b.roles)),
    weekdays: cosine(a.weekdays, b.weekdays),
    months: cosine(a.months, b.months),
    volume: volumeCloseness(a.shifts, b.shifts),
  };
}

/**
 * Parts already worked out, weighed up. The parts never change with the
 * weighting, so a tuner can re-score a whole pool without comparing the
 * years again.
 */
export function scoreTwinParts(
  parts: TwinParts,
  weighting: TwinWeighting = DEFAULT_TWIN_WEIGHTING,
): TwinScore {
  const shares = twinWeightShares(weighting.weights);
  const total = TWIN_PARTS.reduce(
    (sum, part) => sum + shares[part] * parts[part],
    0,
  );
  return { ...parts, total, inBand: parts.volume >= weighting.floor };
}

/** How alike two volunteers' years were, as one weighted score. */
export function twinScore(
  a: VolunteerYearShape,
  b: VolunteerYearShape,
  weighting: TwinWeighting = DEFAULT_TWIN_WEIGHTING,
): TwinScore {
  return scoreTwinParts(twinParts(a, b), weighting);
}

/** The weighted total alone, 0 to 1. */
export function twinSimilarity(
  a: VolunteerYearShape,
  b: VolunteerYearShape,
  weighting: TwinWeighting = DEFAULT_TWIN_WEIGHTING,
): number {
  return twinScore(a, b, weighting).total;
}

export type RankedTwin<T> = {
  twin: T;
  score: TwinScore;
};

/** A candidate whose parts are already worked out, ready to be weighed up. */
export type PartScored = {
  userId: string;
  shifts: number;
  parts: TwinParts;
};

/**
 * Candidates whose parts are already worked out, best first, under any
 * weighting. Years too far apart in size rank below those in band however
 * well their habits line up, which is what keeps a regular off a one-shift
 * match. Ties go to the closer shift count, then the lower id, so the same
 * data always picks the same twin.
 */
export function rankByParts<T extends PartScored>(
  myShifts: number,
  candidates: T[],
  weighting: TwinWeighting = DEFAULT_TWIN_WEIGHTING,
): (T & { score: TwinScore })[] {
  return candidates
    .map((candidate) => ({
      ...candidate,
      score: scoreTwinParts(candidate.parts, weighting),
    }))
    .sort(
      (a, b) =>
        Number(b.score.inBand) - Number(a.score.inBand) ||
        // Rounded so float noise never decides a tie.
        Math.round(b.score.total * 1e6) - Math.round(a.score.total * 1e6) ||
        Math.abs(a.shifts - myShifts) - Math.abs(b.shifts - myShifts) ||
        a.userId.localeCompare(b.userId),
    );
}

/** Everyone who could be `me`'s twin, best first (see {@link rankByParts}). */
export function rankTwins<T extends VolunteerYearShape>(
  me: VolunteerYearShape,
  candidates: T[],
  weighting: TwinWeighting = DEFAULT_TWIN_WEIGHTING,
): RankedTwin<T>[] {
  return rankByParts(
    me.shifts,
    candidates
      .filter((c) => c.userId !== me.userId && c.shifts > 0)
      .map((twin) => ({
        userId: twin.userId,
        shifts: twin.shifts,
        parts: twinParts(me, twin),
        twin,
      })),
    weighting,
  ).map(({ twin, score }) => ({ twin, score }));
}

/**
 * The candidate whose year was most like `me`'s, or null when there's no one
 * to match.
 */
export function findTwin<T extends VolunteerYearShape>(
  me: VolunteerYearShape,
  candidates: T[],
): T | null {
  return rankTwins(me, candidates)[0]?.twin ?? null;
}

/** Completed shifts for one volunteer, restaurant, role, weekday and month. */
export type YearShapeRow = {
  userId: string;
  location: string | null;
  role: string;
  /** 0 = Sunday (NZ time). */
  weekday: number;
  /** 0 = January (NZ time). */
  month: number;
  shifts: number;
};

export type VolunteerYear = VolunteerYearShape & {
  /** Their most-worked restaurant, or null with no location on record. */
  home: string | null;
  topRole: string;
  favouriteWeekday: number;
  busiestMonth: number;
};

/** The key with the highest count; ties go alphabetically. */
function topOf(counts: Map<string, number>): string | null {
  const [top] = [...counts].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  return top?.[0] ?? null;
}

/** Folds grouped shift counts into one year per volunteer. */
export function volunteerYears(
  rows: YearShapeRow[],
): Map<string, VolunteerYear> {
  const shapes = new Map<
    string,
    VolunteerYearShape & { locations: Map<string, number> }
  >();
  for (const row of rows) {
    let shape = shapes.get(row.userId);
    if (!shape) {
      shape = {
        userId: row.userId,
        shifts: 0,
        roles: new Map(),
        weekdays: Array<number>(7).fill(0),
        months: Array<number>(12).fill(0),
        locations: new Map(),
      };
      shapes.set(row.userId, shape);
    }
    shape.shifts += row.shifts;
    shape.roles.set(row.role, (shape.roles.get(row.role) ?? 0) + row.shifts);
    shape.weekdays[row.weekday] += row.shifts;
    shape.months[row.month] += row.shifts;
    if (row.location) {
      shape.locations.set(
        row.location,
        (shape.locations.get(row.location) ?? 0) + row.shifts,
      );
    }
  }
  return new Map(
    [...shapes].map(([userId, { locations, ...shape }]) => [
      userId,
      {
        ...shape,
        home: topOf(locations),
        topRole: topOf(shape.roles) ?? "",
        favouriteWeekday: indexOfMax(shape.weekdays),
        busiestMonth: indexOfMax(shape.months),
      },
    ]),
  );
}
