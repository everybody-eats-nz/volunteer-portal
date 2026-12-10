import { after, NextResponse } from "next/server";
import { z } from "zod";
import { requireYearInReviewManager } from "@/lib/year-in-review-access.server";
import {
  BATCH_SCOPES,
  MAX_BATCH_SIZE,
  MAX_MIN_SHIFTS,
} from "@/lib/year-in-review-batch";
import {
  drainRenderQueue,
  getOpenBatch,
  startBatch,
  stopBatch,
} from "@/lib/year-in-review-render.server";
import { selectableYears } from "@/lib/year-in-review-settings";

const bodySchema = z.object({
  year: z.number().int(),
  scope: z.enum(BATCH_SCOPES),
  size: z.number().int().min(1).max(MAX_BATCH_SIZE),
  minShifts: z.number().int().min(1).max(MAX_MIN_SHIFTS).default(1),
});

/**
 * POST /api/admin/year-in-review/batch  { year, scope, size, minShifts? }
 *
 * Starts a batch: up to `size` videos for the year, for people without one
 * ("MISSING"), with one made before the current design ("OUTDATED"), or
 * everyone ("ALL"), leaving out anyone with fewer than `minShifts` shifts
 * that year (default 1: everyone). They render one at a time in the
 * background, most shifts first. One batch runs at a time: 409 while another is open.
 */
export async function POST(request: Request) {
  const manager = await requireYearInReviewManager();
  if (manager instanceof NextResponse) return manager;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !selectableYears().includes(parsed.data.year)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const batch = await startBatch({ ...parsed.data, adminId: manager.id });
  if (!batch) {
    return NextResponse.json(
      { error: "A batch is already under way" },
      { status: 409 },
    );
  }
  after(() => drainRenderQueue());
  return NextResponse.json({ id: batch.id }, { status: 201 });
}

/**
 * DELETE /api/admin/year-in-review/batch
 *
 * Stops the batch under way. It takes no one new; a video it had already
 * started still finishes.
 */
export async function DELETE() {
  const manager = await requireYearInReviewManager();
  if (manager instanceof NextResponse) return manager;

  const batch = await getOpenBatch();
  if (!batch || !(await stopBatch(batch.id))) {
    return NextResponse.json({ error: "No batch under way" }, { status: 404 });
  }
  return NextResponse.json({ id: batch.id });
}
