import { addDays, differenceInCalendarDays } from "date-fns";
import { formatInNZT } from "@/lib/timezone";

/**
 * How Everybody Eats, Served is landing: what volunteers do with their video,
 * worked out from the events in `YearInReviewEvent`. Pure, so the admin
 * numbers are tested without a database; the server side that records and
 * reads the events is lib/year-in-review-engagement.server.ts.
 */

export const ENGAGEMENT_KINDS = [
  "OPENED",
  "PLAYED",
  "FINISHED",
  "DOWNLOADED",
  "SHARED",
] as const;
export type EngagementKind = (typeof ENGAGEMENT_KINDS)[number];

/** Events a volunteer's own browser sends; the server records the rest. */
export const CLIENT_KINDS = [
  "PLAYED",
  "FINISHED",
  "DOWNLOADED",
  "SHARED",
] as const satisfies readonly EngagementKind[];
export type ClientKind = (typeof CLIENT_KINDS)[number];

export type EngagementPlatform = "WEB" | "APP";

export type EngagementEvent = {
  userId: string;
  kind: EngagementKind;
  platform: EngagementPlatform;
  createdAt: Date;
};

/**
 * How far each person got, widest first. Each step counts anyone who did it
 * or anything further along: someone who shared their video opened it, even
 * if that open was missed. So every step is no bigger than the one before.
 */
export const REACH_STEPS = ["opened", "played", "finished", "kept"] as const;
export type ReachStep = (typeof REACH_STEPS)[number];

const STEP_KINDS: Record<ReachStep, readonly EngagementKind[]> = {
  opened: ENGAGEMENT_KINDS,
  played: ["PLAYED", "FINISHED"],
  finished: ["FINISHED"],
  kept: ["DOWNLOADED", "SHARED"],
};

/** Groups people by how many shifts their year had. */
export const SHIFT_BANDS = [
  { label: "1 shift", min: 1, max: 1 },
  { label: "2-4 shifts", min: 2, max: 4 },
  { label: "5-9 shifts", min: 5, max: 9 },
  { label: "10-24 shifts", min: 10, max: 24 },
  { label: "25 or more", min: 25, max: Infinity },
] as const;

/** The longest run of days the daily chart shows, ending today. */
export const MAX_CHART_DAYS = 60;

export type EngagementDay = {
  /** NZ date, yyyy-MM-dd. */
  date: string;
  /** People who opened their video for the first time that day. */
  opened: number;
  /** People who first downloaded or shared it that day. */
  kept: number;
};

export type ServedEngagement = {
  year: number;
  /** Everyone with a video for the year. */
  people: number;
  /** When the first event was recorded, or null before any. */
  trackedSince: string | null;
  /** Unique people at each step. */
  reach: Record<ReachStep, number>;
  /** Unique people who opened theirs on each platform; `both` is in each. */
  platforms: { web: number; app: number; both: number };
  /** Every time the video was started, rewatches included. */
  plays: number;
  /** Unique people who downloaded it (web) and who shared it (web or app). */
  downloaded: number;
  shared: number;
  daily: EngagementDay[];
  bands: {
    label: string;
    people: number;
    opened: number;
    kept: number;
  }[];
};

const nzDate = (date: Date) => formatInNZT(date, "yyyy-MM-dd");

/** The share of `total`, as a whole percentage, never over 100. */
export function percent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.round((part / total) * 100));
}

export function summariseEngagement({
  year,
  people,
  events,
  now = new Date(),
}: {
  year: number;
  /** Everyone with a video for the year, and how many shifts they did. */
  people: { userId: string; shifts: number }[];
  events: EngagementEvent[];
  now?: Date;
}): ServedEngagement {
  const sorted = [...events].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );

  // The first time each person reached each step.
  const firstAt = Object.fromEntries(
    REACH_STEPS.map((step) => [step, new Map<string, Date>()]),
  ) as Record<ReachStep, Map<string, Date>>;
  const platformsBy = new Map<string, Set<EngagementPlatform>>();
  const downloaded = new Set<string>();
  const shared = new Set<string>();
  let plays = 0;

  for (const event of sorted) {
    for (const step of REACH_STEPS) {
      if (
        STEP_KINDS[step].includes(event.kind) &&
        !firstAt[step].has(event.userId)
      ) {
        firstAt[step].set(event.userId, event.createdAt);
      }
    }
    const platforms = platformsBy.get(event.userId) ?? new Set();
    platforms.add(event.platform);
    platformsBy.set(event.userId, platforms);
    if (event.kind === "PLAYED") plays += 1;
    if (event.kind === "DOWNLOADED") downloaded.add(event.userId);
    if (event.kind === "SHARED") shared.add(event.userId);
  }

  const platforms = { web: 0, app: 0, both: 0 };
  for (const set of platformsBy.values()) {
    if (set.has("WEB")) platforms.web += 1;
    if (set.has("APP")) platforms.app += 1;
    if (set.size > 1) platforms.both += 1;
  }

  return {
    year,
    people: people.length,
    trackedSince: sorted[0]?.createdAt.toISOString() ?? null,
    reach: Object.fromEntries(
      REACH_STEPS.map((step) => [step, firstAt[step].size]),
    ) as Record<ReachStep, number>,
    platforms,
    plays,
    downloaded: downloaded.size,
    shared: shared.size,
    daily: dailyFirsts(firstAt.opened, firstAt.kept, now),
    bands: SHIFT_BANDS.map((band) => {
      const inBand = people.filter(
        (p) => p.shifts >= band.min && p.shifts <= band.max,
      );
      return {
        label: band.label,
        people: inBand.length,
        opened: inBand.filter((p) => firstAt.opened.has(p.userId)).length,
        kept: inBand.filter((p) => firstAt.kept.has(p.userId)).length,
      };
    }),
  };
}

/**
 * One row per NZ day from the first open to today (at most the last
 * {@link MAX_CHART_DAYS}), with days nobody came in as zeros so the chart's
 * gaps are real.
 */
function dailyFirsts(
  opened: Map<string, Date>,
  kept: Map<string, Date>,
  now: Date,
): EngagementDay[] {
  if (opened.size === 0) return [];
  const tally = (firsts: Map<string, Date>) => {
    const byDay = new Map<string, number>();
    for (const at of firsts.values()) {
      const day = nzDate(at);
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
    }
    return byDay;
  };
  const openedByDay = tally(opened);
  const keptByDay = tally(kept);

  // Calendar days counted on NZ dates, stepped at noon UTC so a daylight
  // saving change never skips or repeats a day.
  const asDay = (date: string) => new Date(`${date}T12:00:00Z`);
  const first = [...openedByDay.keys()].sort()[0];
  const today = nzDate(now);
  const span = differenceInCalendarDays(asDay(today), asDay(first)) + 1;
  const days = Math.min(Math.max(span, 1), MAX_CHART_DAYS);
  const start = addDays(asDay(today), 1 - days);

  return Array.from({ length: days }, (_, i) => {
    const date = addDays(start, i).toISOString().slice(0, 10);
    return {
      date,
      opened: openedByDay.get(date) ?? 0,
      kept: keptByDay.get(date) ?? 0,
    };
  });
}
