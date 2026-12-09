import { after, NextResponse } from "next/server";
import { z } from "zod";
import { requireYearInReviewManager } from "@/lib/year-in-review-access.server";
import { RENDER_PACES } from "@/lib/year-in-review-batch";
import {
  drainRenderQueue,
  setBatchesPaused,
} from "@/lib/year-in-review-render.server";
import {
  getRenderSettings,
  saveRenderSettings,
} from "@/lib/year-in-review-settings";

const bodySchema = z
  .object({
    paused: z.boolean().optional(),
    pace: z.enum(RENDER_PACES).optional(),
  })
  .refine((body) => body.paused !== undefined || body.pace !== undefined);

/**
 * PUT /api/admin/year-in-review/render  { paused?, pace? }
 *
 * Pauses or resumes batch rendering, and sets how much of the server a batch
 * video may use. Pausing stops the batch video under way straight away;
 * videos people ask for still render. A new pace applies from the next video.
 */
export async function PUT(request: Request) {
  const manager = await requireYearInReviewManager();
  if (manager instanceof NextResponse) return manager;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { paused, pace } = parsed.data;
  if (pace !== undefined) await saveRenderSettings({ pace }, manager.id);
  if (paused !== undefined) {
    await setBatchesPaused(paused, manager.id);
    if (!paused) after(() => drainRenderQueue());
  }
  return NextResponse.json(await getRenderSettings());
}
