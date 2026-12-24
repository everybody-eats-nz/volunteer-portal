import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@/lib/posthog-server", () => ({
  getPostHogServer: () => ({ captureException }),
}));

import { captureRequestError } from "./posthog-instrumentation.server";

function request(cookie?: string | string[]) {
  return { path: "/", method: "GET", headers: { cookie } };
}

const context = {
  routerKind: "App Router",
  routePath: "/surveys/[token]",
  routeType: "render",
  renderSource: "react-server-components",
  revalidateReason: undefined,
} as const;

const properties = {
  route: "/surveys/[token]",
  route_type: "render",
  method: "GET",
};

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

    captureRequestError(error, request(cookie), context);
    captureRequestError(error, request(cookie.split("; ")), context);

    expect(captureException.mock.calls).toEqual([
      [error, "person-1", properties],
      [error, "person-1", properties],
    ]);
  });

  it("still reports the error without a usable cookie", () => {
    const error = new Error("boom");

    captureRequestError(error, request(), context);
    captureRequestError(error, request(posthogCookie("not json")), context);

    expect(captureException.mock.calls).toEqual([
      [error, undefined, properties],
      [error, undefined, properties],
    ]);
  });

  it("wraps thrown values that are not errors", () => {
    captureRequestError("boom", request(), context);

    expect(captureException.mock.calls[0][0]).toEqual(new Error("boom"));
  });

  it("does nothing without a PostHog key", () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "");

    captureRequestError(new Error("boom"), request(), context);

    expect(captureException).not.toHaveBeenCalled();
  });
});
