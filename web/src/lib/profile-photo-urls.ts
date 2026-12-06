import { createHash } from "node:crypto";
import { getBaseUrl } from "@/lib/utils";

/**
 * Most volunteers' `profilePhotoUrl` is an inline `data:` URI from the old
 * upload path, about 7.6KB of base64 each. Inlined into an API payload it is
 * sent again with every response that mentions that volunteer, once per
 * mention: the mobile Shifts tab named one per visible signup across a
 * quarter of every restaurant's shifts, which ran to megabytes per refresh on
 * volunteers' mobile data.
 *
 * Payloads therefore carry a URL to the photo instead, served by
 * `/api/photos/[userId]/[hash]` as an immutable image. The app's image cache
 * then downloads each photo once. Hosted URLs (Supabase uploads, OAuth
 * avatars) pass through untouched.
 *
 * The hash is of the stored photo itself, so the URL changes whenever the
 * photo does (old URLs stop resolving rather than serving a stale face), and
 * it can't be guessed from a user id: only someone who was sent the URL can
 * fetch the photo, the same model as a Supabase public URL.
 */

const DATA_URI = /^data:(image\/[a-z0-9.+-]+);base64,/i;

/**
 * Image types the photo route will serve. SVG is deliberately absent: served
 * from our own origin it could run script.
 */
const SERVABLE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/avif",
]);

/**
 * Stored inline (any `data:` URI). Says nothing about whether it is a
 * servable image: {@link decodeInlinePhoto} is the strict check.
 */
export function isInlinePhoto(url: string | null | undefined): url is string {
  return typeof url === "string" && url.startsWith("data:");
}

/** URL-safe digest of a stored inline photo, used as the photo URL's key. */
export function inlinePhotoHash(dataUri: string): string {
  return createHash("sha256").update(dataUri).digest("base64url").slice(0, 22);
}

/** Path of the route that serves a user's inline photo. */
export function inlinePhotoPath(userId: string, dataUri: string): string {
  return `/api/photos/${encodeURIComponent(userId)}/${inlinePhotoHash(dataUri)}`;
}

/**
 * The photo URL to put in an API payload for this user: a cacheable URL in
 * place of an inline `data:` URI, anything else as it is.
 */
export function apiPhotoUrl(
  userId: string,
  url: string | null | undefined
): string | null {
  if (!url) return null;
  if (!isInlinePhoto(url)) return url;
  return `${getBaseUrl()}${inlinePhotoPath(userId, url)}`;
}

/**
 * {@link apiPhotoUrl}, remembered per user for one response. Payloads such as
 * the shifts list name the same volunteer many times; this hashes each photo
 * once. Create one per request: a user's photo can change between requests.
 */
export function createApiPhotoUrlResolver(): (
  userId: string,
  url: string | null | undefined
) => string | null {
  const seen = new Map<string, string | null>();
  return (userId, url) => {
    if (!isInlinePhoto(url)) return url ?? null;
    const cached = seen.get(userId);
    if (cached !== undefined) return cached;
    const resolved = apiPhotoUrl(userId, url);
    seen.set(userId, resolved);
    return resolved;
  };
}

/** Decode a stored inline photo for serving, or null if it isn't servable. */
export function decodeInlinePhoto(
  dataUri: string
): { contentType: string; body: Buffer } | null {
  const match = DATA_URI.exec(dataUri);
  if (!match) return null;
  const contentType = match[1].toLowerCase();
  if (!SERVABLE_TYPES.has(contentType)) return null;
  const body = Buffer.from(dataUri.slice(match[0].length), "base64");
  if (body.length === 0) return null;
  return {
    contentType: contentType === "image/jpg" ? "image/jpeg" : contentType,
    body,
  };
}

/** Messages (or any rows with a `sender`) with their senders' photos as URLs. */
export function withSenderPhotoUrls<
  T extends { sender: { id: string; profilePhotoUrl: string | null } },
>(rows: T[]): T[] {
  const photoUrl = createApiPhotoUrlResolver();
  return rows.map((row) => ({
    ...row,
    sender: {
      ...row.sender,
      profilePhotoUrl: photoUrl(row.sender.id, row.sender.profilePhotoUrl),
    },
  }));
}
