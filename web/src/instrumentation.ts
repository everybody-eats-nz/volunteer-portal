import type { Instrumentation } from "next";

/**
 * Next's server startup and error hooks. This must stay the only
 * instrumentation file: with another at the project root, Next runs that one
 * and silently ignores this one.
 *
 * Next also builds this file for the edge runtime. Keep Node-only imports
 * directly inside the NEXT_RUNTIME checks, where that build can drop them.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Everybody Eats, Served videos render in a loop inside this process,
    // which something has to start. Requests do that as they come in, but a
    // deploy in the middle of a batch would otherwise leave the batch waiting
    // until an admin next opened the page. So a minute after boot the loop
    // picks up whatever was left. It only takes renders whose process has
    // stopped touching them, so the container being replaced can still be
    // finishing one.
    if (process.env.NODE_ENV === "production") {
      setTimeout(() => {
        import("@/lib/year-in-review-render.server")
          .then((render) => render.resumeRendersAfterRestart())
          .catch((error) =>
            console.error(
              "Couldn't resume Everybody Eats, Served renders",
              error,
            ),
          );
      }, 60_000).unref();
    }

    // Analytics must never stop the server from starting.
    try {
      const { startLlmAnalytics } = await import(
        "@/lib/posthog-instrumentation.server"
      );
      await startLlmAnalytics();
    } catch (error) {
      console.error("Couldn't start LLM analytics", error);
    }
  }
}

export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { captureRequestError } = await import(
      "@/lib/posthog-instrumentation.server"
    );
    captureRequestError(error, request, context);
  }
};
