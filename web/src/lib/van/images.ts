/**
 * Whether `next/image` is allowed to optimise a van photo's source.
 *
 * `next/image` does not degrade when a src points at a host missing from
 * `remotePatterns` — it throws, and one bad row takes the whole Vans page down
 * to the error boundary. Photos are uploaded to our own storage now, but the
 * field the fleet screen replaced was a free-text URL box, so a vehicle in
 * production can hold any host at all. Anything we cannot prove is configured renders
 * unoptimised instead: the photo still shows, and it cannot throw.
 */
export function canOptimiseImage(src: string): boolean {
  if (src.startsWith("/")) return true;
  try {
    const { protocol, hostname, origin } = new URL(src);
    if (protocol === "https:" && hostname.endsWith(".supabase.co")) return true;
    // Read literally, not through a helper: Next inlines it at build time.
    const storageUrl = process.env.NEXT_PUBLIC_STORAGE_URL;
    return Boolean(storageUrl) && origin === new URL(storageUrl!).origin;
  } catch {
    return false;
  }
}
