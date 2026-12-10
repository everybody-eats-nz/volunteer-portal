import type { ClientKind } from "@/lib/year-in-review-engagement";

/**
 * Tells the server what the volunteer just did with their video, for the
 * admin page's engagement numbers. `token` comes from the page (null when the
 * viewer doesn't count, such as an admin watching someone else's), and the
 * beacon survives the page closing straight after, as it may at the end of
 * the video. Fire and forget: nothing waits on it.
 */
export function reportServedEvent(token: string | null, kind: ClientKind) {
  if (!token) return;
  const body = JSON.stringify({ kind, token });
  const url = "/api/year-in-review/events";
  try {
    const sent = navigator.sendBeacon?.(
      url,
      new Blob([body], { type: "application/json" }),
    );
    if (!sent) {
      void fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Analytics never gets in the way of the video.
  }
}
