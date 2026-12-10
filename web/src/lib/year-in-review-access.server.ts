import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { getMobileUser } from "@/lib/mobile-auth";
import type { EngagementPlatform } from "@/lib/year-in-review-engagement";
import { isTracked } from "@/lib/year-in-review-engagement.server";
import {
  canManageYearInReview,
  canViewYearInReview,
  getYearInReviewSettings,
  selectableYears,
} from "@/lib/year-in-review-settings";

/**
 * Who an Everybody Eats, Served video request is for. Works for the web
 * (session) and the app (bearer token) alike: everyone gets their own video
 * once it's switched on (managers before then too), and managers can ask for
 * anyone's, for any recent year, with `?userId=` and `?year=`. `isManager`
 * says whether they may do more than watch, such as force a re-render.
 * `tracked` says whether this counts towards the admin page's engagement
 * numbers (their own video, released), and `platform` where it came from.
 */
export async function resolveVideoRequest(request: Request): Promise<
  | {
      userId: string;
      year: number;
      isManager: boolean;
      tracked: boolean;
      platform: EngagementPlatform;
    }
  | NextResponse
> {
  const mobileUser = await getMobileUser(request);
  const session = mobileUser ? null : await getServerSession(authOptions);
  const viewer = mobileUser
    ? { id: mobileUser.id, role: mobileUser.role, email: mobileUser.email }
    : session?.user
      ? {
          id: session.user.id,
          role: session.user.role,
          email: session.user.email,
        }
      : null;
  if (!viewer) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const isManager = canManageYearInReview(viewer);
  const userId = params.get("userId") || viewer.id;
  if (userId !== viewer.id && !isManager) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const settings = await getYearInReviewSettings();
  const platform: EngagementPlatform = mobileUser ? "APP" : "WEB";
  const ownVideo = userId === viewer.id;
  const requestedYear = params.get("year");
  if (requestedYear && isManager) {
    const year = Number(requestedYear);
    if (!selectableYears().includes(year)) {
      return NextResponse.json({ error: "Invalid year" }, { status: 400 });
    }
    return {
      userId,
      year,
      isManager,
      tracked: isTracked(settings, { ownVideo, year }),
      platform,
    };
  }
  if (!canViewYearInReview(settings, viewer)) {
    return NextResponse.json(
      { error: "Everybody Eats, Served isn't available yet" },
      { status: 403 },
    );
  }
  return {
    userId,
    year: settings.year,
    isManager,
    tracked: isTracked(settings, { ownVideo, year: settings.year }),
    platform,
  };
}

/**
 * The signed-in manager behind an admin Everybody Eats, Served request, or
 * the 403 to send back.
 */
export async function requireYearInReviewManager(): Promise<
  { id: string } | NextResponse
> {
  const session = await getServerSession(authOptions);
  if (!session?.user || !canManageYearInReview(session.user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  return { id: session.user.id };
}

/** Where the finished MP4 is served from, for this person and year. */
export function videoFileUrl(userId: string, year: number, hash: string) {
  const params = new URLSearchParams({
    userId,
    year: String(year),
    v: hash.slice(0, 12),
  });
  return `/api/year-in-review/video/file?${params}`;
}
