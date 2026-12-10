import { vi, describe, it, expect, beforeAll, beforeEach } from "vitest";

const { create, getYearInReviewSettings } = vi.hoisted(() => ({
  create: vi.fn(),
  getYearInReviewSettings: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { yearInReviewEvent: { create } },
}));
vi.mock("@/lib/year-in-review-settings", () => ({ getYearInReviewSettings }));

import { POST } from "./route";
import {
  createEventToken,
  EVENT_TOKEN_TTL_MS,
} from "@/lib/year-in-review-engagement.server";

const post = (body: unknown) =>
  POST(
    new Request("http://localhost/api/year-in-review/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

const tokenFor = (userId: string, now?: Date) =>
  createEventToken({ userId, year: 2026, platform: "APP" }, now);

describe("POST /api/year-in-review/events", () => {
  beforeAll(() => vi.stubEnv("NEXTAUTH_SECRET", "test-secret"));

  beforeEach(() => {
    vi.clearAllMocks();
    getYearInReviewSettings.mockResolvedValue({ enabled: true, year: 2026 });
  });

  it("records a play for the person the token is for", async () => {
    const res = await post({ kind: "PLAYED", token: tokenFor("user-1") });
    expect(res.status).toBe(204);
    expect(create).toHaveBeenCalledWith({
      data: { userId: "user-1", year: 2026, platform: "APP", kind: "PLAYED" },
    });
  });

  it("turns away a token that wasn't signed here", async () => {
    const res = await post({ kind: "PLAYED", token: "abc.def" });
    expect(res.status).toBe(401);
    expect(create).not.toHaveBeenCalled();
  });

  it("turns away an expired token", async () => {
    const issued = new Date(Date.now() - EVENT_TOKEN_TTL_MS - 1000);
    const res = await post({
      kind: "PLAYED",
      token: tokenFor("user-1", issued),
    });
    expect(res.status).toBe(401);
  });

  it("only takes the kinds a browser reports, never an open", async () => {
    const res = await post({ kind: "OPENED", token: tokenFor("user-1") });
    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("stops counting once the year is taken down", async () => {
    getYearInReviewSettings.mockResolvedValue({ enabled: false, year: 2026 });
    const res = await post({ kind: "FINISHED", token: tokenFor("user-1") });
    expect(res.status).toBe(204);
    expect(create).not.toHaveBeenCalled();
  });

  it("stops one person filling the table", async () => {
    const token = tokenFor("rapid-user");
    const statuses = [];
    for (let i = 0; i < 41; i++) {
      statuses.push((await post({ kind: "PLAYED", token })).status);
    }
    expect(statuses.slice(0, 40).every((status) => status === 204)).toBe(true);
    expect(statuses[40]).toBe(429);
  });
});
