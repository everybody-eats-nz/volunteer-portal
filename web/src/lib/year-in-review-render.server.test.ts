import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn(),
    yearInReviewBatch: { findFirst: vi.fn(), create: vi.fn() },
  };
  return {
    tx,
    prisma: {
      $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)),
      yearInReviewBatch: {
        findFirst: vi.fn(),
        updateMany: vi.fn(),
      },
      yearInReviewVideo: {
        findFirst: vi.fn(),
        updateMany: vi.fn(),
      },
    },
  };
});

const settings = vi.hoisted(() => ({
  getRenderSettings: vi.fn(),
  saveRenderSettings: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));
vi.mock("@/lib/year-in-review-settings", () => settings);
vi.mock("@/lib/year-in-review.server", () => ({
  getVolunteerYearInReview: vi.fn(),
  listYearInReviewShiftCounts: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/year-in-review-video-storage.server", () => ({
  deleteVideo: vi.fn(),
  saveVideo: vi.fn(),
}));

import {
  nextJob,
  startBatch,
  stopBatch,
} from "@/lib/year-in-review-render.server";

const running = { paused: false, pace: "steady" as const };

beforeEach(() => {
  vi.clearAllMocks();
  settings.getRenderSettings.mockResolvedValue(running);
  db.prisma.yearInReviewBatch.findFirst.mockResolvedValue(null);
  db.prisma.yearInReviewVideo.findFirst.mockResolvedValue(null);
});

describe("startBatch", () => {
  const input = {
    year: 2026,
    scope: "MISSING" as const,
    size: 25,
    minShifts: 5,
    adminId: "admin-1",
  };

  it("opens a batch when none is open", async () => {
    const created = { id: "batch-1" };
    db.tx.yearInReviewBatch.findFirst.mockResolvedValue(null);
    db.tx.yearInReviewBatch.create.mockResolvedValue(created);

    await expect(startBatch(input)).resolves.toBe(created);
    expect(db.tx.yearInReviewBatch.create).toHaveBeenCalledWith({
      data: {
        year: 2026,
        scope: "MISSING",
        size: 25,
        minShifts: 5,
        createdById: "admin-1",
      },
    });
  });

  it("refuses while another batch is open", async () => {
    db.tx.yearInReviewBatch.findFirst.mockResolvedValue({ id: "open" });

    await expect(startBatch(input)).resolves.toBeNull();
    expect(db.tx.yearInReviewBatch.create).not.toHaveBeenCalled();
  });

  it("takes the lock before looking for an open batch", async () => {
    db.tx.yearInReviewBatch.findFirst.mockResolvedValue(null);
    db.tx.yearInReviewBatch.create.mockResolvedValue({ id: "batch-1" });

    await startBatch(input);
    expect(db.tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      db.tx.yearInReviewBatch.findFirst.mock.invocationCallOrder[0],
    );
  });
});

describe("stopBatch", () => {
  it("closes the batch and lets go of the video it had started", async () => {
    db.prisma.yearInReviewBatch.updateMany.mockResolvedValue({ count: 1 });

    await expect(stopBatch("batch-1")).resolves.toBe(true);

    const closed = db.prisma.yearInReviewBatch.updateMany.mock.calls[0][0];
    expect(closed.where).toEqual({ id: "batch-1", finishedAt: null });
    expect(closed.data.cancelledAt).toBeInstanceOf(Date);
    expect(closed.data.finishedAt).toBe(closed.data.cancelledAt);
    // Let go, not deleted or failed: the video still finishes, uncounted.
    expect(db.prisma.yearInReviewVideo.updateMany).toHaveBeenCalledWith({
      where: { batchId: "batch-1" },
      data: { batchId: null },
    });
  });

  it("does nothing to a batch that already finished", async () => {
    db.prisma.yearInReviewBatch.updateMany.mockResolvedValue({ count: 0 });

    await expect(stopBatch("batch-1")).resolves.toBe(false);
    expect(db.prisma.yearInReviewVideo.updateMany).not.toHaveBeenCalled();
  });
});

describe("nextJob", () => {
  const requested = { id: "requested", bulk: false };
  const queuedByBatch = { id: "batch-video", bulk: true };
  /** Answers by which queue was asked for: requested videos or batch ones. */
  const queues = (jobs: { requested?: object; batch?: object }) =>
    db.prisma.yearInReviewVideo.findFirst.mockImplementation(
      ({ where }: { where: { bulk: boolean } }) =>
        Promise.resolve((where.bulk ? jobs.batch : jobs.requested) ?? null),
    );

  it("takes a video someone asked for before any batch video", async () => {
    queues({ requested, batch: queuedByBatch });

    await expect(nextJob()).resolves.toBe(requested);
    expect(db.prisma.yearInReviewVideo.findFirst).toHaveBeenCalledTimes(1);
  });

  it("takes a requested video even while batches are paused", async () => {
    settings.getRenderSettings.mockResolvedValue({ ...running, paused: true });
    queues({ requested, batch: queuedByBatch });

    await expect(nextJob()).resolves.toBe(requested);
  });

  it("holds batch videos while batches are paused", async () => {
    settings.getRenderSettings.mockResolvedValue({ ...running, paused: true });
    queues({ batch: queuedByBatch });

    await expect(nextJob()).resolves.toBeNull();
    // Neither a queued batch video nor a new person from the open batch.
    expect(db.prisma.yearInReviewVideo.findFirst).toHaveBeenCalledTimes(1);
    expect(db.prisma.yearInReviewBatch.findFirst).not.toHaveBeenCalled();
  });

  it("takes a queued batch video once nobody is waiting", async () => {
    queues({ batch: queuedByBatch });

    await expect(nextJob()).resolves.toBe(queuedByBatch);
  });

  it("has nothing to do with an empty queue and no open batch", async () => {
    await expect(nextJob()).resolves.toBeNull();
    expect(db.prisma.yearInReviewBatch.findFirst).toHaveBeenCalledTimes(1);
  });

  it("picks up a render whose process stopped touching it", async () => {
    await nextJob();

    const { where } = db.prisma.yearInReviewVideo.findFirst.mock.calls[0][0];
    expect(where.OR).toEqual([
      { status: "QUEUED" },
      { status: "RENDERING", updatedAt: { lt: expect.any(Date) } },
    ]);
    // Two minutes without a heartbeat, not a moment sooner.
    const lapsed = Date.now() - where.OR[1].updatedAt.lt.getTime();
    expect(lapsed).toBeGreaterThanOrEqual(120_000);
    expect(lapsed).toBeLessThan(125_000);
  });
});
