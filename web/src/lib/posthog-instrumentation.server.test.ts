import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@/lib/posthog-server", () => ({
  getPostHogServer: () => ({ captureException }),
}));

import { captureRequestError } from "./posthog-instrumentation.server";

function request(cookie?: string | string[]) {
  return { path: "/", method: "GET", headers: { cookie } };
}

function posthogCookie(value: string) {
  return `theme=dark; ph_phc_abc_posthog=${encodeURIComponent(value)}; other=1`;
}

describe("captureRequestError", () => {
  beforeEach(() => {
    captureException.mockClear();
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_abc");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("attributes the error to the browser's PostHog person", () => {
    const error = new Error("boom");
    const cookie = posthogCookie(JSON.stringify({ distinct_id: "person-1" }));

    captureRequestError(error, request(cookie));
    captureRequestError(error, request(cookie.split("; ")));

    expect(captureException.mock.calls).toEqual([
      [error, "person-1"],
      [error, "person-1"],
    ]);
  });

  it("still reports the error without a usable cookie", () => {
    const error = new Error("boom");

    captureRequestError(error, request());
    captureRequestError(error, request(posthogCookie("not json")));

    expect(captureException.mock.calls).toEqual([
      [error, undefined],
      [error, undefined],
    ]);
  });

  it("wraps thrown values that are not errors", () => {
    captureRequestError("boom", request());

    expect(captureException.mock.calls[0][0]).toEqual(new Error("boom"));
  });

  it("does nothing without a PostHog key", () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "");

    captureRequestError(new Error("boom"), request());

    expect(captureException).not.toHaveBeenCalled();
  });
});
