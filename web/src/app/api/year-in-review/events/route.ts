import { NextResponse } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import { CLIENT_KINDS, type ClientKind } from "@/lib/year-in-review-engagement";
import {
  isTracked,
  readEventToken,
  recordServedEvent,
} from "@/lib/year-in-review-engagement.server";
import { getYearInReviewSettings } from "@/lib/year-in-review-settings";

/**
 * POST /api/year-in-review/events  { kind, token }
 *
 * What a volunteer did with their Everybody Eats, Served video in the
 * browser: played it, watched to the end, downloaded or shared it. The token
 * comes from the page that showed them the video (see
 * lib/year-in-review-engagement.server), so this works from the app's web
 * view too. Sent with sendBeacon, so it answers 204 and nobody reads it.
 */

// Plenty for someone rewatching; stops a stuck loop filling the table.
const limiter = rateLimit({ windowMs: 10 * 60 * 1000, maxRequests: 40 });

export async function POST(request: Request) {
  let body: { kind?: unknown; token?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const target = readEventToken(body.token);
  if (!target) {
    return NextResponse.json({ error: "Invalid token" }, { status: 401 });
  }
  const kind = body.kind as ClientKind;
  if (!CLIENT_KINDS.includes(kind)) {
    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  }
  if (!limiter(`year-in-review-events:${target.userId}`).success) {
    return NextResponse.json({ error: "Too many events" }, { status: 429 });
  }

  // A page left open across a take-down or a change of year stops counting.
  const settings = await getYearInReviewSettings();
  if (isTracked(settings, { ownVideo: true, year: target.year })) {
    await recordServedEvent({ ...target, kind });
  }
  return new Response(null, { status: 204 });
}
