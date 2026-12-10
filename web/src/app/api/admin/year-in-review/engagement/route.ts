import { NextResponse } from "next/server";
import { requireYearInReviewManager } from "@/lib/year-in-review-access.server";
import { getServedEngagement } from "@/lib/year-in-review-engagement.server";
import { selectableYears } from "@/lib/year-in-review-settings";

/**
 * GET /api/admin/year-in-review/engagement?year=2026
 *
 * How Everybody Eats, Served is landing: how many people opened, watched,
 * finished and kept their video, by day and by how many shifts they did.
 */
export async function GET(request: Request) {
  const manager = await requireYearInReviewManager();
  if (manager instanceof NextResponse) return manager;

  const year = Number(new URL(request.url).searchParams.get("year"));
  if (!selectableYears().includes(year)) {
    return NextResponse.json({ error: "Invalid year" }, { status: 400 });
  }
  return NextResponse.json(await getServedEngagement(year));
}
