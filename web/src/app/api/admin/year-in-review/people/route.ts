import { NextResponse } from "next/server";
import { requireYearInReviewManager } from "@/lib/year-in-review-access.server";
import { listServedPeople } from "@/lib/year-in-review-admin.server";
import { VIDEO_STATES, type VideoState } from "@/lib/year-in-review-batch";
import { selectableYears } from "@/lib/year-in-review-settings";

/**
 * GET /api/admin/year-in-review/people?year=2026&state=FAILED&q=aroha&page=2
 *
 * A page of the people with a video for the year, most shifts first, with
 * where each video stands. `state` and `q` narrow it.
 */
export async function GET(request: Request) {
  const manager = await requireYearInReviewManager();
  if (manager instanceof NextResponse) return manager;

  const params = new URL(request.url).searchParams;
  const year = Number(params.get("year"));
  if (!selectableYears().includes(year)) {
    return NextResponse.json({ error: "Invalid year" }, { status: 400 });
  }
  const state = params.get("state");
  if (state && !VIDEO_STATES.includes(state as VideoState)) {
    return NextResponse.json({ error: "Invalid state" }, { status: 400 });
  }

  return NextResponse.json(
    await listServedPeople({
      year,
      state: (state as VideoState | null) || null,
      query: params.get("q") ?? "",
      page: Number(params.get("page")) || 1,
    }),
  );
}
