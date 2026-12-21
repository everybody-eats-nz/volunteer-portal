import { prisma } from "@/lib/prisma";
import type { YearInReviewBatch } from "@/generated/client";
import {
  averageRenderSeconds,
  batchScopeShifts,
  paceCores,
  RENDER_PACES,
  videoState,
  VIDEO_STATES,
  type BatchScope,
  type RenderPace,
  type VideoState,
} from "@/lib/year-in-review-batch";
import {
  getInFlightRender,
  getRenderCapacity,
  VIDEO_DESIGN,
} from "@/lib/year-in-review-render.server";
import { getRenderSettings } from "@/lib/year-in-review-settings";
import { listYearInReviewShiftCounts } from "@/lib/year-in-review.server";

/**
 * What the admin page at /admin/year-in-review shows: where a year's videos
 * stand, what the renderer is doing, and the people behind the numbers.
 */

type NamedUser = {
  firstName: string | null;
  lastName: string | null;
  name: string | null;
  email: string;
};

const displayName = (user: NamedUser) =>
  [user.firstName, user.lastName].filter(Boolean).join(" ") ||
  user.name ||
  user.email;

export type BatchView = {
  id: string;
  year: number;
  scope: BatchScope;
  size: number;
  /** Only people with at least this many shifts. */
  minShifts: number;
  started: number;
  ready: number;
  failed: number;
  createdAt: string;
  cancelledAt: string | null;
  finishedAt: string | null;
  /** Who started it; null if their account is gone. */
  createdBy: string | null;
};

export type ServedOverview = {
  year: number;
  /** Everyone with a video for the year. */
  people: number;
  /** How many of them are in each state. */
  counts: Record<VideoState, number>;
  /**
   * The shifts of each person every kind of batch could take right now, most
   * first, so the page can count them for any shift cut-off.
   */
  scopeShifts: Record<BatchScope, number[]>;
  /** The video being rendered now, in any year. */
  rendering: {
    userId: string;
    name: string;
    year: number;
    progress: number;
    /** Batch work, as opposed to a video someone asked for. */
    bulk: boolean;
  } | null;
  /** Videos queued behind it, in any year. */
  waiting: { requested: number; batch: number };
  /** The batch under way, if there is one. */
  batch: BatchView | null;
  recentBatches: BatchView[];
  paused: boolean;
  pace: RenderPace;
  /** Cores of this server a video renders on at each pace. */
  paceCores: Record<RenderPace, number>;
  /** Cores the server has to render on. */
  cores: number;
  /**
   * False where a render can't be held to some of the cores (anything but
   * Linux): the pace then changes little, and the page says so.
   */
  coresLimited: boolean;
  /** Average seconds a recent video took, for time-left estimates. */
  secondsPerVideo: number | null;
  /**
   * What the finished videos (every year) take up in storage. `bytes` covers
   * the `measured` ones; videos made before sizes were recorded aren't in it.
   */
  storage: { files: number; measured: number; bytes: number };
};

type BatchRow = YearInReviewBatch & { createdBy: NamedUser | null };

const batchInclude = {
  createdBy: {
    select: { firstName: true, lastName: true, name: true, email: true },
  },
} as const;

const toBatchView = (batch: BatchRow): BatchView => ({
  id: batch.id,
  year: batch.year,
  scope: batch.scope,
  size: batch.size,
  minShifts: batch.minShifts,
  started: batch.started,
  ready: batch.ready,
  failed: batch.failed,
  createdAt: batch.createdAt.toISOString(),
  cancelledAt: batch.cancelledAt?.toISOString() ?? null,
  finishedAt: batch.finishedAt?.toISOString() ?? null,
  createdBy: batch.createdBy ? displayName(batch.createdBy) : null,
});

/** Everyone with a video for `year`, and the state of each one. */
async function loadYear(year: number) {
  const [people, videos] = await Promise.all([
    listYearInReviewShiftCounts(year),
    prisma.yearInReviewVideo.findMany({
      where: { year },
      select: {
        userId: true,
        status: true,
        design: true,
        progress: true,
        bulk: true,
        error: true,
        renderedAt: true,
        updatedAt: true,
      },
    }),
  ]);
  return { people, videos: new Map(videos.map((v) => [v.userId, v])) };
}

export async function getServedOverview(year: number): Promise<ServedOverview> {
  const [
    { people, videos },
    settings,
    rendering,
    queued,
    batches,
    recentRenders,
    stored,
  ] = await Promise.all([
    loadYear(year),
    getRenderSettings(),
    prisma.yearInReviewVideo.findFirst({
      where: { status: "RENDERING" },
      orderBy: { startedAt: "desc" },
      select: {
        id: true,
        userId: true,
        year: true,
        progress: true,
        bulk: true,
        user: batchInclude.createdBy,
      },
    }),
    prisma.yearInReviewVideo.groupBy({
      by: ["bulk"],
      where: { status: "QUEUED" },
      _count: { _all: true },
    }),
    prisma.yearInReviewBatch.findMany({
      orderBy: { createdAt: "desc" },
      take: 6,
      include: batchInclude,
    }),
    prisma.yearInReviewVideo.findMany({
      where: { status: "READY", startedAt: { not: null } },
      orderBy: { renderedAt: "desc" },
      take: 20,
      select: { startedAt: true, renderedAt: true },
    }),
    prisma.yearInReviewVideo.aggregate({
      where: { storagePath: { not: null } },
      _count: { _all: true, sizeBytes: true },
      _sum: { sizeBytes: true },
    }),
  ]);

  const counts = Object.fromEntries(
    VIDEO_STATES.map((state) => [state, 0]),
  ) as Record<VideoState, number>;
  for (const { userId } of people) {
    counts[videoState(videos.get(userId), VIDEO_DESIGN)] += 1;
  }

  const waiting = (bulk: boolean) =>
    queued.find((group) => group.bulk === bulk)?._count._all ?? 0;
  const capacity = await getRenderCapacity();
  // This process knows first-hand whether a video someone asked for took
  // over a batch one; the row says the same a moment later.
  const inFlight = getInFlightRender();

  return {
    year,
    people: people.length,
    counts,
    scopeShifts: batchScopeShifts(people, videos, VIDEO_DESIGN),
    rendering: rendering
      ? {
          userId: rendering.userId,
          name: displayName(rendering.user),
          year: rendering.year,
          progress: rendering.progress,
          bulk: inFlight?.id === rendering.id ? inFlight.bulk : rendering.bulk,
        }
      : null,
    waiting: { requested: waiting(false), batch: waiting(true) },
    batch: batches.filter((b) => !b.finishedAt).map(toBatchView)[0] ?? null,
    recentBatches: batches.filter((b) => b.finishedAt).map(toBatchView),
    paused: settings.paused,
    pace: settings.pace,
    paceCores: Object.fromEntries(
      RENDER_PACES.map((pace) => [pace, paceCores(pace, capacity.cores)]),
    ) as Record<RenderPace, number>,
    cores: capacity.cores,
    coresLimited: capacity.cpus !== null,
    secondsPerVideo: averageRenderSeconds(recentRenders),
    storage: {
      files: stored._count._all,
      measured: stored._count.sizeBytes,
      bytes: stored._sum.sizeBytes ?? 0,
    },
  };
}

export type ServedPerson = {
  userId: string;
  name: string;
  email: string;
  shifts: number;
  state: VideoState;
  /** 0-100 while rendering. */
  progress: number;
  /** Queued by a batch rather than asked for. */
  bulk: boolean;
  renderedAt: string | null;
  error: string | null;
};

export type ServedPeoplePage = {
  people: ServedPerson[];
  /** People matching the search and filter. */
  total: number;
  page: number;
  pageSize: number;
};

export const PEOPLE_PAGE_SIZE = 25;

/**
 * One page of the people with a video for `year`, most shifts first,
 * narrowed to a state and a name or email search.
 */
export async function listServedPeople({
  year,
  state,
  query,
  page,
}: {
  year: number;
  state: VideoState | null;
  query: string;
  page: number;
}): Promise<ServedPeoplePage> {
  const { people, videos } = await loadYear(year);
  const inState = people
    .map((person) => ({
      ...person,
      video: videos.get(person.userId),
      state: videoState(videos.get(person.userId), VIDEO_DESIGN),
    }))
    .filter((person) => state === null || person.state === state);

  const q = query.trim();
  const users = await prisma.user.findMany({
    where: {
      id: { in: inState.map((person) => person.userId) },
      ...(q
        ? {
            OR: [
              { email: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
              { firstName: { contains: q, mode: "insensitive" } },
              { lastName: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      name: true,
      email: true,
    },
  });
  const byId = new Map(users.map((user) => [user.id, user]));

  const matches = inState
    .filter((person) => byId.has(person.userId))
    .map((person) => ({
      ...person,
      name: displayName(byId.get(person.userId)!),
    }))
    .sort((a, b) => b.shifts - a.shifts || a.name.localeCompare(b.name));

  const lastPage = Math.max(1, Math.ceil(matches.length / PEOPLE_PAGE_SIZE));
  const current = Math.min(Math.max(1, page), lastPage);
  return {
    people: matches
      .slice((current - 1) * PEOPLE_PAGE_SIZE, current * PEOPLE_PAGE_SIZE)
      .map((person) => ({
        userId: person.userId,
        name: person.name,
        email: byId.get(person.userId)!.email,
        shifts: person.shifts,
        state: person.state,
        progress: person.video?.progress ?? 0,
        bulk: person.video?.bulk ?? false,
        renderedAt: person.video?.renderedAt?.toISOString() ?? null,
        error: person.state === "FAILED" ? (person.video?.error ?? null) : null,
      })),
    total: matches.length,
    page: current,
    pageSize: PEOPLE_PAGE_SIZE,
  };
}

/** One person's video for the admin detail page. */
export async function getServedPerson(
  userId: string,
  year: number,
): Promise<{
  name: string;
  email: string;
  state: VideoState;
  renderedAt: string | null;
  error: string | null;
} | null> {
  const [user, video] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        firstName: true,
        lastName: true,
        name: true,
        email: true,
      },
    }),
    prisma.yearInReviewVideo.findUnique({
      where: { userId_year: { userId, year } },
      select: { status: true, design: true, renderedAt: true, error: true },
    }),
  ]);
  if (!user) return null;
  const state = videoState(video ?? undefined, VIDEO_DESIGN);
  return {
    name: displayName(user),
    email: user.email,
    state,
    renderedAt: video?.renderedAt?.toISOString() ?? null,
    error: state === "FAILED" ? (video?.error ?? null) : null,
  };
}
