import { Suspense } from "react";
import { connection } from "next/server";
import { getOAuthProviders } from "@/lib/auth-providers";
import LoginClient from "./login-client";
import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Sign in",
  description:
    "Sign in to your Everybody Eats volunteer account to manage shifts, track achievements, and connect with the community.",
  path: "/login",
});

/**
 * Reads the OAuth providers per request. Which providers exist depends on
 * runtime-only env vars (Apple's key, Google's client ID), which are not
 * present at build time, so without connection() the page is prerendered
 * during the build and the buttons are frozen to whatever the build saw.
 */
async function LoginWithProviders() {
  await connection();
  const providers = getOAuthProviders();
  return <LoginClient providers={providers} />;
}

/**
 * Server Component wrapper for the login page
 * Fetches OAuth providers server-side to prevent layout shifts
 */
export default function LoginPage() {
  return (
    <Suspense>
      <LoginWithProviders />
    </Suspense>
  );
}
