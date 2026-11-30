import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth-options";
import {
  runArchivePasses,
  archiveUser,
  sendInactiveWarning,
  sendFirstShiftNudge,
  runCategoryAction,
  CATEGORY_ACTION,
  type ArchiveCategory,
} from "@/lib/archive-service";
import { bulkUserIdsSchema } from "@/lib/bulk-user-ids-schema";
import { ArchiveReason, ArchiveTriggerSource } from "@/generated/client";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("run-all") }),
  z.object({
    action: z.literal("archive"),
    userId: z.string(),
    reason: z.nativeEnum(ArchiveReason),
  }),
  z.object({ action: z.literal("warn"), userId: z.string() }),
  z.object({ action: z.literal("nudge"), userId: z.string() }),
  // A page of a pending-category tab: the category decides the action.
  z.object({
    action: z.literal("bulk"),
    category: z.enum(
      Object.keys(CATEGORY_ACTION) as [ArchiveCategory, ...ArchiveCategory[]]
    ),
    userIds: bulkUserIdsSchema,
  }),
]);

/**
 * POST /api/admin/archiving/run
 * Runs the full archive pipeline, a single action on a specific user, or a
 * pending tab's action on a selection of its volunteers.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid body" },
      { status: 400 }
    );
  }

  const actorId = session.user.id;

  if (parsed.data.action === "run-all") {
    const report = await runArchivePasses(ArchiveTriggerSource.MANUAL, actorId);
    return NextResponse.json({ ok: true, report });
  }

  if (parsed.data.action === "bulk") {
    const result = await runCategoryAction({
      category: parsed.data.category,
      userIds: parsed.data.userIds,
      triggerSource: ArchiveTriggerSource.MANUAL,
      actorId,
    });
    return NextResponse.json({ ok: true, ...result });
  }

  if (parsed.data.action === "archive") {
    const archived = await archiveUser({
      userId: parsed.data.userId,
      reason: parsed.data.reason,
      triggerSource: ArchiveTriggerSource.MANUAL,
      actorId,
    });
    if (!archived) {
      return NextResponse.json(
        { error: "This volunteer is already archived or isn't a volunteer" },
        { status: 409 }
      );
    }
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "warn") {
    await sendInactiveWarning({
      userId: parsed.data.userId,
      triggerSource: ArchiveTriggerSource.MANUAL,
      actorId,
    });
    return NextResponse.json({ ok: true });
  }

  await sendFirstShiftNudge({
    userId: parsed.data.userId,
    triggerSource: ArchiveTriggerSource.MANUAL,
    actorId,
  });
  return NextResponse.json({ ok: true });
}
