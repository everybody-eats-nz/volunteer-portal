import { after, NextResponse } from "next/server";
import { resolveVideoRequest } from "@/lib/year-in-review-access.server";
import { recordServedEvent } from "@/lib/year-in-review-engagement.server";
import { getReadyVideoPath } from "@/lib/year-in-review-render.server";
import { readVideo } from "@/lib/year-in-review-video-storage.server";

/**
 * GET /api/year-in-review/video/file
 *
 * The finished MP4, for its owner (or an admin). Served through here rather
 * than a storage URL because the bucket is private: the video has names and
 * friends' photos in it.
 *
 * The app only downloads it when the volunteer taps Save or share, so an app
 * download counts as a share. The web page fetches it ahead of a tap (so its
 * Share opens instantly) and reports its own Download and Share instead.
 */
export async function GET(request: Request) {
  const target = await resolveVideoRequest(request);
  if (target instanceof NextResponse) return target;

  const storagePath = await getReadyVideoPath(target.userId, target.year);
  const video = storagePath ? await readVideo(storagePath) : null;
  if (!video) {
    return NextResponse.json({ error: "Video not ready" }, { status: 404 });
  }

  if (target.tracked && target.platform === "APP") {
    const { userId, year, platform } = target;
    after(() => recordServedEvent({ userId, year, platform, kind: "SHARED" }));
  }

  return new Response(new Uint8Array(video), {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(video.byteLength),
      "Content-Disposition": `attachment; filename="everybody-eats-served-${target.year}.mp4"`,
      // Personal, so never in a shared cache. The URL carries a version, so
      // the browser may keep it.
      "Cache-Control": "private, max-age=3600",
    },
  });
}
