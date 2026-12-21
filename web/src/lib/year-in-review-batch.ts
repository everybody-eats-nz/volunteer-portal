/**
 * The rules behind making Everybody Eats, Served videos in batches: who a
 * batch takes next, when it's finished, how hard a render may work the
 * server. Pure, so it's unit tested and shared by the render loop
 * (`year-in-review-render.server.ts`) and the admin page.
 */

/** How much of the server a batch video may use while it renders. */
export const RENDER_PACES = ["gentle", "steady", "fast"] as const;
export type RenderPace = (typeof RENDER_PACES)[number];

export type RenderSettings = {
  /** Batches hold until an admin resumes them. Requested videos still render. */
  paused: boolean;
  pace: RenderPace;
};

export const DEFAULT_RENDER_SETTINGS: RenderSettings = {
  paused: false,
  pace: "steady",
};

/**
 * The stored render settings, falling back field by field: a bad row can
 * never pause batches by accident or stop a video being made.
 */
export function readRenderSettings(stored: string | undefined): RenderSettings {
  let raw: { paused?: unknown; pace?: unknown } = {};
  try {
    raw = JSON.parse(stored ?? "") ?? {};
  } catch {
    // Missing or unreadable: the defaults.
  }
  return {
    paused: raw.paused === true,
    pace: RENDER_PACES.includes(raw.pace as RenderPace)
      ? (raw.pace as RenderPace)
      : DEFAULT_RENDER_SETTINGS.pace,
  };
}

/**
 * Cores of the server a video may render on at each pace. Drawing the shader
 * backgrounds keeps every core a render can reach busy however few frames it
 * draws at once, so the cores it's held to are the real lever on how much of
 * the server a video takes (and, inversely, how long it takes). No pace takes
 * every core while there's more than one: the site always keeps one.
 */
export function paceCores(pace: RenderPace, cores: number): number {
  const available = Math.max(1, Math.floor(cores));
  if (pace === "gentle") return 1;
  if (pace === "fast") return Math.max(1, available - 1);
  return Math.max(1, Math.floor(available / 2));
}

/**
 * The pace of a video someone asked for: they're watching a progress bar, so
 * it gets all the server can spare whatever pace batches are set to.
 */
export const REQUESTED_PACE: RenderPace = "fast";

/**
 * Browser tabs that draw frames at once on `cores` cores. More tabs than
 * this only queue behind the shader drawing they all share.
 */
export function renderTabs(cores: number): number {
  return Math.min(4, Math.max(1, Math.floor(cores / 2)));
}

/**
 * The CPU numbers in a Linux CPU list, as `/proc/self/status` gives the ones
 * a process may run on: "0-3,8" is 0, 1, 2, 3 and 8. Anything unreadable
 * gives none, which callers take as "can't hold a render to cores".
 */
export function parseCpuList(list: string): number[] {
  const cpus = new Set<number>();
  for (const part of list.trim().split(",")) {
    const range = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
    if (!range) return [];
    const first = Number(range[1]);
    const last = Number(range[2] ?? range[1]);
    if (last < first || last - first > 4096) return [];
    for (let cpu = first; cpu <= last; cpu++) cpus.add(cpu);
  }
  return [...cpus].sort((a, b) => a - b);
}

/**
 * Which of the CPUs it's allowed a render is held to: the last `count`, so
 * every render lands on the same ones and the rest stay clear for the site.
 * Null when that's all of them, and there's nothing to hold it to.
 */
export function pinnedCpus(allowed: number[], count: number): number[] | null {
  if (count < 1 || count >= allowed.length) return null;
  return allowed.slice(-count);
}

/**
 * A batch video this far along is left to finish when someone asks for
 * theirs: finishing it is quicker than starting it again later.
 */
export const INTERRUPT_BELOW_PERCENT = 50;

/**
 * True when the render under way should stop and go back in the queue
 * because someone is now waiting on a video of their own. Only batch work
 * gives way, and only while it's under half done.
 */
export function yieldsToRequest(render: {
  bulk: boolean;
  progress: number;
}): boolean {
  return render.bulk && render.progress < INTERRUPT_BELOW_PERCENT;
}

export type VideoStatus = "QUEUED" | "RENDERING" | "READY" | "FAILED";

/** Where one person's video stands, as the admin page shows it. */
export type VideoState =
  /** No video has been asked for. */
  | "NONE"
  | "QUEUED"
  | "RENDERING"
  | "READY"
  /** Finished, but made before the current design. */
  | "OUTDATED"
  | "FAILED";

export const VIDEO_STATES: VideoState[] = [
  "READY",
  "OUTDATED",
  "RENDERING",
  "QUEUED",
  "FAILED",
  "NONE",
];

export function videoState(
  video: { status: VideoStatus; design: string | null } | undefined,
  design: string,
): VideoState {
  if (!video) return "NONE";
  if (video.status === "READY" && video.design !== design) return "OUTDATED";
  return video.status;
}

export const BATCH_SCOPES = ["MISSING", "OUTDATED", "ALL"] as const;
export type BatchScope = (typeof BATCH_SCOPES)[number];

/** The most videos one batch can ask for. */
export const MAX_BATCH_SIZE = 5000;

export type BatchPerson = { userId: string; shifts: number };
export type BatchVideo = {
  status: VideoStatus;
  design: string | null;
  updatedAt: Date;
};

/** The most a batch's shift cut-off can be: one shift a day all year. */
export const MAX_MIN_SHIFTS = 366;

/**
 * Who a batch could take next, in order: most shifts first, since the
 * regulars are the likeliest to open theirs. Leaves out anyone with fewer
 * than `minShifts` shifts that year. Skips anyone whose video is already on
 * its way, and anyone whose video was made (or failed) since the batch began,
 * so a batch never renders the same person twice or retries a failure on a
 * loop.
 */
export function batchCandidates(
  scope: BatchScope,
  people: BatchPerson[],
  videos: ReadonlyMap<string, BatchVideo>,
  design: string,
  since: Date,
  minShifts = 1,
): string[] {
  return eligible(scope, people, videos, design, since, minShifts).map(
    (person) => person.userId,
  );
}

function eligible(
  scope: BatchScope,
  people: BatchPerson[],
  videos: ReadonlyMap<string, BatchVideo>,
  design: string,
  since: Date,
  minShifts: number,
): BatchPerson[] {
  return people
    .filter(({ userId, shifts }) => {
      if (shifts < minShifts) return false;
      const video = videos.get(userId);
      if (video) {
        if (video.status === "QUEUED" || video.status === "RENDERING") {
          return false;
        }
        if (video.updatedAt.getTime() >= since.getTime()) return false;
      }
      if (scope === "ALL") return true;
      const state = videoState(video, design);
      return scope === "MISSING"
        ? state === "NONE" || state === "FAILED"
        : state === "OUTDATED";
    })
    .sort((a, b) => b.shifts - a.shifts || a.userId.localeCompare(b.userId));
}

/**
 * The shifts of each person every kind of batch could take right now, most
 * first, so the admin page can count them for any shift cut-off without
 * asking again.
 */
export function batchScopeShifts(
  people: BatchPerson[],
  videos: ReadonlyMap<string, BatchVideo>,
  design: string,
  now: Date = new Date(),
): Record<BatchScope, number[]> {
  // A batch starting now has made nothing yet, so only in-flight videos drop out.
  const since = new Date(now.getTime() + 1);
  const shifts = (scope: BatchScope) =>
    eligible(scope, people, videos, design, since, 1).map((p) => p.shifts);
  return {
    MISSING: shifts("MISSING"),
    OUTDATED: shifts("OUTDATED"),
    ALL: shifts("ALL"),
  };
}

/** How many of `shifts` (from {@link batchScopeShifts}) did at least `minShifts`. */
export function countWithShifts(shifts: number[], minShifts: number): number {
  return shifts.filter((n) => n >= minShifts).length;
}

/**
 * True once a batch will start no more videos: it was stopped, or it has
 * handed over as many as were asked for.
 */
export function batchIsFull(batch: {
  size: number;
  started: number;
  cancelledAt: Date | null;
}): boolean {
  return batch.cancelledAt !== null || batch.started >= batch.size;
}

/**
 * Seconds a video takes to render, averaged over recent finished ones, for
 * the time-left estimate. Null until there's one to go on.
 */
export function averageRenderSeconds(
  renders: { startedAt: Date | null; renderedAt: Date | null }[],
): number | null {
  const seconds = renders
    .filter((r) => r.startedAt && r.renderedAt)
    .map((r) => (r.renderedAt!.getTime() - r.startedAt!.getTime()) / 1000)
    // A requeue can leave a start time later than the finish it replaced.
    .filter((s) => s > 0);
  if (seconds.length === 0) return null;
  return Math.round(seconds.reduce((sum, s) => sum + s, 0) / seconds.length);
}

/** "about 25 min", "about 3 hr", "about 6.5 days", for a time-left estimate. */
export function describeDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `about ${minutes} min`;
  const hours = minutes / 60;
  if (hours < 10) return `about ${Math.round(hours * 2) / 2} hr`;
  if (hours < 48) return `about ${Math.round(hours)} hr`;
  const days = hours / 24;
  return `about ${days < 10 ? Math.round(days * 2) / 2 : Math.round(days)} days`;
}

/**
 * What a full-length video weighs when none has been measured yet: the
 * render settings come out at about 11 MB (see `renderVideo`).
 */
export const TYPICAL_VIDEO_BYTES = 11 * 1024 * 1024;

/** "850 MB", "12.4 GB": storage, to the precision an estimate deserves. */
export function describeBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 1000) return `${Math.max(1, Math.round(mb))} MB`;
  const gb = mb / 1024;
  return `${gb < 10 ? gb.toFixed(1) : Math.round(gb)} GB`;
}
