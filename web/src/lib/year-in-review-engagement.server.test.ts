import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import {
  createEventToken,
  EVENT_TOKEN_TTL_MS,
  isTracked,
  readEventToken,
} from "./year-in-review-engagement.server";

const target = { userId: "user-1", year: 2026, platform: "APP" as const };

describe("event tokens", () => {
  beforeAll(() => vi.stubEnv("NEXTAUTH_SECRET", "test-secret"));
  afterAll(() => vi.unstubAllEnvs());

  it("reads back who a token is for", () => {
    expect(readEventToken(createEventToken(target))).toEqual(target);
  });

  it("turns away a token someone changed to count for another person", () => {
    const [, signature] = createEventToken(target).split(".");
    const forged = Buffer.from(
      JSON.stringify({ u: "someone-else", y: 2026, p: "APP" }),
    ).toString("base64url");
    expect(readEventToken(`${forged}.${signature}`)).toBeNull();
  });

  it("stops working once it has expired", () => {
    const issued = new Date("2026-12-10T00:00:00Z");
    const token = createEventToken(target, issued);
    const justBefore = new Date(issued.getTime() + EVENT_TOKEN_TTL_MS - 1);
    const justAfter = new Date(issued.getTime() + EVENT_TOKEN_TTL_MS);
    expect(readEventToken(token, justBefore)).toEqual(target);
    expect(readEventToken(token, justAfter)).toBeNull();
  });

  it("turns away anything that isn't a token", () => {
    expect(readEventToken(undefined)).toBeNull();
    expect(readEventToken("")).toBeNull();
    expect(readEventToken("abc")).toBeNull();
    expect(readEventToken(`${createEventToken(target)}.extra`)).toBeNull();
  });
});

describe("isTracked", () => {
  const live = { enabled: true, year: 2026 };

  it("counts someone's own video for the live year", () => {
    expect(isTracked(live, { ownVideo: true, year: 2026 })).toBe(true);
  });

  it("leaves out previews, other people's videos and other years", () => {
    expect(
      isTracked({ ...live, enabled: false }, { ownVideo: true, year: 2026 }),
    ).toBe(false);
    expect(isTracked(live, { ownVideo: false, year: 2026 })).toBe(false);
    expect(isTracked(live, { ownVideo: true, year: 2025 })).toBe(false);
  });
});
