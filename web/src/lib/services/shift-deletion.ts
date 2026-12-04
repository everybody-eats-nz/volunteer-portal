import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/client";
import { deleteNotificationsForDeletedShifts } from "@/lib/notifications";

/** How long a deletion can be undone for. Older snapshots are removed. */
export const RESTORE_WINDOW_DAYS = 30;

// A long date range is far more work than the 5s default allows
const TRANSACTION_OPTIONS = { timeout: 60_000 };

const ACTIVE_STATUSES = new Set([
  "CONFIRMED",
  "PENDING",
  "WAITLISTED",
  "REGULAR_PENDING",
]);

export function restoreWindowStart(now = new Date()): Date {
  return new Date(now.getTime() - RESTORE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
}

async function takeSnapshot(tx: Prisma.TransactionClient, shiftIds: string[]) {
  const byShift = { shiftId: { in: shiftIds } };
  const bySignup = { signup: byShift };
  const links = shiftIds.flatMap((id) => [
    `/shifts/${id}`,
    `/admin/shifts/${id}`,
  ]);

  return {
    shifts: await tx.shift.findMany({ where: { id: { in: shiftIds } } }),
    signups: await tx.signup.findMany({ where: byShift }),
    placeholders: await tx.shiftPlaceholder.findMany({ where: byShift }),
    regularSignups: await tx.regularSignup.findMany({ where: bySignup }),
    autoApprovals: await tx.autoApproval.findMany({ where: bySignup }),
    decisions: await tx.autoApprovalDecision.findMany({ where: byShift }),
    notifications: await tx.notification.findMany({
      where: { actionUrl: { in: links } },
    }),
  };
}

type Snapshot = Awaited<ReturnType<typeof takeSnapshot>>;

/**
 * Delete shifts and everything hanging off them, keeping a snapshot so the
 * deletion can be undone. Every admin delete path goes through here.
 */
export async function deleteShiftsWithSnapshot(
  shiftIds: string[],
  deletedById: string | null,
): Promise<void> {
  if (shiftIds.length === 0) return;

  await prisma.$transaction(async (tx) => {
    const snapshot = await takeSnapshot(tx, shiftIds);
    if (snapshot.shifts.length === 0) return;

    // One batch per restaurant, so each can be found and restored from its own
    // schedule.
    for (const location of new Set(snapshot.shifts.map((s) => s.location))) {
      const shifts = snapshot.shifts.filter((s) => s.location === location);
      const ids = new Set(shifts.map((s) => s.id));
      const signups = snapshot.signups.filter((s) => ids.has(s.shiftId));
      const signupIds = new Set(signups.map((s) => s.id));
      const starts = shifts.map((s) => s.start.getTime());
      const part: Snapshot = {
        shifts,
        signups,
        placeholders: snapshot.placeholders.filter((p) => ids.has(p.shiftId)),
        regularSignups: snapshot.regularSignups.filter((r) =>
          signupIds.has(r.signupId),
        ),
        autoApprovals: snapshot.autoApprovals.filter((a) =>
          signupIds.has(a.signupId),
        ),
        decisions: snapshot.decisions.filter((d) => ids.has(d.shiftId)),
        notifications: snapshot.notifications.filter((n) =>
          ids.has(n.actionUrl?.split("/").pop() ?? ""),
        ),
      };

      await tx.deletedShiftBatch.create({
        data: {
          location,
          firstShiftStart: new Date(Math.min(...starts)),
          lastShiftStart: new Date(Math.max(...starts)),
          shiftCount: shifts.length,
          volunteerCount: signups.filter((s) => ACTIVE_STATUSES.has(s.status))
            .length,
          snapshot: JSON.parse(JSON.stringify(part)),
          deletedById,
        },
      });
    }

    await tx.signup.deleteMany({ where: { shiftId: { in: shiftIds } } });
    // Notifications have no FK to Shift, so their deep links would otherwise
    // survive as dead "Shift not found" links.
    await deleteNotificationsForDeletedShifts(shiftIds, tx);
    await tx.shift.deleteMany({ where: { id: { in: shiftIds } } });
    await tx.deletedShiftBatch.deleteMany({
      where: { deletedAt: { lt: restoreWindowStart() } },
    });
  }, TRANSACTION_OPTIONS);
}

export class RestoreError extends Error {}

/**
 * Put a deleted batch back with its original ids. Sends nothing to anyone.
 * Records that point at something removed since the deletion (a closed
 * account, a retired rule) are dropped or unlinked rather than failing the
 * whole restore.
 */
export async function restoreDeletedShifts(
  batchId: string,
): Promise<{ shiftCount: number; volunteerCount: number }> {
  return prisma.$transaction(async (tx) => {
    // Claim first, so two admins clicking at once can't restore it twice.
    const claimed = await tx.deletedShiftBatch.updateMany({
      where: {
        id: batchId,
        restoredAt: null,
        deletedAt: { gte: restoreWindowStart() },
      },
      data: { restoredAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new RestoreError(
        "These shifts have already been restored or can no longer be restored.",
      );
    }

    const batch = await tx.deletedShiftBatch.findUniqueOrThrow({
      where: { id: batchId },
    });
    // Dates come back as ISO strings, which Prisma accepts as DateTime input.
    const snapshot = batch.snapshot as unknown as Snapshot;

    const existing = async (
      find: (ids: string[]) => Promise<{ id: string }[]>,
      ids: (string | null)[],
    ) => {
      const wanted = [...new Set(ids.filter((id): id is string => !!id))];
      return new Set((await find(wanted)).map((row) => row.id));
    };
    const select = { id: true } as const;

    const users = await existing(
      (ids) => tx.user.findMany({ where: { id: { in: ids } }, select }),
      [
        ...snapshot.signups.flatMap((s) => [s.userId, s.respondedById]),
        ...snapshot.autoApprovals.map((a) => a.overriddenBy),
        ...snapshot.decisions.map((d) => d.userId),
        ...snapshot.notifications.map((n) => n.userId),
      ],
    );
    const shiftTypes = await existing(
      (ids) => tx.shiftType.findMany({ where: { id: { in: ids } }, select }),
      snapshot.shifts.map((s) => s.shiftTypeId),
    );
    if (snapshot.shifts.some((s) => !shiftTypes.has(s.shiftTypeId))) {
      throw new RestoreError(
        "A shift type used by these shifts has since been deleted, so they can't be restored.",
      );
    }
    const templates = await existing(
      (ids) =>
        tx.shiftTemplate.findMany({ where: { id: { in: ids } }, select }),
      snapshot.shifts.map((s) => s.templateId),
    );
    const rules = await existing(
      (ids) =>
        tx.autoAcceptRule.findMany({ where: { id: { in: ids } }, select }),
      [
        ...snapshot.autoApprovals.map((a) => a.ruleId),
        ...snapshot.decisions.map((d) => d.ruleId),
      ],
    );
    const regulars = await existing(
      (ids) =>
        tx.regularVolunteer.findMany({ where: { id: { in: ids } }, select }),
      snapshot.regularSignups.map((r) => r.regularVolunteerId),
    );
    const orNull = (set: Set<string>, id: string | null) =>
      id && set.has(id) ? id : null;

    await tx.shift.createMany({
      data: snapshot.shifts.map((s) => ({
        ...s,
        templateId: orNull(templates, s.templateId),
      })),
    });

    const signups = snapshot.signups.filter((s) => users.has(s.userId));
    const signupIds = new Set(signups.map((s) => s.id));
    await tx.signup.createMany({
      data: signups.map((s) => ({
        ...s,
        respondedById: orNull(users, s.respondedById),
      })),
    });
    await tx.shiftPlaceholder.createMany({ data: snapshot.placeholders });
    await tx.regularSignup.createMany({
      data: snapshot.regularSignups.filter(
        (r) => signupIds.has(r.signupId) && regulars.has(r.regularVolunteerId),
      ),
    });
    await tx.autoApproval.createMany({
      data: snapshot.autoApprovals
        .filter((a) => signupIds.has(a.signupId) && rules.has(a.ruleId))
        .map((a) => ({
          ...a,
          overriddenBy: orNull(users, a.overriddenBy),
        })),
    });
    await tx.autoApprovalDecision.createMany({
      data: snapshot.decisions
        .filter((d) => users.has(d.userId))
        .map((d) => ({
          ...d,
          signupId: orNull(signupIds, d.signupId),
          ruleId: orNull(rules, d.ruleId),
          trace: d.trace as Prisma.InputJsonValue,
          stats: d.stats as Prisma.InputJsonValue,
        })),
    });
    await tx.notification.createMany({
      data: snapshot.notifications.filter((n) => users.has(n.userId)),
      skipDuplicates: true,
    });

    // The snapshot has done its job; don't keep a second copy of people's data.
    await tx.deletedShiftBatch.delete({ where: { id: batchId } });

    return {
      shiftCount: batch.shiftCount,
      volunteerCount: signups.filter((s) => ACTIVE_STATUSES.has(s.status))
        .length,
    };
  }, TRANSACTION_OPTIONS);
}
