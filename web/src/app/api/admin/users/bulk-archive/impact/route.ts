import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth-options";
import { getArchiveImpact } from "@/lib/archive-service";
import { bulkUserIdsSchema } from "@/lib/bulk-user-ids-schema";

const bodySchema = z.object({ userIds: bulkUserIdsSchema });

/**
 * Impact preview for the bulk archive dialog: which of the selected
 * volunteers are still booked on shifts or regular slots. POST rather than
 * GET because a full page of ids does not belong in a URL.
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

  const impact = await getArchiveImpact(parsed.data.userIds);
  return NextResponse.json({ impact: Object.fromEntries(impact) });
}
