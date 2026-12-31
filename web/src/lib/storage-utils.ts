/**
 * Pure utility functions extracted from storage.ts
 * These don't depend on a storage client and can be safely imported anywhere
 */

// Allowed file types
export const ALLOWED_FILE_TYPES = {
  PDF: ["application/pdf"],
  IMAGE: ["image/jpeg", "image/jpg", "image/png", "image/gif", "image/webp"],
  DOCUMENT: [
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ],
};

// Max file size: 4MB (Vercel serverless function payload limit)
export const MAX_FILE_SIZE = 4 * 1024 * 1024;

/**
 * Get file extension from filename
 */
export function getFileExtension(filename: string): string {
  return filename.split(".").pop()?.toLowerCase() || "";
}

/**
 * Format file size for display
 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
}

const DOT_SEGMENT = /(^|[\\/])(\.|%2e){1,2}([\\/]|$)/i;

/**
 * Object path for a public URL that points into one of OUR buckets, or null.
 *
 * Use this before deleting an object named by a URL that a user could have
 * influenced. A looser match on the path alone would let a stored URL such as
 * `https://elsewhere/storage/v1/object/public/x/uploads/someone-elses.jpg`
 * resolve to a real path in whichever bucket the caller deletes from.
 *
 * Both places our files can live count as ours, whichever one is in use: rows
 * keep their old URL until it is rewritten, and object keys are the same in
 * both, so the path is right either way.
 *
 * Returns null unless the URL is on one of those addresses, inside the given
 * bucket, and free of dot segments. The path is percent-decoded, as storage
 * keys are: public URLs carry the encoded form.
 */
export function extractOwnBucketPath(
  url: string,
  bucket: string,
  supabaseUrl: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL,
  storageUrl: string | undefined = process.env.NEXT_PUBLIC_STORAGE_URL
): string | null {
  return (
    (supabaseUrl
      ? pathUnder(`${supabaseUrl}/storage/v1/object/public/${bucket}/`, url)
      : null) ??
    (storageUrl ? pathUnder(`${storageUrl}/${bucket}/`, url) : null)
  );
}

/** The decoded path of `url` below `base`, or null if it isn't below it. */
function pathUnder(base: string, url: string): string | null {
  try {
    // Compare the raw text as well as the parsed form: URL parsing resolves
    // dot segments, so "/public/<bucket>/../other/x" would otherwise slip by.
    if (DOT_SEGMENT.test(url.split(/[?#]/)[0])) return null;

    const parsed = new URL(url);
    const root = new URL(base);
    if (parsed.origin !== root.origin) return null;

    // The setting may or may not end in a slash.
    const prefix = root.pathname.replace(/\/{2,}/g, "/");
    if (!parsed.pathname.startsWith(prefix)) return null;

    // Checked again once decoded, so an encoded slash or a double-encoded
    // dot cannot reintroduce a segment that climbs out of the bucket.
    const path = decodeURIComponent(parsed.pathname.slice(prefix.length));
    if (path.length === 0 || DOT_SEGMENT.test(path)) return null;
    return path;
  } catch {
    return null;
  }
}
