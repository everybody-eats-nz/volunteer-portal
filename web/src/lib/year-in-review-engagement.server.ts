import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  summariseEngagement,
  type EngagementKind,
  type EngagementPlatform,
  type ServedEngagement,
} from "@/lib/year-in-review-engagement";
import type { YearInReviewSettings } from "@/lib/year-in-review-settings";
import { listYearInReviewShiftCounts } from "@/lib/year-in-review.server";

/**
 * Records what volunteers do with their Everybody Eats, Served video and reads
 * it back for the admin page. Only the owner's own use of a released year
 * counts: an admin checking the video before release, or watching someone
 * else's, would only muddy the numbers.
 *
 * The server records opening the page or screen (when it renders) and the
 * app's Save or share (when it downloads the MP4). Plays, finishes and the
 * web page's Download and Share happen in the browser, which reports them to
 * POST /api/year-in-review/events with a token signed here. A token rather
 * than the session because the app's player is a web view that only sends
 * its bearer token with the page itself, not with later requests.
 */

type Tracked = { userId: string; year: number; platform: EngagementPlatform };

/** Whether a viewer's use of their video for `year` counts. */
export function isTracked(
  settings: YearInReviewSettings,
  { ownVideo, year }: { ownVideo: boolean; year: number },
): boolean {
  return settings.enabled && ownVideo && year === settings.year;
}

/** Never throws: a lost event must not break the page it came from. */
export async function recordServedEvent(
  target: Tracked & { kind: EngagementKind },
): Promise<void> {
  try {
    await prisma.yearInReviewEvent.create({ data: target });
  } catch (error) {
    console.error("Couldn't record an Everybody Eats, Served event:", error);
  }
}

function secret(): string {
  const value = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!value) {
    throw new Error("AUTH_SECRET (or NEXTAUTH_SECRET) is required");
  }
  return value;
}

const sign = (payload: string) =>
  createHmac("sha256", `year-in-review-events:${secret()}`)
    .update(payload)
    .digest("base64url");

/**
 * How long a page's token reports for. Each page load gets a fresh one, so
 * this only has to outlast a page left open; a token that leaks stops
 * working soon after.
 */
export const EVENT_TOKEN_TTL_MS = 2 * 24 * 60 * 60 * 1000;

/** Lets the browser showing this person's video report what they do with it. */
export function createEventToken(
  { userId, year, platform }: Tracked,
  now: Date = new Date(),
): string {
  const payload = Buffer.from(
    JSON.stringify({
      u: userId,
      y: year,
      p: platform,
      e: now.getTime() + EVENT_TOKEN_TTL_MS,
    }),
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** Who a token is for, or null if it wasn't signed here or has expired. */
export function readEventToken(
  token: unknown,
  now: Date = new Date(),
): Tracked | null {
  if (typeof token !== "string") return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return null;
  }
  try {
    const { u, y, p, e } = JSON.parse(
      Buffer.from(payload, "base64url").toString(),
    );
    if (
      typeof u !== "string" ||
      !Number.isInteger(y) ||
      (p !== "WEB" && p !== "APP") ||
      typeof e !== "number" ||
      e <= now.getTime()
    ) {
      return null;
    }
    return { userId: u, year: y, platform: p };
  } catch {
    return null;
  }
}

/** The "How it's landing" numbers for `year`. */
export async function getServedEngagement(
  year: number,
): Promise<ServedEngagement> {
  const [people, events] = await Promise.all([
    listYearInReviewShiftCounts(year),
    prisma.yearInReviewEvent.findMany({
      where: { year },
      select: { userId: true, kind: true, platform: true, createdAt: true },
    }),
  ]);
  return summariseEngagement({ year, people, events });
}
