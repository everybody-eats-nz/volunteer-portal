import { describe, expect, it } from "vitest";
import {
  averageRenderSeconds,
  batchCandidates,
  batchIsFull,
  batchScopeShifts,
  countWithShifts,
  describeBytes,
  describeDuration,
  paceCores,
  parseCpuList,
  pinnedCpus,
  renderTabs,
  readRenderSettings,
  videoState,
  yieldsToRequest,
  type BatchVideo,
} from "@/lib/year-in-review-batch";

const DESIGN = "current design";
const batchStart = new Date("2026-12-09T03:00:00Z");
const before = new Date("2026-12-08T03:00:00Z");
const during = new Date("2026-12-09T04:00:00Z");

const video = (
  status: BatchVideo["status"],
  { design = DESIGN, updatedAt = before }: Partial<BatchVideo> = {},
): BatchVideo => ({ status, design, updatedAt });

const people = [
  { userId: "new", shifts: 2 },
  { userId: "regular", shifts: 40 },
  { userId: "ready", shifts: 12 },
  { userId: "old-design", shifts: 30 },
  { userId: "failed", shifts: 5 },
  { userId: "queued", shifts: 50 },
  { userId: "rendering", shifts: 60 },
];
const videos = new Map<string, BatchVideo>([
  ["ready", video("READY")],
  ["old-design", video("READY", { design: "last year's design" })],
  ["failed", video("FAILED")],
  ["queued", video("QUEUED")],
  ["rendering", video("RENDERING")],
]);

describe("videoState", () => {
  it("is NONE without a video", () => {
    expect(videoState(undefined, DESIGN)).toBe("NONE");
  });

  it("calls a finished video out of date once the design moves on", () => {
    expect(videoState({ status: "READY", design: DESIGN }, DESIGN)).toBe(
      "READY",
    );
    expect(videoState({ status: "READY", design: "older" }, DESIGN)).toBe(
      "OUTDATED",
    );
    expect(videoState({ status: "READY", design: null }, DESIGN)).toBe(
      "OUTDATED",
    );
  });

  it("only judges the design of finished videos", () => {
    for (const status of ["QUEUED", "RENDERING", "FAILED"] as const) {
      expect(videoState({ status, design: "older" }, DESIGN)).toBe(status);
    }
  });
});

describe("batchCandidates", () => {
  const candidates = (
    scope: Parameters<typeof batchCandidates>[0],
    map: ReadonlyMap<string, BatchVideo> = videos,
  ) => batchCandidates(scope, people, map, DESIGN, batchStart);

  it("takes people with no finished video, most shifts first", () => {
    expect(candidates("MISSING")).toEqual(["regular", "failed", "new"]);
  });

  it("takes only finished videos from an older design", () => {
    expect(candidates("OUTDATED")).toEqual(["old-design"]);
  });

  it("takes everyone except videos already on their way", () => {
    expect(candidates("ALL")).toEqual([
      "regular",
      "old-design",
      "ready",
      "failed",
      "new",
    ]);
  });

  it("never takes a video made or failed since the batch began", () => {
    const sinceStart = new Map(videos);
    // Rendered by this batch, and one that failed in it: neither comes back.
    sinceStart.set("regular", video("READY", { updatedAt: during }));
    sinceStart.set("failed", video("FAILED", { updatedAt: during }));
    expect(candidates("MISSING", sinceStart)).toEqual(["new"]);
    expect(candidates("ALL", sinceStart)).toEqual([
      "old-design",
      "ready",
      "new",
    ]);
  });

  it("breaks ties on shifts the same way every time", () => {
    const tied = [
      { userId: "b", shifts: 3 },
      { userId: "a", shifts: 3 },
    ];
    expect(
      batchCandidates("MISSING", tied, new Map(), DESIGN, batchStart),
    ).toEqual(["a", "b"]);
  });
});

describe("batchCandidates with a shift cut-off", () => {
  it("leaves out anyone with fewer shifts than the cut-off", () => {
    expect(
      batchCandidates("MISSING", people, videos, DESIGN, batchStart, 5),
    ).toEqual(["regular", "failed"]);
    expect(
      batchCandidates("ALL", people, videos, DESIGN, batchStart, 31),
    ).toEqual(["regular"]);
  });

  it("takes everyone at the default of one shift", () => {
    expect(
      batchCandidates("MISSING", people, videos, DESIGN, batchStart),
    ).toEqual(
      batchCandidates("MISSING", people, videos, DESIGN, batchStart, 1),
    );
  });
});

describe("batchScopeShifts", () => {
  it("lists the shifts of who each kind of batch could take now, most first", () => {
    expect(batchScopeShifts(people, videos, DESIGN, during)).toEqual({
      MISSING: [40, 5, 2],
      OUTDATED: [30],
      ALL: [40, 30, 12, 5, 2],
    });
  });

  it("counts them for any cut-off", () => {
    const { MISSING, ALL } = batchScopeShifts(people, videos, DESIGN, during);
    expect(countWithShifts(MISSING, 1)).toBe(3);
    expect(countWithShifts(MISSING, 5)).toBe(2);
    expect(countWithShifts(ALL, 13)).toBe(2);
    expect(countWithShifts(ALL, 100)).toBe(0);
  });
});

describe("batchIsFull", () => {
  const batch = { size: 10, started: 4, cancelledAt: null };

  it("keeps taking people until it has started as many as asked", () => {
    expect(batchIsFull(batch)).toBe(false);
    expect(batchIsFull({ ...batch, started: 10 })).toBe(true);
  });

  it("takes no one new once it's stopped", () => {
    expect(batchIsFull({ ...batch, cancelledAt: during })).toBe(true);
  });
});

describe("paceCores", () => {
  it("holds a gentle video to one core", () => {
    expect(paceCores("gentle", 8)).toBe(1);
  });

  it("uses half the cores when steady and all but one when fast", () => {
    expect(paceCores("steady", 4)).toBe(2);
    expect(paceCores("fast", 4)).toBe(3);
    expect(paceCores("steady", 5)).toBe(2);
  });

  it("always leaves the site a core when there's more than one", () => {
    for (const cores of [2, 3, 4, 8, 16]) {
      for (const pace of ["gentle", "steady", "fast"] as const) {
        expect(paceCores(pace, cores)).toBeLessThan(cores);
      }
    }
  });

  it("always renders on at least one core", () => {
    for (const pace of ["gentle", "steady", "fast"] as const) {
      expect(paceCores(pace, 1)).toBe(1);
      expect(paceCores(pace, 0)).toBe(1);
    }
  });
});

describe("renderTabs", () => {
  it("draws in a tab per two cores, between one and four", () => {
    expect(renderTabs(1)).toBe(1);
    expect(renderTabs(3)).toBe(1);
    expect(renderTabs(4)).toBe(2);
    expect(renderTabs(32)).toBe(4);
  });
});

describe("parseCpuList", () => {
  it("reads single CPUs and ranges", () => {
    expect(parseCpuList("0-3")).toEqual([0, 1, 2, 3]);
    expect(parseCpuList("0-1,4,6-7\n")).toEqual([0, 1, 4, 6, 7]);
    expect(parseCpuList("5")).toEqual([5]);
  });

  it("gives nothing for a list it can't read", () => {
    expect(parseCpuList("")).toEqual([]);
    expect(parseCpuList("all")).toEqual([]);
    expect(parseCpuList("3-1")).toEqual([]);
    expect(parseCpuList("0-3,x")).toEqual([]);
  });
});

describe("pinnedCpus", () => {
  it("takes the last of the allowed CPUs", () => {
    expect(pinnedCpus([0, 1, 2, 3], 2)).toEqual([2, 3]);
    expect(pinnedCpus([4, 5, 6, 7], 1)).toEqual([7]);
  });

  it("pins nothing when the render gets every CPU", () => {
    expect(pinnedCpus([0, 1], 2)).toBeNull();
    expect(pinnedCpus([0], 1)).toBeNull();
    expect(pinnedCpus([0, 1], 0)).toBeNull();
  });
});

describe("readRenderSettings", () => {
  it("defaults to running at the steady pace", () => {
    expect(readRenderSettings(undefined)).toEqual({
      paused: false,
      pace: "steady",
    });
    expect(readRenderSettings("not json")).toEqual({
      paused: false,
      pace: "steady",
    });
    expect(readRenderSettings("null")).toEqual({
      paused: false,
      pace: "steady",
    });
  });

  it("reads what an admin saved", () => {
    expect(readRenderSettings('{"paused":true,"pace":"gentle"}')).toEqual({
      paused: true,
      pace: "gentle",
    });
  });

  it("ignores a pace it doesn't know, and never pauses by accident", () => {
    expect(readRenderSettings('{"paused":"yes","pace":"ludicrous"}')).toEqual({
      paused: false,
      pace: "steady",
    });
  });
});

describe("averageRenderSeconds", () => {
  const at = (seconds: number) =>
    new Date(batchStart.getTime() + seconds * 1000);

  it("is null with nothing to go on", () => {
    expect(averageRenderSeconds([])).toBeNull();
    expect(
      averageRenderSeconds([{ startedAt: null, renderedAt: at(10) }]),
    ).toBeNull();
  });

  it("averages finished renders and ignores impossible ones", () => {
    expect(
      averageRenderSeconds([
        { startedAt: at(0), renderedAt: at(300) },
        { startedAt: at(0), renderedAt: at(420) },
        // Started after it finished: a requeue left a newer start time.
        { startedAt: at(500), renderedAt: at(100) },
      ]),
    ).toBe(360);
  });
});

describe("describeDuration", () => {
  it("rounds to the precision an estimate deserves", () => {
    expect(describeDuration(20)).toBe("about 1 min");
    expect(describeDuration(25 * 60)).toBe("about 25 min");
    expect(describeDuration(150 * 60)).toBe("about 2.5 hr");
    expect(describeDuration(30 * 3600)).toBe("about 30 hr");
    expect(describeDuration(160 * 3600)).toBe("about 6.5 days");
    expect(describeDuration(40 * 86400)).toBe("about 40 days");
  });
});

describe("describeBytes", () => {
  it("uses MB below a gigabyte and GB above", () => {
    expect(describeBytes(43 * 1024 * 1024)).toBe("43 MB");
    expect(describeBytes(3.7 * 1024 ** 3)).toBe("3.7 GB");
    expect(describeBytes(68 * 1024 ** 3)).toBe("68 GB");
  });
});

describe("yieldsToRequest", () => {
  it("stops a batch video that's under half done", () => {
    expect(yieldsToRequest({ bulk: true, progress: 0 })).toBe(true);
    expect(yieldsToRequest({ bulk: true, progress: 49 })).toBe(true);
  });

  it("lets a batch video that's half done or more finish", () => {
    expect(yieldsToRequest({ bulk: true, progress: 50 })).toBe(false);
    expect(yieldsToRequest({ bulk: true, progress: 95 })).toBe(false);
  });

  it("never stops a video someone asked for", () => {
    expect(yieldsToRequest({ bulk: false, progress: 0 })).toBe(false);
    expect(yieldsToRequest({ bulk: false, progress: 10 })).toBe(false);
  });
});
