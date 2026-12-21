import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { subMonths } from "date-fns";
import {
  ARCHIVE_THRESHOLDS,
  effectiveLastActivity,
  whereNeverMigrated,
  whereNeverActivatedNudge,
  whereNeverActivatedArchive,
  getInactiveWarningCandidates,
  getInactiveArchiveCandidates,
  consumeExtensionToken,
  archiveUser,
  archiveUsers,
  getArchiveImpact,
  filterCategoryCandidates,
  runCategoryAction,
} from "./archive-service";
import { prisma } from "./prisma";

const emailMocks = vi.hoisted(() => ({
  sendFirstShiftNudge: vi.fn(),
  sendArchiveWarning: vi.fn(),
}));
vi.mock("./email-service", () => ({
  getEmailService: () => emailMocks,
}));

type RawUserRow = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  name: string | null;
  createdAt: Date;
  isMigrated: boolean;
  profileCompleted: boolean;
  archiveExtendedUntil: Date | null;
  archiveWarningSentAt: Date | null;
  lastConfirmedShiftAt: Date | null;
};

const baseUser: Omit<RawUserRow, "id"> = {
  email: "v@example.com",
  firstName: "V",
  lastName: null,
  name: "V",
  createdAt: new Date("2024-01-01"),
  isMigrated: false,
  profileCompleted: true,
  archiveExtendedUntil: null,
  archiveWarningSentAt: null,
  lastConfirmedShiftAt: null,
};

function row(id: string, overrides: Partial<RawUserRow>): RawUserRow {
  return { ...baseUser, id, ...overrides };
}

describe("archive-service", () => {
  describe("effectiveLastActivity", () => {
    it("returns null when both are null", () => {
      expect(effectiveLastActivity(null, null)).toBeNull();
    });

    it("returns lastConfirmedShiftAt when extension is null", () => {
      const d = new Date("2025-06-01");
      expect(effectiveLastActivity(d, null)).toBe(d);
    });

    it("returns archiveExtendedUntil when shift is null", () => {
      const d = new Date("2025-06-01");
      expect(effectiveLastActivity(null, d)).toBe(d);
    });

    it("returns the later of the two", () => {
      const older = new Date("2025-01-01");
      const newer = new Date("2025-06-01");
      expect(effectiveLastActivity(older, newer)).toBe(newer);
      expect(effectiveLastActivity(newer, older)).toBe(newer);
    });
  });

  describe("where-clause helpers", () => {
    const now = new Date("2026-01-01T00:00:00Z");

    it("whereNeverMigrated filters migrated+incomplete volunteers and protects manual/regular activity", () => {
      const w = whereNeverMigrated();
      expect(w).toMatchObject({
        role: "VOLUNTEER",
        archivedAt: null,
        isMigrated: true,
        profileCompleted: false,
        signups: { none: { status: "CONFIRMED" } },
        regularVolunteers: {
          none: { isActive: true, isPausedByUser: false },
        },
      });
    });

    it("whereNeverActivatedNudge uses the 1-month cutoff and excludes manual/regular activity", () => {
      const w = whereNeverActivatedNudge(now);
      const expectedCutoff = subMonths(
        now,
        ARCHIVE_THRESHOLDS.NEVER_ACTIVATED_NUDGE_MONTHS
      );
      expect(w).toMatchObject({
        role: "VOLUNTEER",
        archivedAt: null,
        isMigrated: false,
        firstShiftNudgeSentAt: null,
        signups: { none: { status: "CONFIRMED" } },
        regularVolunteers: {
          none: { isActive: true, isPausedByUser: false },
        },
      });
      expect((w.createdAt as { lte: Date }).lte).toEqual(expectedCutoff);
    });

    it("whereNeverActivatedArchive uses the 3-month cutoff and excludes manual/regular activity", () => {
      const w = whereNeverActivatedArchive(now);
      const expectedCutoff = subMonths(
        now,
        ARCHIVE_THRESHOLDS.NEVER_ACTIVATED_ARCHIVE_MONTHS
      );
      expect((w.createdAt as { lte: Date }).lte).toEqual(expectedCutoff);
      expect(w).toMatchObject({
        role: "VOLUNTEER",
        archivedAt: null,
        isMigrated: false,
        signups: { none: { status: "CONFIRMED" } },
        regularVolunteers: {
          none: { isActive: true, isPausedByUser: false },
        },
      });
    });
  });

  describe("getInactiveWarningCandidates", () => {
    const now = new Date("2026-04-17T00:00:00Z");
    const warningCutoff = subMonths(
      now,
      ARCHIVE_THRESHOLDS.INACTIVE_WARNING_MONTHS
    );

    beforeEach(() => {
      // Reset the raw-query mock before each test
      // Replace the raw-query method with a fresh mock. Cast through unknown
      // because the Prisma client type has a complex overloaded signature.
      (prisma as unknown as { $queryRaw: unknown }).$queryRaw = vi.fn();
    });

    it("returns users whose last activity is older than the 11mo cutoff and not yet warned", async () => {
      const oldActivity = subMonths(now, 12);
      const recentActivity = subMonths(now, 3);

      // @ts-expect-error - test mock
      prisma.$queryRaw.mockResolvedValueOnce([
        row("old", { lastConfirmedShiftAt: oldActivity }),
        row("recent", { lastConfirmedShiftAt: recentActivity }),
      ]);

      const result = await getInactiveWarningCandidates(now);
      expect(result.map((u) => u.id)).toEqual(["old"]);
      expect(result[0].effectiveLastActivityAt).toEqual(oldActivity);
    });

    it("skips users who already got a warning after their last activity", async () => {
      const oldActivity = subMonths(now, 12);
      const warnedAfter = subMonths(now, 11);

      // @ts-expect-error - test mock
      prisma.$queryRaw.mockResolvedValueOnce([
        row("warned", {
          lastConfirmedShiftAt: oldActivity,
          archiveWarningSentAt: warnedAfter,
        }),
      ]);

      expect(await getInactiveWarningCandidates(now)).toEqual([]);
    });

    it("re-warns if the warning predates a newer activity", async () => {
      const newShift = subMonths(now, 12); // still past the warning cutoff
      const oldWarning = subMonths(now, 14); // before the shift

      // @ts-expect-error - test mock
      prisma.$queryRaw.mockResolvedValueOnce([
        row("re-warn", {
          lastConfirmedShiftAt: newShift,
          archiveWarningSentAt: oldWarning,
        }),
      ]);

      const result = await getInactiveWarningCandidates(now);
      expect(result.map((u) => u.id)).toEqual(["re-warn"]);
    });

    it("uses archiveExtendedUntil as a synthetic last activity when newer than the shift", async () => {
      const oldShift = subMonths(now, 13);
      const extendedRecent = subMonths(now, 2);

      // @ts-expect-error - test mock
      prisma.$queryRaw.mockResolvedValueOnce([
        row("extended", {
          lastConfirmedShiftAt: oldShift,
          archiveExtendedUntil: extendedRecent,
        }),
      ]);

      expect(await getInactiveWarningCandidates(now)).toEqual([]);
    });

    it("skips users who have never had a confirmed shift (handled by never-activated rule)", async () => {
      // @ts-expect-error - test mock
      prisma.$queryRaw.mockResolvedValueOnce([
        row("unactivated", { lastConfirmedShiftAt: null }),
      ]);

      expect(await getInactiveWarningCandidates(now)).toEqual([]);
    });

    it("skips migrated users who never completed setup (they go through never-migrated)", async () => {
      // @ts-expect-error - test mock
      prisma.$queryRaw.mockResolvedValueOnce([
        row("unmigrated", {
          isMigrated: true,
          profileCompleted: false,
          lastConfirmedShiftAt: subMonths(now, 13),
        }),
      ]);

      expect(await getInactiveWarningCandidates(now)).toEqual([]);
    });

    it("uses warningCutoff = now - 11 months", () => {
      expect(warningCutoff).toEqual(subMonths(now, 11));
    });
  });

  describe("getInactiveArchiveCandidates", () => {
    const now = new Date("2026-04-17T00:00:00Z");

    beforeEach(() => {
      // Replace the raw-query method with a fresh mock. Cast through unknown
      // because the Prisma client type has a complex overloaded signature.
      (prisma as unknown as { $queryRaw: unknown }).$queryRaw = vi.fn();
    });

    it("requires the warning to be at least WARNING_TO_ARCHIVE_MIN_DAYS old", async () => {
      const oldActivity = subMonths(now, 13);
      const recentWarning = new Date(
        now.getTime() -
          (ARCHIVE_THRESHOLDS.WARNING_TO_ARCHIVE_MIN_DAYS - 1) *
            24 *
            60 *
            60 *
            1000
      );

      // @ts-expect-error - test mock
      prisma.$queryRaw.mockResolvedValueOnce([
        row("recent-warn", {
          lastConfirmedShiftAt: oldActivity,
          archiveWarningSentAt: recentWarning,
        }),
      ]);

      // The warning is too recent (<30 days) — don't archive yet
      expect(await getInactiveArchiveCandidates(now)).toEqual([]);
    });

    it("archives users whose activity is past the 12mo cutoff AND warning is old enough", async () => {
      const oldActivity = subMonths(now, 13);
      const oldEnoughWarning = new Date(
        now.getTime() -
          (ARCHIVE_THRESHOLDS.WARNING_TO_ARCHIVE_MIN_DAYS + 1) *
            24 *
            60 *
            60 *
            1000
      );

      // @ts-expect-error - test mock
      prisma.$queryRaw.mockResolvedValueOnce([
        row("archive-me", {
          lastConfirmedShiftAt: oldActivity,
          archiveWarningSentAt: oldEnoughWarning,
        }),
      ]);

      const result = await getInactiveArchiveCandidates(now);
      expect(result.map((u) => u.id)).toEqual(["archive-me"]);
    });

    it("does not archive users who were never warned", async () => {
      const oldActivity = subMonths(now, 13);

      // @ts-expect-error - test mock
      prisma.$queryRaw.mockResolvedValueOnce([
        row("no-warning", {
          lastConfirmedShiftAt: oldActivity,
          archiveWarningSentAt: null,
        }),
      ]);

      expect(await getInactiveArchiveCandidates(now)).toEqual([]);
    });
  });

  describe("consumeExtensionToken", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-04-17T00:00:00Z"));
      // @ts-expect-error - test mocks the Prisma singleton
      prisma.user = {
        findUnique: vi.fn(),
      };
      prisma.$transaction = vi.fn().mockResolvedValue(undefined) as unknown as typeof prisma.$transaction;
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("returns null for unknown tokens", async () => {
      // @ts-expect-error - test mock
      prisma.user.findUnique.mockResolvedValueOnce(null);
      expect(await consumeExtensionToken("nope")).toBeNull();
    });

    it("returns null for expired tokens", async () => {
      // @ts-expect-error - test mock
      prisma.user.findUnique.mockResolvedValueOnce({
        id: "u1",
        archiveExtensionTokenExpiresAt: new Date("2026-04-01T00:00:00Z"),
        archivedAt: null,
      });
      expect(await consumeExtensionToken("expired")).toBeNull();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("returns null when the account is already archived", async () => {
      // @ts-expect-error - test mock
      prisma.user.findUnique.mockResolvedValueOnce({
        id: "u1",
        archiveExtensionTokenExpiresAt: new Date("2026-06-01T00:00:00Z"),
        archivedAt: new Date(),
      });
      expect(await consumeExtensionToken("archived-user")).toBeNull();
    });

    it("returns the userId and runs the update transaction for a valid token", async () => {
      // @ts-expect-error - test mock
      prisma.user.findUnique.mockResolvedValueOnce({
        id: "u1",
        archiveExtensionTokenExpiresAt: new Date("2026-06-01T00:00:00Z"),
        archivedAt: null,
      });
      expect(await consumeExtensionToken("valid")).toBe("u1");
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });
  });

  describe("archiveUsers", () => {
    let tx: {
      user: { updateManyAndReturn: ReturnType<typeof vi.fn> };
      archiveLog: { createMany: ReturnType<typeof vi.fn> };
    };

    beforeEach(() => {
      tx = {
        user: { updateManyAndReturn: vi.fn() },
        archiveLog: { createMany: vi.fn() },
      };
      prisma.$transaction = vi.fn((fn: (t: typeof tx) => unknown) =>
        fn(tx)
      ) as unknown as typeof prisma.$transaction;
    });

    it("archives only active volunteers and logs exactly those", async () => {
      tx.user.updateManyAndReturn.mockResolvedValueOnce([
        { id: "u1" },
        { id: "u3" },
      ]);

      const archived = await archiveUsers({
        userIds: ["u1", "u2", "u3"],
        reason: "MANUAL",
        triggerSource: "MANUAL",
        actorId: "admin-1",
        note: "Oldest profiles",
      });

      expect(archived).toEqual(["u1", "u3"]);
      expect(tx.user.updateManyAndReturn).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: { in: ["u1", "u2", "u3"] },
            role: "VOLUNTEER",
            archivedAt: null,
          },
          data: expect.objectContaining({
            archiveReason: "MANUAL",
            archivedBy: "admin-1",
            archiveExtensionToken: null,
          }),
        })
      );
      expect(tx.archiveLog.createMany).toHaveBeenCalledWith({
        data: ["u1", "u3"].map((userId) => ({
          userId,
          eventType: "ARCHIVED",
          reason: "MANUAL",
          triggerSource: "MANUAL",
          actorId: "admin-1",
          note: "Oldest profiles",
        })),
      });
    });

    it("writes no log when nothing was archivable", async () => {
      tx.user.updateManyAndReturn.mockResolvedValueOnce([]);
      const archived = await archiveUsers({
        userIds: ["admin"],
        reason: "MANUAL",
        triggerSource: "MANUAL",
      });
      expect(archived).toEqual([]);
      expect(tx.archiveLog.createMany).not.toHaveBeenCalled();
    });

    it("archiveUser goes through the same guarded write", async () => {
      tx.user.updateManyAndReturn.mockResolvedValueOnce([]);
      const archived = await archiveUser({
        userId: "an-admin",
        reason: "MANUAL",
        triggerSource: "MANUAL",
      });
      // An admin (or already-archived user) is left alone, not archived.
      expect(archived).toBe(false);
      expect(tx.user.updateManyAndReturn).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: { in: ["an-admin"] },
            role: "VOLUNTEER",
            archivedAt: null,
          },
        })
      );
      expect(tx.archiveLog.createMany).not.toHaveBeenCalled();
    });

    it("skips the database entirely for an empty selection", async () => {
      expect(
        await archiveUsers({
          userIds: [],
          reason: "MANUAL",
          triggerSource: "MANUAL",
        })
      ).toEqual([]);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe("getArchiveImpact", () => {
    it("merges per-user counts and omits users with nothing booked", async () => {
      const signupGroupBy = vi
        .fn()
        .mockResolvedValueOnce([{ userId: "u1", _count: { _all: 2 } }])
        .mockResolvedValueOnce([
          { userId: "u1", _count: { _all: 1 } },
          { userId: "u2", _count: { _all: 3 } },
        ]);
      // @ts-expect-error - test mocks the Prisma singleton
      prisma.signup = { groupBy: signupGroupBy };
      // @ts-expect-error - test mocks the Prisma singleton
      prisma.regularVolunteer = {
        groupBy: vi
          .fn()
          .mockResolvedValueOnce([{ userId: "u2", _count: { _all: 1 } }]),
      };

      const impact = await getArchiveImpact(["u1", "u2", "u3"]);

      expect(Object.fromEntries(impact)).toEqual({
        u1: { upcomingConfirmed: 2, upcomingPending: 1, activeRegulars: 0 },
        u2: { upcomingConfirmed: 0, upcomingPending: 3, activeRegulars: 1 },
      });
      expect(signupGroupBy).toHaveBeenCalledTimes(2);
    });
  });

  describe("filterCategoryCandidates", () => {
    it("re-applies the category rule to the selected ids only", async () => {
      const findMany = vi.fn().mockResolvedValueOnce([{ id: "u2" }]);
      // @ts-expect-error - test mocks the Prisma singleton
      prisma.user = { findMany };
      const now = new Date("2026-06-01T00:00:00Z");

      const ids = await filterCategoryCandidates(
        "never-activated-archive",
        ["u1", "u2"],
        now
      );

      expect(ids).toEqual(["u2"]);
      expect(findMany).toHaveBeenCalledWith({
        where: { ...whereNeverActivatedArchive(now), id: { in: ["u1", "u2"] } },
        select: { id: true },
      });
    });

    it("intersects with the inactive candidates, keeping their order", async () => {
      const now = new Date("2026-06-01T00:00:00Z");
      // Two volunteers past the 11-month mark, neither warned yet.
      prisma.$queryRaw = vi.fn().mockResolvedValueOnce([
        row("newer", {
          isMigrated: false,
          lastConfirmedShiftAt: subMonths(now, 12),
        }),
        row("older", {
          isMigrated: false,
          lastConfirmedShiftAt: subMonths(now, 20),
        }),
      ]) as unknown as typeof prisma.$queryRaw;

      expect(
        await filterCategoryCandidates(
          "inactive-warning",
          ["newer", "older", "not-a-candidate"],
          now
        )
      ).toEqual(["older", "newer"]);
    });
  });

  describe("runCategoryAction", () => {
    beforeEach(() => {
      emailMocks.sendFirstShiftNudge.mockReset();
      emailMocks.sendArchiveWarning.mockReset();
    });

    it("archives the still-eligible ids with the category's reason", async () => {
      const tx = {
        user: {
          updateManyAndReturn: vi.fn().mockResolvedValueOnce([{ id: "u1" }]),
        },
        archiveLog: { createMany: vi.fn() },
      };
      prisma.$transaction = vi.fn((fn: (t: typeof tx) => unknown) =>
        fn(tx)
      ) as unknown as typeof prisma.$transaction;
      // @ts-expect-error - test mocks the Prisma singleton
      prisma.user = { findMany: vi.fn().mockResolvedValueOnce([{ id: "u1" }]) };

      const result = await runCategoryAction({
        category: "never-migrated",
        userIds: ["u1", "u2"],
        triggerSource: "MANUAL",
        actorId: "admin-1",
      });

      expect(result).toEqual({ succeeded: ["u1"], skipped: ["u2"], failed: [] });
      expect(tx.user.updateManyAndReturn).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ archiveReason: "NEVER_MIGRATED" }),
        })
      );
    });

    it("sends each nudge, reporting a failed email without stopping the rest", async () => {
      const ids = ["u1", "u2", "u3"];
      // @ts-expect-error - test mocks the Prisma singleton
      prisma.user = {
        findMany: vi.fn().mockResolvedValueOnce(ids.map((id) => ({ id }))),
        findUnique: vi.fn(({ where }: { where: { id: string } }) => ({
          email: `${where.id}@example.com`,
          firstName: where.id,
          name: null,
        })),
      };
      prisma.$transaction = vi
        .fn()
        .mockResolvedValue(undefined) as unknown as typeof prisma.$transaction;
      emailMocks.sendFirstShiftNudge.mockImplementation(
        async ({ to }: { to: string }) => {
          if (to === "u2@example.com") throw new Error("Mailbox unavailable");
        }
      );

      const result = await runCategoryAction({
        category: "never-activated-nudge",
        userIds: ids,
        triggerSource: "MANUAL",
      });

      expect(result).toEqual({
        succeeded: ["u1", "u3"],
        skipped: [],
        failed: [{ userId: "u2", message: "Mailbox unavailable" }],
      });
      expect(emailMocks.sendFirstShiftNudge).toHaveBeenCalledTimes(3);
    });
  });
});
