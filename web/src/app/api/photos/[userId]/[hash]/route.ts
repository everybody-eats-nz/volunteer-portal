import { prisma } from "@/lib/prisma";
import {
  decodeInlinePhoto,
  inlinePhotoHash,
  isInlinePhoto,
} from "@/lib/profile-photo-urls";

/**
 * GET /api/photos/[userId]/[hash]
 *
 * Serves a volunteer's inline (`data:` URI) profile photo as an image, so API
 * payloads can link to it instead of inlining it (see profile-photo-urls.ts).
 *
 * No session: the app's image loader doesn't send one, and the URL is the
 * credential. `hash` is a digest of the stored photo, so a URL only resolves
 * for the photo it was minted for. Once that photo is replaced the old URL
 * 404s, which lets the response be cached for good.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ userId: string; hash: string }> }
) {
  const { userId, hash } = await params;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { profilePhotoUrl: true },
  });
  const stored = user?.profilePhotoUrl;

  if (!isInlinePhoto(stored) || inlinePhotoHash(stored) !== hash) {
    return notFound();
  }
  const photo = decodeInlinePhoto(stored);
  if (!photo) return notFound();

  return new Response(new Uint8Array(photo.body), {
    headers: {
      "Content-Type": photo.contentType,
      "Content-Length": String(photo.body.length),
      // The URL is keyed to this exact photo, so it never changes.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function notFound() {
  // Not cached: the next payload carries the photo's current URL anyway, and
  // a cached miss would outlive a photo restored by an admin.
  return new Response(null, {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
}
