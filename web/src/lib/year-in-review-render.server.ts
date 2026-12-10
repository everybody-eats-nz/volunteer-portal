import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { prisma } from "@/lib/prisma";
import type {
  Prisma,
  YearInReviewBatch,
  YearInReviewVideo,
} from "@/generated/client";
import {
  getVolunteerYearInReview,
  listYearInReviewShiftCounts,
} from "@/lib/year-in-review.server";
import {
  batchCandidates,
  batchIsFull,
  yieldsToRequest,
  paceCores,
  parseCpuList,
  pinnedCpus,
  renderTabs,
  REQUESTED_PACE,
  type BatchScope,
} from "@/lib/year-in-review-batch";
import {
  getRenderSettings,
  saveRenderSettings,
} from "@/lib/year-in-review-settings";
import {
  deleteVideo,
  saveVideo,
} from "@/lib/year-in-review-video-storage.server";
import type { YearInReviewProps } from "@/remotion/year-in-review/schema";

/**
 * Server-side rendering of Everybody Eats, Served videos, inside the web
 * container.
 *
 * Asking for a video queues a job row (YearInReviewVideo); a single in-process
 * loop renders jobs one at a time with Remotion and headless Chrome, so a
 * rush of requests never runs more than one render alongside the site.
 * Requests return straight away and the page polls: behind Cloudflare a
 * request can't wait the minutes a render takes.
 *
 * Rendering is the heaviest thing the server does, so the loop works in this
 * order and no further:
 *
 * 1. Videos people asked for, oldest first. Someone is watching a progress
 *    bar, so these never wait behind a batch: a batch video that's under
 *    way is interrupted and put back for later.
 * 2. Batch videos (YearInReviewBatch): a set number an admin asked for ahead
 *    of time. The loop takes people into the open batch one at a time, so
 *    stopping a batch leaves nothing queued and each video uses that
 *    moment's numbers. Batches can be paused, which stops the video under
 *    way at once, and render at the pace the admin picked.
 *
 * Rendering takes every core it can reach, so each render is held to some of
 * the server's cores (the pace) and Chrome is started at the lowest CPU
 * priority: the site always has a core to itself, and goes first on the rest.
 *
 * A finished video is reused until the person's stats change. During the year
 * the Everybody Eats totals move daily, so a video under a day old is reused
 * regardless.
 */

/** Rendered video reused for this long even if the year's numbers moved. */
const REUSE_FOR_MS = 24 * 60 * 60 * 1000;
/**
 * How often a render under way touches its row, so anything looking at the
 * row can tell the process rendering it is still alive.
 */
const HEARTBEAT_MS = 30 * 1000;
/**
 * A render whose row hasn't been touched for this long was cut off (a
 * restart or crash mid-render): take it again. Going by the heartbeat, not
 * by when it started, means a slow render is never mistaken for a dead one
 * and a live one is never taken by another process.
 */
const STALE_RENDER_MS = 4 * HEARTBEAT_MS;

/**
 * The Remotion bundle of src/remotion (`npm run video:bundle`), built in CI
 * and copied into the Docker image.
 */
const bundleDir = () =>
  process.env.YEAR_IN_REVIEW_BUNDLE_DIR ??
  path.join(/* turbopackIgnore: true */ process.cwd(), "remotion-bundle");

export type VideoJob = Pick<
  YearInReviewVideo,
  "status" | "progress" | "propsHash" | "renderedAt" | "updatedAt"
> & {
  /** Jobs that will render before this one. */
  ahead: number;
};

/**
 * Bump whenever the video's look, motion or sound changes without its props
 * changing, so finished videos render again in the new design.
 */
export const VIDEO_DESIGN =
  "2026-12c no grain, mixed shader backgrounds, Figtree, plated achievements, twin avatars, regulars on aurora, Upbeat music bed at 120 BPM, readability pass";

export function hashProps(props: YearInReviewProps): string {
  return createHash("sha256")
    .update(VIDEO_DESIGN)
    .update(JSON.stringify(props))
    .digest("hex");
}

/** True when an existing job can stand in for one built from `hash`. */
export function canReuse(
  job: Pick<YearInReviewVideo, "status" | "propsHash" | "renderedAt">,
  hash: string,
  now: Date = new Date(),
): boolean {
  if (job.status === "FAILED") return false;
  if (job.propsHash === hash) return true;
  return (
    job.status === "READY" &&
    job.renderedAt !== null &&
    now.getTime() - job.renderedAt.getTime() < REUSE_FOR_MS
  );
}

async function withQueuePosition(
  job: YearInReviewVideo | null,
): Promise<VideoJob | null> {
  if (!job) return null;
  // Requested videos go before every batch video; within each, oldest first.
  const ahead =
    job.status === "QUEUED"
      ? await prisma.yearInReviewVideo.count({
          where: {
            status: "QUEUED",
            id: { not: job.id },
            ...(job.bulk
              ? { OR: [{ bulk: false }, { updatedAt: { lt: job.updatedAt } }] }
              : { bulk: false, updatedAt: { lt: job.updatedAt } }),
          },
        })
      : 0;
  return {
    status: job.status,
    progress: job.progress,
    propsHash: job.propsHash,
    renderedAt: job.renderedAt,
    updatedAt: job.updatedAt,
    ahead,
  };
}

/**
 * Makes sure a video is ready or on its way for this person and year.
 * Returns null when they have no completed shifts that year. Call
 * {@link drainRenderQueue} afterwards (in `after()`) to start rendering.
 *
 * `batchId` marks it as batch work nobody is waiting on; without one, the
 * video is wanted now and goes ahead of any batch.
 */
export async function requestVideo(
  userId: string,
  year: number,
  { force = false, batchId }: { force?: boolean; batchId?: string } = {},
): Promise<VideoJob | null> {
  const props = await getVolunteerYearInReview(userId, year);
  if (!props) return null;

  const bulk = batchId !== undefined;
  const hash = hashProps(props);
  const existing = await prisma.yearInReviewVideo.findUnique({
    where: { userId_year: { userId, year } },
  });
  if (existing && !force && canReuse(existing, hash)) {
    if (bulk || !existing.bulk || existing.status === "READY") {
      return withQueuePosition(existing);
    }
    // A batch queued it and now someone's waiting on it: it's theirs.
    const wanted = await prisma.yearInReviewVideo.update({
      where: { id: existing.id },
      data: { bulk: false },
    });
    if (inFlight?.id === wanted.id) inFlight.bulk = false;
    else makeWayForRequest();
    return withQueuePosition(wanted);
  }

  const job = await prisma.yearInReviewVideo.upsert({
    where: { userId_year: { userId, year } },
    create: {
      userId,
      year,
      props: props as Prisma.InputJsonValue,
      propsHash: hash,
      design: VIDEO_DESIGN,
      bulk,
      batchId: batchId ?? null,
    },
    // The previous file stays in storagePath until the new one replaces it.
    // A batch that already holds this video keeps it, to count how it ends.
    update: {
      status: "QUEUED",
      progress: 0,
      props: props as Prisma.InputJsonValue,
      propsHash: hash,
      design: VIDEO_DESIGN,
      bulk,
      ...(batchId ? { batchId } : {}),
      error: null,
      startedAt: null,
    },
  });
  if (!bulk) makeWayForRequest();
  return withQueuePosition(job);
}

/** Where a video is up to, without changing anything. */
export async function getVideoJob(
  userId: string,
  year: number,
): Promise<VideoJob | null> {
  return withQueuePosition(
    await prisma.yearInReviewVideo.findUnique({
      where: { userId_year: { userId, year } },
    }),
  );
}

/**
 * The finished file's location, when there is one. A video being rendered
 * again (a batch, new numbers) keeps serving its previous file until the new
 * one replaces it, so shared links and downloads keep working.
 */
export async function getReadyVideoPath(
  userId: string,
  year: number,
): Promise<string | null> {
  const job = await prisma.yearInReviewVideo.findUnique({
    where: { userId_year: { userId, year } },
    select: { status: true, storagePath: true },
  });
  return job?.storagePath ?? null;
}

// ---------------------------------------------------------------------------
// Batches
// ---------------------------------------------------------------------------

/** The batch still taking or finishing videos, if there is one. */
export function getOpenBatch(): Promise<YearInReviewBatch | null> {
  return prisma.yearInReviewBatch.findFirst({
    where: { finishedAt: null },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Starts a batch of up to `size` videos for `year`, for people with at least
 * `minShifts` shifts that year. Nothing is queued here:
 * the render loop takes people into the batch one at a time. Returns null
 * when a batch is already open, since batches run one at a time. Call
 * {@link drainRenderQueue} afterwards.
 */
export async function startBatch(input: {
  year: number;
  scope: BatchScope;
  size: number;
  minShifts: number;
  adminId: string;
}): Promise<YearInReviewBatch | null> {
  return prisma.$transaction(async (tx) => {
    // One opener at a time, so two admins can't both open a batch.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('year-in-review-batch'))`;
    const open = await tx.yearInReviewBatch.findFirst({
      where: { finishedAt: null },
      select: { id: true },
    });
    if (open) return null;
    return tx.yearInReviewBatch.create({
      data: {
        year: input.year,
        scope: input.scope,
        size: input.size,
        minShifts: input.minShifts,
        createdById: input.adminId,
      },
    });
  });
}

/**
 * Stops a batch taking anyone new and closes it. A video it had already
 * started is let go rather than undone: it finishes (once batches are
 * running, if they're paused) without being counted.
 */
export async function stopBatch(batchId: string): Promise<boolean> {
  const now = new Date();
  const stopped = await prisma.yearInReviewBatch.updateMany({
    where: { id: batchId, finishedAt: null },
    data: { cancelledAt: now, finishedAt: now },
  });
  if (stopped.count === 0) return false;
  await prisma.yearInReviewVideo.updateMany({
    where: { batchId },
    data: { batchId: null },
  });
  return true;
}

/**
 * Pauses or resumes batch rendering. Pausing stops a batch video that's
 * under way straight away and puts it back in the queue; videos people ask
 * for still render. Call {@link drainRenderQueue} after resuming.
 */
export async function setBatchesPaused(
  paused: boolean,
  adminId: string,
): Promise<void> {
  await saveRenderSettings({ paused }, adminId);
  if (paused) interruptBatchRender();
}

/** Closes a batch once it has started all it will and every one is counted. */
async function settleBatch(batchId: string): Promise<void> {
  const batch = await prisma.yearInReviewBatch.findUnique({
    where: { id: batchId },
  });
  if (!batch || batch.finishedAt || !batchIsFull(batch)) return;
  // Counted from the rows rather than `started - ready - failed`, so a video
  // that vanished (its owner was deleted) can't hold a batch open for ever.
  const uncounted = await prisma.yearInReviewVideo.count({
    where: { batchId },
  });
  if (uncounted > 0) return;
  await prisma.yearInReviewBatch.updateMany({
    where: { id: batchId, finishedAt: null },
    data: { finishedAt: new Date() },
  });
}

/** Adds one finished or failed video to the batch that started it, once. */
async function countBatchOutcome(
  job: Pick<YearInReviewVideo, "id" | "batchId">,
  outcome: "ready" | "failed",
): Promise<void> {
  if (!job.batchId) return;
  // Letting go of the video is what stops it being counted twice.
  const released = await prisma.yearInReviewVideo.updateMany({
    where: { id: job.id, batchId: job.batchId },
    data: { batchId: null },
  });
  if (released.count === 0) return;
  await prisma.yearInReviewBatch.updateMany({
    where: { id: job.batchId },
    data: { [outcome]: { increment: 1 } },
  });
  await settleBatch(job.batchId);
}

/**
 * Takes the next person into the open batch and queues their video, or
 * returns null when no batch has anyone left to take.
 */
async function takeNextBatchVideo(): Promise<YearInReviewVideo | null> {
  for (;;) {
    const batch = await getOpenBatch();
    if (!batch) return null;
    if (batchIsFull(batch)) {
      await settleBatch(batch.id);
      return null;
    }

    const [people, videos] = await Promise.all([
      listYearInReviewShiftCounts(batch.year),
      prisma.yearInReviewVideo.findMany({
        where: { year: batch.year },
        select: { userId: true, status: true, design: true, updatedAt: true },
      }),
    ]);
    const [userId] = batchCandidates(
      batch.scope,
      people,
      new Map(videos.map((v) => [v.userId, v])),
      VIDEO_DESIGN,
      batch.createdAt,
      batch.minShifts,
    );
    if (!userId) {
      // Fewer people than were asked for: the batch is as big as it got.
      await prisma.yearInReviewBatch.update({
        where: { id: batch.id },
        data: { size: batch.started },
      });
      await settleBatch(batch.id);
      return null;
    }

    await prisma.yearInReviewBatch.update({
      where: { id: batch.id },
      data: { started: { increment: 1 } },
    });
    try {
      const job = await requestVideo(userId, batch.year, {
        // "Missing" people have nothing to reuse; the others are remade.
        force: batch.scope !== "MISSING",
        batchId: batch.id,
      });
      if (!job) throw new Error(`No completed shifts in ${batch.year}`);
      const video = await prisma.yearInReviewVideo.findUnique({
        where: { userId_year: { userId, year: batch.year } },
      });
      if (video?.status === "QUEUED") return video;
      // Someone got there first and it's already made.
      await prisma.yearInReviewBatch.update({
        where: { id: batch.id },
        data: { ready: { increment: 1 } },
      });
    } catch (error) {
      // Their numbers couldn't be put together. Record that as a failed
      // video, so the batch moves on instead of taking them again.
      console.error(`Couldn't queue a video for ${userId}`, error);
      const message = errorMessage(error);
      await prisma.yearInReviewVideo.upsert({
        where: { userId_year: { userId, year: batch.year } },
        create: {
          userId,
          year: batch.year,
          status: "FAILED",
          props: {},
          propsHash: "",
          design: VIDEO_DESIGN,
          error: message,
        },
        update: { status: "FAILED", error: message, batchId: null },
      });
      await prisma.yearInReviewBatch.update({
        where: { id: batch.id },
        data: { failed: { increment: 1 } },
      });
    }
    // Nothing to render for that person: take the next.
  }
}

const errorMessage = (error: unknown) =>
  String(error instanceof Error ? error.message : error).slice(0, 500);

// ---------------------------------------------------------------------------
// The render loop
// ---------------------------------------------------------------------------

/** The render under way in this process, so it can be interrupted. */
type InFlight = {
  id: string;
  /** Batch work nobody is waiting on (so it may be interrupted). */
  bulk: boolean;
  progress: number;
  interrupted: boolean;
  cancel: () => void;
};

// In-process: the web runs as a single container, so there is one loop.
// Claiming a job is a database compare-and-set and cut-off renders are told
// apart by their heartbeat, so a second process (a deploy overlapping the one
// it replaces) can't render the same video or take a live one. Pausing and
// making way for a requested video only reach the render in this process.
let inFlight: InFlight | null = null;
let draining: Promise<void> | null = null;

/** What this process is rendering now, for the admin page. */
export function getInFlightRender(): Pick<InFlight, "id" | "bulk"> | null {
  return inFlight && !inFlight.interrupted
    ? { id: inFlight.id, bulk: inFlight.bulk }
    : null;
}

/**
 * Stops the batch video under way, if there is one, and puts it back in the
 * queue. Never touches a video someone asked for.
 */
function interruptBatchRender(): boolean {
  if (!inFlight || !inFlight.bulk || inFlight.interrupted) return false;
  inFlight.interrupted = true;
  inFlight.cancel();
  return true;
}

/** Someone is waiting on a video: don't keep them behind a batch one. */
function makeWayForRequest() {
  if (inFlight && yieldsToRequest(inFlight)) interruptBatchRender();
}

const cutOff = () => new Date(Date.now() - STALE_RENDER_MS);

/** A render whose process stopped touching it: see `STALE_RENDER_MS`. */
const cutOffRender = (): Prisma.YearInReviewVideoWhereInput => ({
  status: "RENDERING",
  updatedAt: { lt: cutOff() },
});

/** A queued job, or one a restart cut off mid-render. */
const claimable = (bulk: boolean): Prisma.YearInReviewVideoWhereInput => ({
  bulk,
  OR: [{ status: "QUEUED" }, cutOffRender()],
});

/**
 * The next job to render: a video someone asked for, else (unless batches
 * are paused) a batch video already queued, else the next person the open
 * batch takes.
 */
export async function nextJob(): Promise<YearInReviewVideo | null> {
  const wanted = await prisma.yearInReviewVideo.findFirst({
    where: claimable(false),
    orderBy: { updatedAt: "asc" },
  });
  if (wanted) return wanted;

  if ((await getRenderSettings()).paused) return null;
  const queued = await prisma.yearInReviewVideo.findFirst({
    where: claimable(true),
    orderBy: { updatedAt: "asc" },
  });
  return queued ?? takeNextBatchVideo();
}

/**
 * Renders videos one at a time until there's nothing left to do. Safe to
 * call as often as you like: a second call joins the loop already running.
 */
export function drainRenderQueue(): Promise<void> {
  draining ??= (async () => {
    try {
      while (await renderNextJob()) {
        // Keep going until the queue is empty.
      }
    } catch (error) {
      console.error("Everybody Eats, Served render queue stopped", error);
    } finally {
      draining = null;
    }
  })();
  return draining;
}

/**
 * Picks rendering back up after the server restarts: a deploy mid-batch
 * would otherwise leave the batch waiting for someone to open a page.
 * Called once from `instrumentation.ts`.
 *
 * A render the last process was cut off in goes back in the queue once its
 * heartbeat has lapsed. Right after a deploy it may not have yet (the old
 * container can outlive the new one's boot), so this looks once more when
 * it would have. A render still being touched by then belongs to a process
 * that's alive, and is left alone.
 */
export async function resumeRendersAfterRestart(): Promise<void> {
  const requeueCutOff = () =>
    prisma.yearInReviewVideo.updateMany({
      where: cutOffRender(),
      data: { status: "QUEUED", progress: 0, startedAt: null },
    });
  await requeueCutOff();
  await drainRenderQueue();

  // Nothing of ours is rendering once the queue has drained, so anything
  // still marked as rendering is another process's, alive or just gone.
  const elsewhere = await prisma.yearInReviewVideo.count({
    where: { status: "RENDERING" },
  });
  if (elsewhere === 0) return;
  setTimeout(() => {
    requeueCutOff()
      .then(() => drainRenderQueue())
      .catch((error) =>
        console.error("Couldn't resume Everybody Eats, Served renders", error),
      );
  }, STALE_RENDER_MS + HEARTBEAT_MS).unref();
}

/** Renders one job. Returns false when there was nothing to do. */
async function renderNextJob(): Promise<boolean> {
  const job = await nextJob();
  if (!job) return false;

  // Claim it with a compare-and-set: if anything (another claim, a re-queue
  // with new props) changed the row since we read it, this matches nothing.
  const claimed = await prisma.yearInReviewVideo.updateMany({
    where: {
      id: job.id,
      status: job.status,
      propsHash: job.propsHash,
      updatedAt: job.updatedAt,
    },
    data: { status: "RENDERING", startedAt: new Date(), progress: 0 },
  });
  if (claimed.count === 0) return true;

  const { makeCancelSignal } = await import("@remotion/renderer");
  const { cancelSignal, cancel } = makeCancelSignal();
  const flight: InFlight = {
    id: job.id,
    bulk: job.bulk,
    progress: 0,
    interrupted: false,
    cancel,
  };
  inFlight = flight;
  // The heartbeat: see `STALE_RENDER_MS`. Progress writes touch the row too,
  // but a slow render can go minutes between them.
  const heartbeat = setInterval(() => {
    prisma.yearInReviewVideo
      .updateMany({
        where: { id: job.id, propsHash: job.propsHash, status: "RENDERING" },
        data: { progress: flight.progress },
      })
      .catch(() => {});
  }, HEARTBEAT_MS);
  heartbeat.unref();

  const storagePath = `${job.userId}/${job.year}-${job.propsHash.slice(0, 16)}.mp4`;
  const workDir = await mkdtemp(path.join(os.tmpdir(), "year-in-review-"));
  // The file the row already points at must survive whatever happens here.
  const discard = () =>
    storagePath === job.storagePath
      ? Promise.resolve()
      : deleteVideo(storagePath).catch(() => {});
  let uploaded = false;
  try {
    // Batches render at the pace an admin set; a video someone is waiting
    // on gets all the server can spare.
    const pace = job.bulk ? (await getRenderSettings()).pace : REQUESTED_PACE;
    const capacity = await getRenderCapacity();
    const cores = paceCores(pace, capacity.cores);
    // Paused, or someone asked for theirs, between the claim and here.
    if (flight.bulk && (await shouldHoldBatchWork())) {
      flight.interrupted = true;
    }
    if (flight.interrupted) throw new Error("Interrupted before rendering");

    const file = path.join(workDir, "video.mp4");
    // Progress for the waiting screen, written in 5% steps.
    let saved = 0;
    await renderVideo({
      props: job.props as YearInReviewProps,
      outputLocation: file,
      cpus: capacity.cpus && pinnedCpus(capacity.cpus, cores),
      concurrency: renderTabs(cores),
      cancelSignal,
      onPercent: (percent) => {
        flight.progress = percent;
        if (percent < saved + 5) return;
        saved = percent;
        prisma.yearInReviewVideo
          .updateMany({
            where: { id: job.id, propsHash: job.propsHash },
            data: { progress: percent },
          })
          .catch(() => {});
      },
    });
    const video = await readFile(file);
    await saveVideo(storagePath, video);
    uploaded = true;

    // Only finish it if nobody re-queued it with newer numbers meanwhile.
    const finished = await prisma.yearInReviewVideo.updateMany({
      where: { id: job.id, propsHash: job.propsHash },
      data: {
        status: "READY",
        progress: 100,
        storagePath,
        sizeBytes: video.byteLength,
        renderedAt: new Date(),
        error: null,
      },
    });
    if (finished.count === 0) {
      // Re-queued with newer numbers: the batch counts that render instead.
      await discard();
    } else {
      if (job.storagePath && job.storagePath !== storagePath) {
        await deleteVideo(job.storagePath).catch(() => {});
      }
      await countBatchOutcome(job, "ready");
    }
  } catch (error) {
    // Uploaded but never recorded: nothing would ever point at it.
    if (uploaded) await discard();
    if (flight.interrupted) {
      // Stopped on purpose (a pause, or to make way for someone's video):
      // back in the queue as it was, to start again later.
      await prisma.yearInReviewVideo.updateMany({
        where: { id: job.id, propsHash: job.propsHash, status: "RENDERING" },
        data: { status: "QUEUED", progress: 0, startedAt: null },
      });
    } else {
      console.error(
        `Everybody Eats, Served render failed for ${job.id}`,
        error,
      );
      const failed = await prisma.yearInReviewVideo.updateMany({
        where: { id: job.id, propsHash: job.propsHash },
        data: { status: "FAILED", error: errorMessage(error) },
      });
      if (failed.count > 0) await countBatchOutcome(job, "failed");
    }
  } finally {
    clearInterval(heartbeat);
    if (inFlight === flight) inFlight = null;
    await rm(workDir, { recursive: true, force: true });
  }
  return true;
}

/**
 * True when a batch video shouldn't start after all: batches were paused, or
 * a video someone asked for arrived, since it was picked.
 */
async function shouldHoldBatchWork(): Promise<boolean> {
  if ((await getRenderSettings()).paused) return true;
  const wanted = await prisma.yearInReviewVideo.count({
    where: { status: "QUEUED", bulk: false },
  });
  return wanted > 0;
}

const run = promisify(execFile);

export type RenderCapacity = {
  /** Cores a render could use if nothing held it back. */
  cores: number;
  /**
   * The CPUs this process may run on, when a render can be held to some of
   * them (Linux with `taskset`). Null elsewhere: renders then use every
   * core, at low priority.
   */
  cpus: number[] | null;
};

let capacity: Promise<RenderCapacity> | null = null;

/** How much of the server there is to render on, and whether it can be capped. */
export function getRenderCapacity(): Promise<RenderCapacity> {
  capacity ??= (async () => {
    const cores = os.availableParallelism();
    if (process.platform !== "linux") return { cores, cpus: null };
    try {
      const status = await readFile("/proc/self/status", "utf8");
      const cpus = parseCpuList(
        /^Cpus_allowed_list:\s*(.+)$/m.exec(status)?.[1] ?? "",
      );
      if (cpus.length === 0) return { cores, cpus: null };
      // Prove taskset is installed and allowed to set an affinity here.
      await run("taskset", ["-c", cpus.join(","), "true"], { timeout: 10_000 });
      // A CPU quota on the container can allow less than its CPU list does.
      return { cores: Math.min(cores, cpus.length), cpus };
    } catch (error) {
      console.warn(
        "Everybody Eats, Served: can't hold renders to a set number of cores",
        error,
      );
      return { cores, cpus: null };
    }
  })();
  return capacity;
}

let launcherDir: Promise<string> | null = null;
const launchers = new Map<string, Promise<string | null>>();

/** Writes a launcher script and proves it starts Chrome here. */
async function writeLauncher(name: string, command: string): Promise<string> {
  launcherDir ??= mkdtemp(path.join(os.tmpdir(), "served-chrome-"));
  const launcher = path.join(await launcherDir, name);
  await writeFile(launcher, `#!/bin/sh\nexec ${command} "$@"\n`, {
    mode: 0o755,
  });
  // nice or taskset may be missing, or the temp dir may not allow
  // executables: find out now rather than mid-render.
  await run(launcher, ["--version"], { timeout: 20_000 });
  return launcher;
}

/**
 * A launcher that starts Chrome Headless Shell held to `cpus` (`taskset`)
 * and at the lowest CPU priority (`nice -n 19`), or as much of that as this
 * machine allows; null when it allows neither.
 *
 * Drawing the shader backgrounds on the CPU keeps every core a render can
 * reach busy, so the cores are the cap on how much of the server it takes,
 * and the low priority means it only gets what the site isn't using on
 * those. Chrome's own child processes inherit both, which setting them after
 * launch wouldn't achieve.
 */
function browserLauncher(cpus: number[] | null): Promise<string | null> {
  const key = cpus?.join(",") ?? "";
  let launcher = launchers.get(key);
  if (!launcher) {
    launcher = (async () => {
      if (process.platform === "win32") return null;
      let chrome: string;
      try {
        const { ensureBrowser } = await import("@remotion/renderer");
        const browser = await ensureBrowser();
        if (
          browser.type !== "local-puppeteer-browser" &&
          browser.type !== "user-defined-path"
        ) {
          return null;
        }
        chrome = `'${browser.path.replaceAll("'", `'\\''`)}'`;
      } catch (error) {
        console.warn("Everybody Eats, Served: no Chrome to wrap", error);
        return null;
      }
      const attempts = [
        ...(cpus
          ? [
              [
                `chrome-cpus-${key.replaceAll(",", "-")}`,
                `taskset -c ${key} nice -n 19`,
              ],
            ]
          : []),
        ["chrome-low-priority", "nice -n 19"],
      ];
      for (const [name, wrap] of attempts) {
        try {
          return await writeLauncher(name, `${wrap} ${chrome}`);
        } catch (error) {
          console.warn(
            `Everybody Eats, Served: can't start Chrome with "${wrap}"`,
            error,
          );
        }
      }
      return null;
    })();
    launchers.set(key, launcher);
  }
  return launcher;
}

async function renderVideo({
  props,
  outputLocation,
  cpus,
  concurrency,
  cancelSignal,
  onPercent,
}: {
  props: YearInReviewProps;
  outputLocation: string;
  /** The CPUs to hold the render to; null for all of them. */
  cpus: number[] | null;
  /** Browser tabs drawing frames at once: see `renderTabs`. */
  concurrency: number;
  cancelSignal: (callback: () => void) => void;
  onPercent: (percent: number) => void;
}) {
  // Loaded on first render only: it's large and server-only.
  const { renderMedia, selectComposition } = await import("@remotion/renderer");
  const serveUrl = bundleDir();
  const browserExecutable = (await browserLauncher(cpus)) ?? undefined;
  // The backgrounds are WebGL shaders and the server has no GPU: SwiftShader
  // draws them on the CPU. Without it headless Chrome has no WebGL at all
  // and the backgrounds come out blank.
  const chromiumOptions = { gl: "swangle" } as const;
  const composition = await selectComposition({
    serveUrl,
    id: "YearInReview",
    inputProps: props,
    chromiumOptions,
    browserExecutable,
    logLevel: "warn",
  });
  await renderMedia({
    composition,
    serveUrl,
    inputProps: props,
    outputLocation,
    codec: "h264",
    pixelFormat: "yuv420p",
    // x264's own default: the smooth shader backgrounds come out clean and
    // a full video is about 11 MB. At 31 they blocked up visibly; 18 looked
    // no better for 17 MB. Keep in step with remotion.config.ts.
    crf: 23,
    imageFormat: "jpeg",
    jpegQuality: 90,
    chromiumOptions,
    browserExecutable,
    // Music and sound effects only: 128k AAC is plenty.
    audioBitrate: "128k",
    concurrency,
    cancelSignal,
    logLevel: "warn",
    onProgress: ({ progress }) => onPercent(Math.floor(progress * 100)),
    // Everybody Eats is a registered charity, under Remotion's free licence.
    licenseKey: "free-license",
  });
}
