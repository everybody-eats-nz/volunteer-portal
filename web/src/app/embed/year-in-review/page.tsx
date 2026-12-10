import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { after } from "next/server";
import { getMobileUserFromHeaders } from "@/lib/mobile-auth";
import {
  canViewYearInReview,
  getYearInReviewSettings,
} from "@/lib/year-in-review-settings";
import { getVolunteerYearInReview } from "@/lib/year-in-review.server";
import {
  createEventToken,
  isTracked,
  recordServedEvent,
} from "@/lib/year-in-review-engagement.server";
import { YearInReviewPlayerFrame } from "@/components/year-in-review/year-in-review-player-frame";

export const metadata: Metadata = {
  // Already names the brand, so it skips the "| Everybody Eats" template.
  title: { absolute: "Everybody Eats, Served" },
  robots: { index: false, follow: false },
};

/**
 * The Everybody Eats, Served player for the mobile app, which opens this page
 * in a WebView with the volunteer's bearer token as an Authorization header. No
 * site header or footer (see isEmbedPath); the app draws its own, and its own
 * Save or share button (it fetches the server-rendered MP4 natively).
 */
export default function YearInReviewEmbedPage() {
  return (
    <div className="min-h-dvh bg-forest-700 px-4 py-4 text-cream-50">
      <Suspense fallback={<Message>Loading your year…</Message>}>
        <EmbedContent />
      </Suspense>
    </div>
  );
}

async function EmbedContent() {
  const user = await getMobileUserFromHeaders(await headers());
  if (!user) {
    return <Message>Sign in again to see your year, served.</Message>;
  }

  const settings = await getYearInReviewSettings();
  if (!canViewYearInReview(settings, user)) {
    return <Message>Everybody Eats, Served isn&apos;t out yet.</Message>;
  }

  const data = await getVolunteerYearInReview(user.id, settings.year);
  if (!data) {
    return (
      <Message>
        No shifts in {settings.year} yet. Once you&apos;ve done one, we&apos;ll
        serve up your year here.
      </Message>
    );
  }

  // Plays are reported from the page, which has no bearer token of its own
  // after this first load, so it gets a token for them.
  const tracked = {
    userId: user.id,
    year: settings.year,
    platform: "APP" as const,
  };
  const counts = isTracked(settings, { ownVideo: true, year: settings.year });
  if (counts) {
    after(() => recordServedEvent({ ...tracked, kind: "OPENED" }));
  }

  return (
    <YearInReviewPlayerFrame
      data={data}
      eventToken={counts ? createEventToken(tracked) : null}
      // Fills the WebView, which the app sizes to leave room for its button.
      className="mx-auto max-w-[min(100%,calc((100dvh-3rem)*9/16))] rounded-3xl ring-1 ring-cream-50/15"
    />
  );
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <p
      data-testid="year-in-review-embed-message"
      className="mx-auto max-w-sm pt-24 text-center text-lg text-cream-50/85"
    >
      {children}
    </p>
  );
}
