import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth-options";
import { archiveUsers } from "@/lib/archive-service";
import { ArchiveReason, ArchiveTriggerSource } from "@/generated/client";
import { bulkUserIdsSchema } from "@/lib/bulk-user-ids-schema";

const bodySchema = z.object({
  userIds: bulkUserIdsSchema,
  note: z.string().trim().max(500).optional(),
});

/**
 * Archive several volunteers at once from the admin users table. Rows that
 * can't be archived (admins, already archived) are skipped, not errors, and
 * come back as `skipped` so the admin sees exactly what happened.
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
      { status: 400 },
    );
  }

  const { userIds, note } = parsed.data;
  const archived = await archiveUsers({
    userIds,
    reason: ArchiveReason.MANUAL,
    triggerSource: ArchiveTriggerSource.MANUAL,
    actorId: session.user.id,
    note: note || undefined,
  });

  return NextResponse.json({
    archived,
    skipped: userIds.length - archived.length,
  });
}
