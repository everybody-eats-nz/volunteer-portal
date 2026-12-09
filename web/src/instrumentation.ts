/**
 * Runs once when the server starts.
 *
 * Everybody Eats, Served videos render in a loop inside this process, which
 * something has to start. Requests do that as they come in, but a deploy in
 * the middle of a batch would otherwise leave the batch waiting until an
 * admin next opened the page. So a minute after boot (once the container
 * being replaced has gone) the loop picks up whatever was left.
 */
export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NODE_ENV === "production"
  ) {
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
}
