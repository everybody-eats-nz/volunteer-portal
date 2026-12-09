import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import {
  canManageYearInReview,
  selectableYears,
} from "@/lib/year-in-review-settings";
import { getTwinRanking } from "@/lib/year-in-review.server";

/**
 * GET /api/admin/year-in-review/[userId]/twin?year=2026
 *
 * The twin ranking behind this person's video: every candidate's score
 * broken into its parts, so admins can see why the match landed where it did
 * and tune it. `ranking` is null when they have no video or no home
 * restaurant, in which case the video has no twin scene.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !canManageYearInReview(session.user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const { userId } = await params;
  const year = Number(new URL(request.url).searchParams.get("year"));
  if (!selectableYears().includes(year)) {
    return NextResponse.json({ error: "Invalid year" }, { status: 400 });
  }

  return NextResponse.json({ ranking: await getTwinRanking(userId, year) });
}
