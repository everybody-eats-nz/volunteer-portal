import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  decodeInlinePhoto,
  inlinePhotoHash,
  isInlinePhoto,
} from "@/lib/profile-photo-urls";
import { getClientIdentifier, rateLimit } from "@/lib/rate-limit";

/**
 * Per client IP. Generous on purpose: a whole restaurant's crew can share one
 * wifi address, and a fresh install loads every avatar on its first screens.
 * After that each photo is cached on the device, so steady traffic is tiny.
 */
const photoLimiter = rateLimit({ windowMs: 60_000, maxRequests: 600 });

/**
 * GET /api/photos/[userId]/[hash]
 *
 * Serves a volunteer's inline (`data:` URI) profile photo as an image, so API
 * payloads can link to it instead of inlining it (see profile-photo-urls.ts).
 *
 * No session: the app's image loader doesn't send one, and the URL is the
 * credential. `hash` is a digest of the stored photo, so a URL only resolves
 * for the photo it was minted for, and only reaches people an endpoint chose
 * to show that volunteer to (the same visibility rules that used to gate the
 * inline photo). Like a Supabase public URL, though, a URL someone has seen
 * keeps working for anyone they share it with until the photo changes. Once
 * that photo is replaced the old URL 404s, which lets the response be cached
 * for good.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string; hash: string }> }
) {
  const limit = photoLimiter(getClientIdentifier(request));
  if (!limit.success) {
    return new Response(null, {
      status: 429,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": String(
          Math.max(1, Math.ceil((limit.resetTime - Date.now()) / 1000))
        ),
      },
    });
  }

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
      // The URL is keyed to this exact photo, so it never changes. `private`
      // keeps it to the device's own cache: no shared proxy holds a copy.
      "Cache-Control": "private, max-age=31536000, immutable",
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
