import { after, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth-options";
import {
  drainRenderQueue,
  getBatchStatus,
  startBatch,
} from "@/lib/year-in-review-render.server";
import {
  canManageYearInReview,
  selectableYears,
} from "@/lib/year-in-review-settings";

const bodySchema = z.object({
  year: z.number().int(),
  mode: z.enum(["missing", "all"]),
});

async function adminOnly() {
  const session = await getServerSession(authOptions);
  if (!session?.user || !canManageYearInReview(session.user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  return null;
}

/**
 * GET /api/admin/year-in-review/batch?year=2026
 *
 * How many of the year's videos are finished, waiting, rendering or failed.
 * Also nudges the render loop, so work left by a restart gets picked up.
 */
export async function GET(request: Request) {
  const denied = await adminOnly();
  if (denied) return denied;

  const year = Number(new URL(request.url).searchParams.get("year"));
  if (!selectableYears().includes(year)) {
    return NextResponse.json({ error: "Invalid year" }, { status: 400 });
  }
  const status = await getBatchStatus(year);
  if (status.queued + status.rendering > 0) {
    after(() => drainRenderQueue());
  }
  return NextResponse.json(status);
}

/**
 * POST /api/admin/year-in-review/batch  { year, mode: "missing" | "all" }
 *
 * Queues videos for everyone with one that year: "missing" for people
 * without a finished video, "all" to render everyone's again. Renders run one
 * at a time in the background.
 */
export async function POST(request: Request) {
  const denied = await adminOnly();
  if (denied) return denied;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !selectableYears().includes(parsed.data.year)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (!startBatch(parsed.data.year, parsed.data.mode)) {
    return NextResponse.json(
      { error: "A batch is already being queued" },
      { status: 409 },
    );
  }
  return NextResponse.json(await getBatchStatus(parsed.data.year), {
    status: 202,
  });
}
