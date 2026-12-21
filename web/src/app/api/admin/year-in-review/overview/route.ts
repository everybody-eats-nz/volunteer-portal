import { after, NextResponse } from "next/server";
import { requireYearInReviewManager } from "@/lib/year-in-review-access.server";
import { getServedOverview } from "@/lib/year-in-review-admin.server";
import {
  drainRenderQueue,
  getInFlightRender,
} from "@/lib/year-in-review-render.server";
import { selectableYears } from "@/lib/year-in-review-settings";

/**
 * GET /api/admin/year-in-review/overview?year=2026
 *
 * Where the year's videos stand, what's rendering, and the batch under way.
 * The admin page polls this. Also nudges the render loop, so work left by a
 * restart gets picked up.
 */
export async function GET(request: Request) {
  const manager = await requireYearInReviewManager();
  if (manager instanceof NextResponse) return manager;

  const year = Number(new URL(request.url).searchParams.get("year"));
  if (!selectableYears().includes(year)) {
    return NextResponse.json({ error: "Invalid year" }, { status: 400 });
  }
  const overview = await getServedOverview(year);
  const { waiting, batch, paused, rendering } = overview;
  // Marked as rendering, but not by this process: a restart cut it off. The
  // loop takes it again once its heartbeat has lapsed.
  const cutOff = rendering !== null && getInFlightRender() === null;
  if (
    waiting.requested > 0 ||
    cutOff ||
    (!paused && (waiting.batch > 0 || batch))
  ) {
    after(() => drainRenderQueue());
  }
  return NextResponse.json(overview);
}
