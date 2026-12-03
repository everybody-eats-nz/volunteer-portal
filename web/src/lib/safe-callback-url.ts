/**
 * Validation for `callbackUrl` and similar "where to go next" parameters, which
 * anyone can set by writing a link. Use it before navigating to one: NextAuth
 * checks the URLs it redirects to itself, but `router.push` and friends follow
 * whatever they are given.
 */

const DEFAULT_CALLBACK_URL = "/dashboard";

// Only ever used to resolve a path and see whether it stayed put.
const PLACEHOLDER_ORIGIN = "https://callback.invalid";

// Backslashes are read as slashes by URL parsers, and tabs and newlines are
// stripped before parsing, so either can change what a path points at.
const UNSAFE_CHARACTERS = /[\\\u0000-\u001f\u007f]/;

/** Undoes percent-encoding of ASCII characters, however many layers deep. */
function decodeAscii(value: string): string {
  let current = value;
  let previous: string;
  do {
    previous = current;
    current = previous.replace(/%([0-7][0-9a-f])/gi, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16))
    );
  } while (current !== previous);
  return current;
}

function isPathOnThisSite(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  if (UNSAFE_CHARACTERS.test(path)) return false;

  // Dot segments can collapse into a leading `//`.
  const resolved = new URL(path, PLACEHOLDER_ORIGIN);
  return (
    resolved.origin === PLACEHOLDER_ORIGIN &&
    !resolved.pathname.startsWith("//")
  );
}

/**
 * Returns `value` when it is a path on this site, otherwise `fallback`.
 *
 * Accepts paths such as `/admin/shifts/123?tab=signups`. The path must still be
 * one after percent-decoding; the query string and fragment are left alone.
 *
 * Pass `origin` (the site's own, e.g. `window.location.origin`) to also accept
 * absolute URLs on it, which NextAuth puts in `callbackUrl` when it sends
 * someone back to the login page. These are returned as paths.
 */
export function safeCallbackUrl(
  value: string | null | undefined,
  {
    fallback = DEFAULT_CALLBACK_URL,
    origin,
  }: { fallback?: string; origin?: string } = {}
): string {
  if (!value) return fallback;

  let path = value;
  if (origin) {
    if (value === origin) path = "/";
    else if (value.startsWith(`${origin}/`)) path = value.slice(origin.length);
  }

  const pathname = path.split(/[?#]/)[0];
  const isSafe =
    isPathOnThisSite(path) &&
    isPathOnThisSite(decodeAscii(pathname));

  return isSafe ? path : fallback;
}
