import crypto from "crypto";
import { subMonths } from "date-fns";
import { prisma } from "./prisma";
import {
  ArchiveReason,
  ArchiveEventType,
  ArchiveTriggerSource,
  Prisma,
} from "@/generated/client";
import { getEmailService } from "./email-service";
import { getBaseUrl } from "./utils";
import {
  inVolunteerProgramme,
  inVolunteerProgrammeSql,
} from "@/lib/volunteer-programme";

export const ARCHIVE_THRESHOLDS = {
  INACTIVE_WARNING_MONTHS: 11,
  INACTIVE_ARCHIVE_MONTHS: 12,
  NEVER_ACTIVATED_NUDGE_MONTHS: 1,
  NEVER_ACTIVATED_ARCHIVE_MONTHS: 3,
  WARNING_TO_ARCHIVE_MIN_DAYS: 30,
  EXTENSION_TOKEN_EXPIRY_DAYS: 60,
} as const;

export type ArchiveCategory =
  | "never-migrated"
  | "never-activated-nudge"
  | "never-activated-archive"
  | "inactive-warning"
  | "inactive-archive";

export const ARCHIVE_CATEGORY_LABELS: Record<ArchiveCategory, string> = {
  "never-migrated": "Never migrated",
  "never-activated-nudge": "Never activated — needs nudge",
  "never-activated-archive": "Never activated — to archive",
  "inactive-warning": "Inactive — needs warning",
  "inactive-archive": "Inactive — to archive",
};

// A user is "effectively active" if their MAX(last CONFIRMED shift start,
// archiveExtendedUntil) is within the window. `archiveExtendedUntil` is used as a
// synthetic last-activity timestamp — set when a user clicks the "keep me active"
// link or reactivates their account.

/**
 * Base `where` clause shared by all active-user queries.
 * Excludes admins, archived users, and unverified/incomplete accounts where
 * appropriate is done per-rule.
 */
function activeVolunteerWhere(): Prisma.UserWhereInput {
  return {
    role: "VOLUNTEER",
    archivedAt: null,
    // Outside drivers borrowing a van are User rows with the default
    // VOLUNTEER role. Without this they get archived for never taking a
    // shift, and emailed "we miss you" for a programme they were never in.
    ...inVolunteerProgramme,
  };
}

// Volunteers who are manually assigned to shifts (admin-created CONFIRMED
// signups) or set up as a regular have real activity that the platform doesn't
// see otherwise — they may never log in or finish their profile. Archive rules
// must treat both as "active" so we don't sweep them up.
const noConfirmedSignups: Prisma.UserWhereInput = {
  signups: { none: { status: "CONFIRMED" } },
};
const noActiveRegular: Prisma.UserWhereInput = {
  regularVolunteers: {
    none: { isActive: true, isPausedByUser: false },
  },
};

/**
 * Users who migrated from the legacy system but never completed setup.
 * Protected if they have manual CONFIRMED signups or an active regular slot.
 */
export function whereNeverMigrated(): Prisma.UserWhereInput {
  return {
    ...activeVolunteerWhere(),
    isMigrated: true,
    profileCompleted: false,
    ...noConfirmedSignups,
    ...noActiveRegular,
  };
}

/**
 * Users who registered themselves (not migrated) but never completed a shift,
 * and registered more than N months ago, and haven't received the nudge yet.
 */
export function whereNeverActivatedNudge(now: Date): Prisma.UserWhereInput {
  const cutoff = subMonths(now, ARCHIVE_THRESHOLDS.NEVER_ACTIVATED_NUDGE_MONTHS);
  return {
    ...activeVolunteerWhere(),
    isMigrated: false,
    createdAt: { lte: cutoff },
    firstShiftNudgeSentAt: null,
    ...noConfirmedSignups,
    ...noActiveRegular,
  };
}

/**
 * Users who registered themselves more than 3 months ago and never confirmed
 * a shift — archive.
 */
export function whereNeverActivatedArchive(now: Date): Prisma.UserWhereInput {
  const cutoff = subMonths(now, ARCHIVE_THRESHOLDS.NEVER_ACTIVATED_ARCHIVE_MONTHS);
  return {
    ...activeVolunteerWhere(),
    isMigrated: false,
    createdAt: { lte: cutoff },
    ...noConfirmedSignups,
    ...noActiveRegular,
  };
}

/**
 * Get users with a "lastConfirmedShiftAt" computed per user — uses raw SQL
 * because Prisma's groupBy can't aggregate across relations.
 */
async function getUsersWithLastShift(): Promise<
  Array<{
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
  }>
> {
  // Returns all non-archived volunteers with their most recent CONFIRMED
  // signup's shift.start (null if none). Excludes users with an active regular
  // slot — they're considered active even if their last CONFIRMED shift is
  // stale, since admins manage their roster outside the platform.
  return prisma.$queryRaw`
    SELECT
      u.id,
      u.email,
      u."firstName",
      u."lastName",
      u.name,
      u."createdAt",
      u."isMigrated",
      u."profileCompleted",
      u."archiveExtendedUntil",
      u."archiveWarningSentAt",
      (
        SELECT MAX(sh."start")
        FROM "Signup" s
        JOIN "Shift" sh ON sh.id = s."shiftId"
        WHERE s."userId" = u.id AND s.status = 'CONFIRMED'
      ) AS "lastConfirmedShiftAt"
    FROM "User" u
    WHERE u.role = 'VOLUNTEER'
      AND u."archivedAt" IS NULL
      AND ${inVolunteerProgrammeSql("u")}
      AND NOT EXISTS (
        SELECT 1 FROM "RegularVolunteer" rv
        WHERE rv."userId" = u.id
          AND rv."isActive" = TRUE
          AND rv."isPausedByUser" = FALSE
      )
  `;
}

/**
 * Effective last activity: max of the user's most recent CONFIRMED shift
 * and `archiveExtendedUntil`.
 */
export function effectiveLastActivity(
  lastConfirmedShiftAt: Date | null,
  archiveExtendedUntil: Date | null
): Date | null {
  if (!lastConfirmedShiftAt && !archiveExtendedUntil) return null;
  if (!lastConfirmedShiftAt) return archiveExtendedUntil;
  if (!archiveExtendedUntil) return lastConfirmedShiftAt;
  return lastConfirmedShiftAt > archiveExtendedUntil
    ? lastConfirmedShiftAt
    : archiveExtendedUntil;
}

export type CandidateUser = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  name: string | null;
  createdAt: Date;
  effectiveLastActivityAt: Date | null;
  archiveWarningSentAt: Date | null;
};

/** Longest-inactive first, so the admin list starts with the oldest profiles. */
function byLongestInactive(a: CandidateUser, b: CandidateUser): number {
  return (
    (a.effectiveLastActivityAt?.getTime() ?? 0) -
    (b.effectiveLastActivityAt?.getTime() ?? 0)
  );
}

/**
 * Candidates for the 11mo warning email.
 */
export async function getInactiveWarningCandidates(
  now: Date = new Date()
): Promise<CandidateUser[]> {
  const warningCutoff = subMonths(now, ARCHIVE_THRESHOLDS.INACTIVE_WARNING_MONTHS);
  const users = await getUsersWithLastShift();
  return users
    .filter((u) => !u.isMigrated || u.profileCompleted) // unmigrated handled separately
    .map((u) => ({
      ...u,
      effectiveLastActivityAt: effectiveLastActivity(
        u.lastConfirmedShiftAt,
        u.archiveExtendedUntil
      ),
    }))
    .filter((u) => {
      // Must have had at least one CONFIRMED shift (otherwise falls under never-activated rules)
      if (!u.effectiveLastActivityAt) return false;
      if (u.effectiveLastActivityAt > warningCutoff) return false;
      // Haven't already warned since their last activity
      if (
        u.archiveWarningSentAt &&
        u.archiveWarningSentAt > u.effectiveLastActivityAt
      ) {
        return false;
      }
      return true;
    })
    .sort(byLongestInactive);
}

/**
 * Candidates for the 12mo inactivity archive. Require the warning was sent at
 * least WARNING_TO_ARCHIVE_MIN_DAYS ago to give users a chance to respond.
 */
export async function getInactiveArchiveCandidates(
  now: Date = new Date()
): Promise<CandidateUser[]> {
  const archiveCutoff = subMonths(now, ARCHIVE_THRESHOLDS.INACTIVE_ARCHIVE_MONTHS);
  const minWarningAge = new Date(
    now.getTime() -
      ARCHIVE_THRESHOLDS.WARNING_TO_ARCHIVE_MIN_DAYS * 24 * 60 * 60 * 1000
  );
  const users = await getUsersWithLastShift();
  return users
    .filter((u) => !u.isMigrated || u.profileCompleted)
    .map((u) => ({
      ...u,
      effectiveLastActivityAt: effectiveLastActivity(
        u.lastConfirmedShiftAt,
        u.archiveExtendedUntil
      ),
    }))
    .filter((u) => {
      if (!u.effectiveLastActivityAt) return false;
      if (u.effectiveLastActivityAt > archiveCutoff) return false;
      // Must have been warned, and warning must be old enough
      if (!u.archiveWarningSentAt) return false;
      if (u.archiveWarningSentAt > minWarningAge) return false;
      return true;
    })
    .sort(byLongestInactive);
}

// --------------------------------------------------------------------------
// Actions (state-changing)
// --------------------------------------------------------------------------

/**
 * Archive one volunteer. Returns false, and changes nothing, when the user
 * isn't an active volunteer (unknown id, an admin, or already archived), so
 * callers decide whether that's an error rather than archiving an admin.
 */
export async function archiveUser(params: {
  userId: string;
  reason: ArchiveReason;
  triggerSource: ArchiveTriggerSource;
  actorId?: string | null;
  note?: string;
}): Promise<boolean> {
  const { userId, ...rest } = params;
  const archived = await archiveUsers({ userIds: [userId], ...rest });
  return archived.length === 1;
}

/**
 * Archive several volunteers in one transaction. Only active volunteers are
 * archived; admins, already-archived and unknown ids are skipped, so a stale
 * selection (someone archived a row in another tab) never fails the batch.
 * Returns the ids that were actually archived.
 */
export async function archiveUsers(params: {
  userIds: string[];
  reason: ArchiveReason;
  triggerSource: ArchiveTriggerSource;
  actorId?: string | null;
  note?: string;
}): Promise<string[]> {
  const { userIds, reason, triggerSource, actorId, note } = params;
  if (userIds.length === 0) return [];

  return prisma.$transaction(async (tx) => {
    // The archivedAt: null guard makes the update the source of truth for
    // which rows changed, so the log never records a user twice.
    const archived = await tx.user.updateManyAndReturn({
      where: { id: { in: userIds }, role: "VOLUNTEER", archivedAt: null },
      data: {
        archivedAt: new Date(),
        archiveReason: reason,
        archivedBy: actorId ?? null,
        archiveExtensionToken: null,
        archiveExtensionTokenExpiresAt: null,
      },
      select: { id: true },
    });

    if (archived.length > 0) {
      await tx.archiveLog.createMany({
        data: archived.map(({ id }) => ({
          userId: id,
          eventType: ArchiveEventType.ARCHIVED,
          reason,
          triggerSource,
          actorId: actorId ?? null,
          note: note ?? null,
        })),
      });
    }

    return archived.map(({ id }) => id);
  });
}

export interface ArchiveImpact {
  upcomingConfirmed: number;
  upcomingPending: number;
  activeRegulars: number;
}

/**
 * What each volunteer is still booked on. Archiving blocks sign-in, so admins
 * see this before they commit. Users with nothing outstanding are omitted.
 */
export async function getArchiveImpact(
  userIds: string[],
  now: Date = new Date()
): Promise<Map<string, ArchiveImpact>> {
  const impact = new Map<string, ArchiveImpact>();
  if (userIds.length === 0) return impact;

  const upcoming = { start: { gte: now } };
  const [confirmed, pending, regulars] = await Promise.all([
    prisma.signup.groupBy({
      by: ["userId"],
      where: { userId: { in: userIds }, status: "CONFIRMED", shift: upcoming },
      _count: { _all: true },
    }),
    prisma.signup.groupBy({
      by: ["userId"],
      where: {
        userId: { in: userIds },
        status: { in: ["PENDING", "REGULAR_PENDING", "WAITLISTED"] },
        shift: upcoming,
      },
      _count: { _all: true },
    }),
    prisma.regularVolunteer.groupBy({
      by: ["userId"],
      where: { userId: { in: userIds }, isActive: true, isPausedByUser: false },
      _count: { _all: true },
    }),
  ]);

  const entry = (userId: string) => {
    let value = impact.get(userId);
    if (!value) {
      value = { upcomingConfirmed: 0, upcomingPending: 0, activeRegulars: 0 };
      impact.set(userId, value);
    }
    return value;
  };
  for (const row of confirmed) entry(row.userId).upcomingConfirmed = row._count._all;
  for (const row of pending) entry(row.userId).upcomingPending = row._count._all;
  for (const row of regulars) entry(row.userId).activeRegulars = row._count._all;

  return impact;
}

export async function unarchiveUser(params: {
  userId: string;
  triggerSource: ArchiveTriggerSource;
  actorId?: string | null;
  note?: string;
}): Promise<void> {
  const { userId, triggerSource, actorId, note } = params;

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        archivedAt: null,
        archiveReason: null,
        archivedBy: null,
        // Give them a fresh clock by bumping the synthetic last-activity date
        archiveExtendedUntil: new Date(),
        // Allow future warnings
        archiveWarningSentAt: null,
      },
    });

    await tx.archiveLog.create({
      data: {
        userId,
        eventType: ArchiveEventType.UNARCHIVED,
        triggerSource,
        actorId: actorId ?? null,
        note: note ?? null,
      },
    });
  });
}

/**
 * Send the 11-month warning email with the "keep me active" extension link.
 * Generates a single-use token, stamps archiveWarningSentAt, and logs the event.
 */
export async function sendInactiveWarning(params: {
  userId: string;
  triggerSource: ArchiveTriggerSource;
  actorId?: string | null;
}): Promise<void> {
  const { userId, triggerSource, actorId } = params;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, firstName: true, name: true },
  });
  if (!user) throw new Error(`User ${userId} not found`);

  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(
    Date.now() +
      ARCHIVE_THRESHOLDS.EXTENSION_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000
  );

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        archiveWarningSentAt: new Date(),
        archiveExtensionToken: token,
        archiveExtensionTokenExpiresAt: expiresAt,
      },
    });
    await tx.archiveLog.create({
      data: {
        userId,
        eventType: ArchiveEventType.WARNING_SENT,
        triggerSource,
        actorId: actorId ?? null,
      },
    });
  });

  const firstName = user.firstName || user.name?.split(" ")[0] || "there";
  const extendLink = `${getBaseUrl()}/api/archive/extend?token=${token}`;

  await getEmailService().sendArchiveWarning({
    to: user.email,
    firstName,
    extendLink,
  });
}

export async function sendFirstShiftNudge(params: {
  userId: string;
  triggerSource: ArchiveTriggerSource;
  actorId?: string | null;
}): Promise<void> {
  const { userId, triggerSource, actorId } = params;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, firstName: true, name: true },
  });
  if (!user) throw new Error(`User ${userId} not found`);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { firstShiftNudgeSentAt: new Date() },
    });
    await tx.archiveLog.create({
      data: {
        userId,
        eventType: ArchiveEventType.FIRST_SHIFT_NUDGE_SENT,
        triggerSource,
        actorId: actorId ?? null,
      },
    });
  });

  const firstName = user.firstName || user.name?.split(" ")[0] || "there";
  const shiftsLink = `${getBaseUrl()}/shifts`;

  await getEmailService().sendFirstShiftNudge({
    to: user.email,
    firstName,
    shiftsLink,
  });
}

/**
 * Consume an extension token. Sets archiveExtendedUntil = now (synthetic
 * last-activity), clears the token and warning state. Returns the user id on
 * success or null if the token is invalid or expired.
 */
export async function consumeExtensionToken(token: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { archiveExtensionToken: token },
    select: {
      id: true,
      archiveExtensionTokenExpiresAt: true,
      archivedAt: true,
    },
  });
  if (!user) return null;
  if (user.archivedAt) return null; // Already archived — don't reuse
  if (
    !user.archiveExtensionTokenExpiresAt ||
    user.archiveExtensionTokenExpiresAt < new Date()
  ) {
    return null;
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        archiveExtendedUntil: new Date(),
        archiveWarningSentAt: null,
        archiveExtensionToken: null,
        archiveExtensionTokenExpiresAt: null,
      },
    });
    await tx.archiveLog.create({
      data: {
        userId: user.id,
        eventType: ArchiveEventType.EXTENDED,
        triggerSource: ArchiveTriggerSource.SELF_EXTENSION,
      },
    });
  });

  return user.id;
}

// --------------------------------------------------------------------------
// Aggregated runner + stats
// --------------------------------------------------------------------------

/** What each pending-category tab does to the volunteers listed on it. */
export const CATEGORY_ACTION: Record<
  ArchiveCategory,
  | { kind: "archive"; reason: ArchiveReason }
  | { kind: "warn" }
  | { kind: "nudge" }
> = {
  "never-migrated": { kind: "archive", reason: ArchiveReason.NEVER_MIGRATED },
  "never-activated-nudge": { kind: "nudge" },
  "never-activated-archive": {
    kind: "archive",
    reason: ArchiveReason.NEVER_ACTIVATED,
  },
  "inactive-warning": { kind: "warn" },
  "inactive-archive": {
    kind: "archive",
    reason: ArchiveReason.INACTIVE_12_MONTHS,
  },
};

/**
 * Narrow a selection to the volunteers who still match the category's rule.
 * The admin picked them from a list that may be minutes old; anyone who has
 * since confirmed a shift, been warned, or been archived drops out here.
 */
export async function filterCategoryCandidates(
  category: ArchiveCategory,
  userIds: string[],
  now: Date = new Date()
): Promise<string[]> {
  if (userIds.length === 0) return [];
  const selected = new Set(userIds);

  if (category === "inactive-warning" || category === "inactive-archive") {
    const candidates =
      category === "inactive-warning"
        ? await getInactiveWarningCandidates(now)
        : await getInactiveArchiveCandidates(now);
    return candidates.map((u) => u.id).filter((id) => selected.has(id));
  }

  const where =
    category === "never-migrated"
      ? whereNeverMigrated()
      : category === "never-activated-nudge"
        ? whereNeverActivatedNudge(now)
        : whereNeverActivatedArchive(now);
  const users = await prisma.user.findMany({
    where: { ...where, id: { in: userIds } },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

export type CategoryActionResult = {
  /** Archived, warned or nudged. */
  succeeded: string[];
  /** No longer matched the category, so left alone. */
  skipped: string[];
  failed: Array<{ userId: string; message: string }>;
};

/** Emails go out a few at a time: fast enough for a page, gentle on the provider. */
const EMAIL_CONCURRENCY = 5;

/**
 * Apply a pending-category tab's action to a selection of volunteers, as the
 * archive pass would, but only for those who still qualify.
 */
export async function runCategoryAction(params: {
  category: ArchiveCategory;
  userIds: string[];
  triggerSource: ArchiveTriggerSource;
  actorId?: string | null;
  now?: Date;
}): Promise<CategoryActionResult> {
  const { category, userIds, triggerSource, actorId, now } = params;
  const eligible = await filterCategoryCandidates(category, userIds, now);
  const eligibleSet = new Set(eligible);
  const result: CategoryActionResult = {
    succeeded: [],
    skipped: userIds.filter((id) => !eligibleSet.has(id)),
    failed: [],
  };

  const action = CATEGORY_ACTION[category];
  if (action.kind === "archive") {
    const archived = await archiveUsers({
      userIds: eligible,
      reason: action.reason,
      triggerSource,
      actorId,
    });
    const archivedSet = new Set(archived);
    result.succeeded = archived;
    result.skipped.push(...eligible.filter((id) => !archivedSet.has(id)));
    return result;
  }

  // Safe to retry: each sender stamps archiveWarningSentAt /
  // firstShiftNudgeSentAt before emailing, and filterCategoryCandidates drops
  // anyone already warned or nudged, so a re-run after a timeout only reaches
  // the volunteers the first run didn't get to.
  const send = action.kind === "warn" ? sendInactiveWarning : sendFirstShiftNudge;
  const queue = [...eligible];
  const worker = async () => {
    for (let userId = queue.shift(); userId; userId = queue.shift()) {
      try {
        await send({ userId, triggerSource, actorId });
        result.succeeded.push(userId);
      } catch (e) {
        result.failed.push({
          userId,
          message: e instanceof Error ? e.message : String(e),
        });
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(EMAIL_CONCURRENCY, queue.length) }, worker)
  );
  // Workers finish out of order; keep the result in the admin's list order.
  const order = new Map(eligible.map((id, i) => [id, i]));
  result.succeeded.sort((a, b) => order.get(a)! - order.get(b)!);
  return result;
}

export type ArchiveRunReport = {
  neverMigratedArchived: number;
  neverActivatedNudged: number;
  neverActivatedArchived: number;
  inactiveWarned: number;
  inactiveArchived: number;
  errors: Array<{ userId: string; stage: ArchiveCategory; message: string }>;
};

/**
 * Runs all passes. Safe to call manually (admin action) or from a scheduled
 * cron. Errors per-user are collected so one bad user doesn't stop the run.
 */
export async function runArchivePasses(
  triggerSource: ArchiveTriggerSource,
  actorId?: string | null,
  now: Date = new Date()
): Promise<ArchiveRunReport> {
  const report: ArchiveRunReport = {
    neverMigratedArchived: 0,
    neverActivatedNudged: 0,
    neverActivatedArchived: 0,
    inactiveWarned: 0,
    inactiveArchived: 0,
    errors: [],
  };

  // 1. Never migrated — archive immediately
  const neverMigrated = await prisma.user.findMany({
    where: whereNeverMigrated(),
    select: { id: true },
  });
  for (const u of neverMigrated) {
    try {
      const archived = await archiveUser({
        userId: u.id,
        reason: ArchiveReason.NEVER_MIGRATED,
        triggerSource,
        actorId,
      });
      if (archived) report.neverMigratedArchived++;
    } catch (e) {
      report.errors.push({
        userId: u.id,
        stage: "never-migrated",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // 2. Never activated — 1mo nudge
  const nudgeCandidates = await prisma.user.findMany({
    where: whereNeverActivatedNudge(now),
    select: { id: true },
  });
  for (const u of nudgeCandidates) {
    try {
      await sendFirstShiftNudge({ userId: u.id, triggerSource, actorId });
      report.neverActivatedNudged++;
    } catch (e) {
      report.errors.push({
        userId: u.id,
        stage: "never-activated-nudge",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // 3. Never activated — 3mo archive
  const neverActivatedArchive = await prisma.user.findMany({
    where: whereNeverActivatedArchive(now),
    select: { id: true },
  });
  for (const u of neverActivatedArchive) {
    try {
      const archived = await archiveUser({
        userId: u.id,
        reason: ArchiveReason.NEVER_ACTIVATED,
        triggerSource,
        actorId,
      });
      if (archived) report.neverActivatedArchived++;
    } catch (e) {
      report.errors.push({
        userId: u.id,
        stage: "never-activated-archive",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // 4. Inactive 11mo warning
  const warnings = await getInactiveWarningCandidates(now);
  for (const u of warnings) {
    try {
      await sendInactiveWarning({ userId: u.id, triggerSource, actorId });
      report.inactiveWarned++;
    } catch (e) {
      report.errors.push({
        userId: u.id,
        stage: "inactive-warning",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // 5. Inactive 12mo archive
  const archives = await getInactiveArchiveCandidates(now);
  for (const u of archives) {
    try {
      const archived = await archiveUser({
        userId: u.id,
        reason: ArchiveReason.INACTIVE_12_MONTHS,
        triggerSource,
        actorId,
      });
      if (archived) report.inactiveArchived++;
    } catch (e) {
      report.errors.push({
        userId: u.id,
        stage: "inactive-archive",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return report;
}

export type ArchiveStats = {
  archivedTotal: number;
  archivedByReason: Record<ArchiveReason, number>;
  pending: Record<ArchiveCategory, number>;
};

export async function getArchiveStats(now: Date = new Date()): Promise<ArchiveStats> {
  const [archivedByReason, neverMigrated, nudgeCandidates, archiveCandidates] =
    await Promise.all([
      prisma.user.groupBy({
        by: ["archiveReason"],
        where: { archivedAt: { not: null } },
        _count: { _all: true },
      }),
      prisma.user.count({ where: whereNeverMigrated() }),
      prisma.user.count({ where: whereNeverActivatedNudge(now) }),
      prisma.user.count({ where: whereNeverActivatedArchive(now) }),
    ]);

  const [inactiveWarnings, inactiveArchives] = await Promise.all([
    getInactiveWarningCandidates(now),
    getInactiveArchiveCandidates(now),
  ]);

  const byReason: Record<ArchiveReason, number> = {
    [ArchiveReason.INACTIVE_12_MONTHS]: 0,
    [ArchiveReason.NEVER_ACTIVATED]: 0,
    [ArchiveReason.NEVER_MIGRATED]: 0,
    [ArchiveReason.MANUAL]: 0,
  };
  for (const row of archivedByReason) {
    if (row.archiveReason) byReason[row.archiveReason] = row._count._all;
  }

  const archivedTotal = Object.values(byReason).reduce((a, b) => a + b, 0);

  return {
    archivedTotal,
    archivedByReason: byReason,
    pending: {
      "never-migrated": neverMigrated,
      "never-activated-nudge": nudgeCandidates,
      "never-activated-archive": archiveCandidates,
      "inactive-warning": inactiveWarnings.length,
      "inactive-archive": inactiveArchives.length,
    },
  };
}
