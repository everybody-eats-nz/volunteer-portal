import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth-options";
import {
  canManageYearInReview,
  getTwinWeighting,
  saveTwinWeighting,
} from "@/lib/year-in-review-settings";
import { TWIN_PARTS } from "@/lib/year-in-review";

const share = z.number().min(0).max(1);

const weightingSchema = z.object({
  weights: z
    .object({ roles: share, weekdays: share, months: share, volume: share })
    // All-zero weights would score every candidate the same.
    .refine((weights) => TWIN_PARTS.some((part) => weights[part] > 0), {
      message: "At least one part has to count",
    }),
  floor: share,
});

/**
 * PUT /api/admin/year-in-review/twin-weighting
 *
 * What the twin scene matches on: how much each part of a year counts, and
 * how close two years have to be in size to be twins. Applies to every video
 * made from here on; videos already made keep the twin they were made with.
 */
export async function PUT(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !canManageYearInReview(session.user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const parsed = weightingSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid weighting" }, { status: 400 });
  }

  await saveTwinWeighting(parsed.data, session.user.id);
  return NextResponse.json({ weighting: await getTwinWeighting() });
}
