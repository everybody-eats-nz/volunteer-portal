import { prisma } from "@/lib/prisma";
import { checkAndUnlockAchievements } from "@/lib/achievements";
import { FOOD_SAVED_KG_PER_MEAL } from "@/lib/impact-stats";
import { SERVICE_NIGHTS_ONLY, peopleServed } from "@/lib/day-reports";
import { toNZT } from "@/lib/timezone";
import { getTwinWeighting } from "@/lib/year-in-review-settings";
import {
  DEFAULT_TWIN_WEIGHTING,
  describeRegulars,
  rankTwins,
  initialsOf,
  greetingName,
  nightKey,
  nzDayRange,
  nzYearRange,
  summariseShifts,
  topPercent,
  volunteerYears,
  type CompletedShift,
  type RankedTwin,
  type TwinScore,
  type TwinWeighting,
  type SharedShift,
  type VolunteerYear,
  type YearShapeRow,
} from "@/lib/year-in-review";
import type { YearInReviewProps } from "@/remotion/year-in-review/schema";

/** Friends made this year shown on the crew scene; the rest are counted. */
const MAX_NEW_FRIEND_FACES = 5;

/**
 * What counts towards a video: a CONFIRMED signup on a shift that started in
 * the year and has finished. The admin twin view reads shifts through the
 * same filter, so it always explains the twin the video actually picked.
 */
const completedInYear = (range: { start: Date; end: Date }, now: Date) => ({
  status: "CONFIRMED" as const,
  shift: { start: { gte: range.start, lt: range.end }, end: { lt: now } },
});

const COMPLETED_SHIFT_SELECT = {
  shift: {
    select: {
      start: true,
      end: true,
      location: true,
      shiftType: { select: { name: true } },
    },
  },
} as const;

const toCompletedShifts = (
  signups: {
    shift: {
      start: Date;
      end: Date;
      location: string | null;
      shiftType: { name: string };
    };
  }[],
): CompletedShift[] =>
  signups.map(({ shift }) => ({
    start: shift.start,
    end: shift.end,
    location: shift.location,
    role: shift.shiftType.name,
  }));

/** Their restaurant for the year: the one they worked most. */
const homeRestaurant = (shifts: CompletedShift[]): string | null =>
  summariseShifts(shifts).locations[0]?.name ?? null;

/**
 * Builds the input props for one volunteer's "Everybody Eats, Served" video.
 *
 * A shift counts once it's CONFIRMED and finished, the same basis as the
 * portal's hours and achievements, so a year still in progress covers the
 * year so far. Returns null when the volunteer has no completed shifts that
 * year: there's no story to tell.
 */
export async function getVolunteerYearInReview(
  userId: string,
  year: number,
  now: Date = new Date(),
): Promise<YearInReviewProps | null> {
  const range = nzYearRange(year);
  // Achievements only unlock when evaluated, so catch up before reading them.
  await checkAndUnlockAchievements(userId);
  const completed = completedInYear(range, now);

  const [user, signups] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, name: true, profilePhotoUrl: true },
    }),
    prisma.signup.findMany({
      where: { userId, ...completed },
      select: COMPLETED_SHIFT_SELECT,
    }),
  ]);
  if (!user || signups.length === 0) return null;

  const shifts = toCompletedShifts(signups);
  const summary = summariseShifts(shifts);
  const myRoles = new Map<string, Set<string>>();
  for (const s of shifts) {
    const night = nightKey(s.start, s.location);
    myRoles.set(night, (myRoles.get(night) ?? new Set()).add(s.role));
  }
  const myNights = new Set(myRoles.keys());
  const myLocations = summary.locations.map((l) => l.name);

  const [
    dayReports,
    coVolunteerNights,
    friendships,
    achievements,
    shiftCountsByVolunteer,
    organisationYear,
    twin,
  ] = await Promise.all([
    prisma.mealsServed.findMany({
      where: {
        date: { gte: range.start, lt: range.end },
        location: { in: myLocations },
      },
      select: {
        date: true,
        location: true,
        reportType: true,
        mealsServed: true,
        activities: { select: { pax: true } },
      },
    }),
    getCoVolunteerNights(userId, myNights),
    prisma.friendship.findMany({
      where: {
        status: "ACCEPTED",
        OR: [{ userId }, { friendId: userId }],
      },
      select: {
        createdAt: true,
        user: {
          select: {
            id: true,
            firstName: true,
            name: true,
            profilePhotoUrl: true,
            friendVisibility: true,
          },
        },
        friend: {
          select: {
            id: true,
            firstName: true,
            name: true,
            profilePhotoUrl: true,
            friendVisibility: true,
          },
        },
      },
    }),
    prisma.userAchievement.findMany({
      where: {
        userId,
        unlockedAt: { gte: range.start, lt: range.end },
        achievement: { isActive: true },
      },
      orderBy: { unlockedAt: "asc" },
      select: {
        achievement: {
          select: { name: true, icon: true, description: true },
        },
      },
    }),
    prisma.signup.groupBy({
      by: ["userId"],
      where: completed,
      _count: { _all: true },
    }),
    getOrganisationYear(range, now),
    getTwin(userId, shifts, homeRestaurant(shifts), range, now),
  ]);

  const mealsServed = dayReports
    .filter((r) => myNights.has(nightKey(r.date, r.location)))
    .reduce((sum, r) => sum + peopleServed(r), 0);

  // Everyone who became a friend this year, in the order they were made.
  // A friendship is stored once each way round, so keep each friend once.
  // The count names no one, so private friends count too; only friends who
  // share their activity are shown.
  const madeThisYear = [
    ...new Map(
      friendships
        .filter((f) => f.createdAt >= range.start && f.createdAt < range.end)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((f) => (f.user.id === userId ? f.friend : f.user))
        // A Map keeps the first time it sees each friend, the earliest.
        .map((f) => [f.id, f] as const),
    ).values(),
  ];
  const newFriends = madeThisYear.length;
  const newFriendFaces = madeThisYear
    .filter((f) => f.friendVisibility !== "PRIVATE")
    .slice(0, MAX_NEW_FRIEND_FACES)
    .map((f) => ({ name: greetingName(f), photoUrl: f.profilePhotoUrl }));

  // Friends who keep their shift activity private stay out of the video.
  const friends = new Map(
    friendships
      .map((f) => (f.user.id === userId ? f.friend : f.user))
      .filter((f) => f.friendVisibility !== "PRIVATE")
      .map((f) => [f.id, f]),
  );

  return {
    year,
    firstName: greetingName(user),
    photoUrl: user.profilePhotoUrl,
    shifts: {
      completed: summary.completed,
      hours: summary.hours,
      nights: summary.nights,
    },
    impact: {
      mealsServed,
      foodSavedKg: Math.round(mealsServed * FOOD_SAVED_KG_PER_MEAL),
    },
    rhythm: {
      months: summary.months,
      busiestMonth: summary.busiestMonth,
      favouriteWeekday: summary.favouriteWeekday,
      favouriteWeekdayCount: summary.favouriteWeekdayCount,
    },
    roles: summary.roles,
    locations: summary.locations,
    crew: {
      alongside: new Set(coVolunteerNights.map((c) => c.userId)).size,
      newFriends,
      newFriendFaces,
      friends: describeRegulars(
        [...friends.values()],
        coVolunteerNights,
        myRoles,
      ).map((friend) => ({
        name: greetingName(friend),
        photoUrl: friend.profilePhotoUrl,
        nights: friend.nights,
        months: friend.months,
        weekday: friend.weekday,
        role: friend.role,
      })),
    },
    achievements: achievements.map((a) => a.achievement),
    topPercent: topPercent(
      summary.completed,
      shiftCountsByVolunteer.map((v) => v._count._all),
    ),
    organisation: {
      ...organisationYear,
      volunteers: shiftCountsByVolunteer.length,
    },
    twin,
  };
}

/**
 * Everyone else rostered on the volunteer's nights at the same restaurant,
 * one row per person per night.
 *
 * A single join against the nights passed in as arrays: a Prisma `OR` per
 * night becomes one join per night, which took seconds for a volunteer with a
 * couple of hundred shifts.
 */
async function getCoVolunteerNights(
  userId: string,
  nights: Set<string>,
): Promise<SharedShift[]> {
  const keys = [...nights];
  const locations: (string | null)[] = [];
  const starts: string[] = [];
  const ends: string[] = [];
  for (const night of keys) {
    const [day, location] = night.split("|");
    const { start, end } = nzDayRange(day);
    locations.push(location || null);
    starts.push(start.toISOString());
    ends.push(end.toISOString());
  }

  return prisma.$queryRaw<SharedShift[]>`
    SELECT DISTINCT sg."userId", n.night, st.name AS role
    FROM unnest(
      ${keys}::text[], ${locations}::text[], ${starts}::text[], ${ends}::text[]
    ) AS n(night, location, day_start, day_end)
    JOIN "Shift" s
      ON s.location IS NOT DISTINCT FROM n.location
      AND s."start" >= n.day_start::timestamp
      AND s."start" < n.day_end::timestamp
    JOIN "ShiftType" st ON st.id = s."shiftTypeId"
    JOIN "Signup" sg ON sg."shiftId" = s.id
    WHERE sg.status = 'CONFIRMED' AND sg."userId" <> ${userId}
  `;
}

/** Everybody Eats' year across every restaurant, for the "together" scene. */
async function getOrganisationYear(
  range: { start: Date; end: Date },
  now: Date,
): Promise<Omit<YearInReviewProps["organisation"], "volunteers">> {
  const inYear = { date: { gte: range.start, lt: range.end } };
  const [meals, activityPax, serviceNights, hours] = await Promise.all([
    // People served counts towards impact for every kind of day report, and
    // for every event and catering gig (see peopleServed). An events day's
    // headcount already is its activities' guests.
    prisma.mealsServed.aggregate({
      where: inYear,
      _sum: { mealsServed: true },
    }),
    prisma.fundraisingActivity.aggregate({
      where: { report: { ...inYear, reportType: { not: "EVENT" } } },
      _sum: { pax: true },
    }),
    prisma.mealsServed.count({
      where: {
        date: { gte: range.start, lt: range.end },
        ...SERVICE_NIGHTS_ONLY,
      },
    }),
    prisma.$queryRaw<{ seconds: number }[]>`
      SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (s."end" - s."start"))), 0)::float8 AS seconds
      FROM "Signup" sg
      JOIN "Shift" s ON s.id = sg."shiftId"
      WHERE sg.status = 'CONFIRMED'
        AND s."start" >= ${range.start} AND s."start" < ${range.end}
        AND s."end" < ${now}
    `,
  ]);

  return {
    mealsServed: (meals._sum.mealsServed ?? 0) + (activityPax._sum.pax ?? 0),
    serviceNights,
    volunteerHours: Math.round((hours[0]?.seconds ?? 0) / 3600),
  };
}

/**
 * The volunteer's "mahi twin": whoever's year was most like theirs
 * (`rankTwins`) among volunteers whose home restaurant is a different one
 * from theirs. Volunteers who keep their shift activity private are never
 * anyone's twin. Null without a home restaurant or anyone to match.
 */
async function getTwin(
  userId: string,
  shifts: CompletedShift[],
  home: string | null,
  range: { start: Date; end: Date },
  now: Date,
): Promise<YearInReviewProps["twin"]> {
  // Read per video rather than once per batch: it's a single indexed row
  // against a render that takes a minute or two, and a weighting saved
  // part-way through a batch should apply to the rest of it.
  const [pool, weighting] = await Promise.all([
    twinPool(userId, shifts, home, range, now),
    getTwinWeighting(),
  ]);
  if (!pool) return null;

  const twin = rankTwins(pool.me, pool.candidates, weighting)[0]?.twin;
  if (!twin?.home) return null;
  return describeTwin(twin, range);
}

/**
 * The volunteer's own year shape and everyone who could be their twin:
 * volunteers at another home restaurant who don't keep their shift activity
 * private. Null without a home restaurant.
 */
async function twinPool(
  userId: string,
  shifts: CompletedShift[],
  home: string | null,
  range: { start: Date; end: Date },
  now: Date,
): Promise<{ me: VolunteerYear; candidates: VolunteerYear[] } | null> {
  if (!home) return null;

  const rows = await prisma.$queryRaw<YearShapeRow[]>`
    SELECT sg."userId", s.location, st.name AS role,
      EXTRACT(DOW FROM s."start" AT TIME ZONE 'UTC' AT TIME ZONE 'Pacific/Auckland')::int AS weekday,
      (EXTRACT(MONTH FROM s."start" AT TIME ZONE 'UTC' AT TIME ZONE 'Pacific/Auckland')::int - 1) AS month,
      COUNT(*)::int AS shifts
    FROM "Signup" sg
    JOIN "Shift" s ON s.id = sg."shiftId"
    JOIN "ShiftType" st ON st.id = s."shiftTypeId"
    JOIN "User" u ON u.id = sg."userId"
    WHERE sg.status = 'CONFIRMED'
      AND s."start" >= ${range.start} AND s."start" < ${range.end}
      AND s."end" < ${now}
      AND u."friendVisibility" <> 'PRIVATE'
      AND sg."userId" <> ${userId}
    GROUP BY 1, 2, 3, 4, 5
  `;
  const candidates = [...volunteerYears(rows).values()].filter(
    (v) => v.home !== null && v.home !== home,
  );
  const me = volunteerYears(
    shifts.map((s) => {
      const nz = toNZT(s.start);
      return {
        userId,
        location: s.location,
        role: s.role,
        weekday: nz.getDay(),
        month: nz.getMonth(),
        shifts: 1,
      };
    }),
  ).get(userId)!;
  return { me, candidates };
}

/** The twin as the video shows them: close to anonymous, never a name. */
async function describeTwin(
  twin: VolunteerYear,
  range: { start: Date; end: Date },
): Promise<YearInReviewProps["twin"]> {
  const [twinUser, firstShift] = await Promise.all([
    prisma.user.findUnique({
      where: { id: twin.userId },
      select: { createdAt: true, firstName: true, lastName: true, name: true },
    }),
    prisma.signup.findFirst({
      where: { userId: twin.userId, status: "CONFIRMED" },
      orderBy: { shift: { start: "asc" } },
      select: { shift: { select: { start: true } } },
    }),
  ]);
  // Imported volunteers' shifts can predate their account, so take
  // whichever came first. They worked this year, so there's a first shift;
  // the year itself is only a guard, never expected.
  const since = Math.min(
    toNZT(range.start).getFullYear(),
    ...[twinUser?.createdAt, firstShift?.shift.start]
      .filter((d): d is Date => d instanceof Date)
      .map((d) => toNZT(d).getFullYear()),
  );

  return {
    initials: twinUser ? initialsOf(twinUser) : null,
    place: twin.home!,
    role: twin.topRole,
    weekday: twin.favouriteWeekday,
    busiestMonth: twin.busiestMonth,
    shifts: twin.shifts,
    since,
  };
}

/** One volunteer's year as the twin view shows it, counts and all. */
export type TwinYearView = {
  name: string;
  place: string | null;
  /** The shift type they worked most, and the weekday they came in most. */
  role: string;
  weekday: number;
  shifts: number;
  /** Shifts per shift type, most-worked first. */
  roles: { name: string; count: number }[];
  /** Shifts per weekday, Sunday first, and per month, January first. */
  weekdays: number[];
  months: number[];
};

/** One volunteer in the twin ranking, with why they scored what they did. */
export type TwinCandidateView = TwinYearView & {
  userId: string;
  /**
   * Each part of the match and the weighted total, under the weighting
   * videos are made with. The parts don't move with the weighting, so the
   * page can re-rank everyone itself from these.
   */
  score: TwinScore;
  /** True for the one the video uses. */
  picked: boolean;
};

/**
 * The twin ranking behind one person's video, for admins tuning the match.
 *
 * Every eligible candidate is here, not just the ones on screen: a weight
 * an admin pulls can promote someone from well down the list, so the page
 * can only re-rank honestly if it holds the whole pool. The counts behind
 * each one ride along for the same reason, since any row can be expanded
 * once it climbs into view. The pool is everyone at another restaurant
 * with a completed shift that year, around 1,100 across the country in
 * 2026, which gzips to about 58 KB; at 3,000 it would be about 156 KB. If
 * that ever becomes too much for one request, send the parts alone and
 * fetch a candidate's counts when their row is opened.
 */
export type TwinRanking = {
  me: TwinYearView & { place: string };
  /** The weighting videos are being made with, and the one it started as. */
  weights: TwinWeighting["weights"];
  floor: number;
  defaults: TwinWeighting;
  /** Everyone eligible, and how many of them were a comparable size. */
  considered: number;
  inBand: number;
  /** Everyone eligible, the picked twin first. */
  candidates: TwinCandidateView[];
} | null;

/**
 * Scores go out at six decimal places. The page re-ranks the pool itself
 * from these, and `rankByParts` settles a tie on the weighted total rounded
 * to the same six places, so this is the precision at which the page's
 * ranking matches the one the video is made from. More decimals only make
 * the response bigger: measured gzipped over a 1,100-volunteer pool, four
 * places cost 51 KB, six 58 KB and nine 67 KB.
 */
const round = (value: number) => Math.round(value * 1e6) / 1e6;

const roleCounts = (roles: Map<string, number>) =>
  [...roles]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

const yearView = (year: VolunteerYear, name: string): TwinYearView => ({
  name,
  place: year.home,
  role: year.topRole,
  weekday: year.favouriteWeekday,
  shifts: year.shifts,
  roles: roleCounts(year.roles),
  weekdays: year.weekdays,
  months: year.months,
});

/**
 * Why a volunteer got the twin they did: every candidate's score broken into
 * its parts, best first, straight from the same `rankTwins` the video uses.
 * Admin-only, so it names people the video never would.
 */
export async function getTwinRanking(
  userId: string,
  year: number,
  now: Date = new Date(),
): Promise<TwinRanking> {
  const range = nzYearRange(year);
  const [user, signups, weighting] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true, name: true },
    }),
    prisma.signup.findMany({
      where: { userId, ...completedInYear(range, now) },
      select: COMPLETED_SHIFT_SELECT,
    }),
    getTwinWeighting(),
  ]);
  if (!user || signups.length === 0) return null;

  const shifts = toCompletedShifts(signups);
  const home = homeRestaurant(shifts);
  const pool = await twinPool(userId, shifts, home, range, now);
  if (!pool || !home) return null;

  const ranked = rankTwins(pool.me, pool.candidates, weighting);
  const names = await prisma.user.findMany({
    where: { id: { in: ranked.map((r) => r.twin.userId) } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      name: true,
      email: true,
    },
  });
  const nameOf = new Map(
    names.map((n) => [
      n.id,
      [n.firstName, n.lastName].filter(Boolean).join(" ") || n.name || n.email,
    ]),
  );

  return {
    me: { ...yearView(pool.me, nameOfUser(user)), place: home },
    weights: weighting.weights,
    floor: weighting.floor,
    defaults: DEFAULT_TWIN_WEIGHTING,
    considered: ranked.length,
    inBand: ranked.filter((r) => r.score.inBand).length,
    candidates: ranked.map((r: RankedTwin<VolunteerYear>, i) => ({
      ...yearView(r.twin, nameOf.get(r.twin.userId) ?? "Unknown"),
      userId: r.twin.userId,
      score: {
        roles: round(r.score.roles),
        weekdays: round(r.score.weekdays),
        months: round(r.score.months),
        volume: round(r.score.volume),
        total: round(r.score.total),
        inBand: r.score.inBand,
      },
      picked: i === 0 && r.twin.home !== null,
    })),
  };
}

const nameOfUser = (u: {
  firstName: string | null;
  lastName: string | null;
  name: string | null;
}) =>
  [u.firstName, u.lastName].filter(Boolean).join(" ") || u.name || "Someone";

/** Whether the volunteer has a video for `year`: any completed shift. */
export async function hasYearInReview(
  userId: string,
  year: number,
  now: Date = new Date(),
): Promise<boolean> {
  const range = nzYearRange(year);
  const shift = await prisma.signup.findFirst({
    where: {
      userId,
      status: "CONFIRMED",
      shift: { start: { gte: range.start, lt: range.end }, end: { lt: now } },
    },
    select: { id: true },
  });
  return shift !== null;
}

/**
 * Everyone (any role) who has a video for `year`, with how many shifts they
 * completed in it.
 */
export async function listYearInReviewShiftCounts(
  year: number,
  now: Date = new Date(),
): Promise<{ userId: string; shifts: number }[]> {
  const range = nzYearRange(year);
  const people = await prisma.signup.groupBy({
    by: ["userId"],
    where: {
      status: "CONFIRMED",
      shift: { start: { gte: range.start, lt: range.end }, end: { lt: now } },
    },
    _count: { _all: true },
  });
  return people.map((p) => ({ userId: p.userId, shifts: p._count._all }));
}

/** Ids of everyone (any role) who has a video for `year`. */
export async function listYearInReviewPeople(
  year: number,
  now: Date = new Date(),
): Promise<string[]> {
  return (await listYearInReviewShiftCounts(year, now)).map((p) => p.userId);
}

/** How many people (any role) have a video for `year`. */
export async function countYearInReviewPeople(
  year: number,
  now: Date = new Date(),
): Promise<number> {
  return (await listYearInReviewShiftCounts(year, now)).length;
}
