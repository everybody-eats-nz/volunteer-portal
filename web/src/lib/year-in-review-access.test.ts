import { vi, describe, it, expect, beforeEach } from "vitest";
import { NextResponse } from "next/server";

// Hoisted with the vi.mock calls below, which run before the imports.
const { getServerSession, getMobileUser, getYearInReviewSettings } = vi.hoisted(
  () => ({
    getServerSession: vi.fn(),
    getMobileUser: vi.fn(),
    getYearInReviewSettings: vi.fn(),
  }),
);

vi.mock("next-auth", () => ({ getServerSession }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));
vi.mock("@/lib/mobile-auth", () => ({ getMobileUser }));
vi.mock("@/lib/year-in-review-settings", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/year-in-review-settings")
  >("@/lib/year-in-review-settings");
  return { ...actual, getYearInReviewSettings };
});

import { resolveVideoRequest } from "./year-in-review-access.server";
import { selectableYears } from "./year-in-review-settings";

const year = selectableYears()[0];

const request = (query = "") =>
  new Request(`https://example.test/api/year-in-review/video${query}`);

const signedInAs = (role: "ADMIN" | "VOLUNTEER") => {
  getServerSession.mockResolvedValue({
    user: { id: `${role}-1`, role, email: `${role}@example.test` },
  });
};

/**
 * `isManager` is what lets an admin re-render someone's video ("Make it
 * again", `?force=1`) and ask for anyone's. A volunteer must never get it,
 * whatever they put in the query string.
 */
describe("resolveVideoRequest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMobileUser.mockResolvedValue(null);
    getYearInReviewSettings.mockResolvedValue({ enabled: true, year });
  });

  it("marks an admin as a manager, so they may force a re-render", async () => {
    signedInAs("ADMIN");
    const target = await resolveVideoRequest(request());
    expect(target).toMatchObject({ isManager: true });
  });

  it("never marks a volunteer as a manager", async () => {
    signedInAs("VOLUNTEER");
    const target = await resolveVideoRequest(request());
    expect(target).toMatchObject({ userId: "VOLUNTEER-1", isManager: false });
  });

  it("keeps a volunteer off someone else's video", async () => {
    signedInAs("VOLUNTEER");
    const target = await resolveVideoRequest(request("?userId=someone-else"));
    expect(target).toBeInstanceOf(NextResponse);
    expect((target as NextResponse).status).toBe(403);
  });

  it("lets a manager ask for anyone's video, for a chosen year", async () => {
    signedInAs("ADMIN");
    const target = await resolveVideoRequest(
      request(`?userId=someone-else&year=${year}`),
    );
    expect(target).toMatchObject({
      userId: "someone-else",
      year,
      isManager: true,
    });
  });

  it("ignores a year a volunteer asks for, and keeps them to the live one", async () => {
    signedInAs("VOLUNTEER");
    getYearInReviewSettings.mockResolvedValue({ enabled: true, year });
    const target = await resolveVideoRequest(request(`?year=${year - 1}`));
    expect(target).toMatchObject({ year, isManager: false });
  });

  it("turns away a volunteer before it's switched on", async () => {
    signedInAs("VOLUNTEER");
    getYearInReviewSettings.mockResolvedValue({ enabled: false, year });
    const target = await resolveVideoRequest(request());
    expect(target).toBeInstanceOf(NextResponse);
    expect((target as NextResponse).status).toBe(403);
  });

  it("lets a manager watch theirs before it's switched on", async () => {
    signedInAs("ADMIN");
    getYearInReviewSettings.mockResolvedValue({ enabled: false, year });
    expect(await resolveVideoRequest(request())).toMatchObject({
      isManager: true,
    });
  });

  it("needs someone signed in", async () => {
    getServerSession.mockResolvedValue(null);
    const target = await resolveVideoRequest(request());
    expect(target).toBeInstanceOf(NextResponse);
    expect((target as NextResponse).status).toBe(401);
  });

  describe("tracked, for the admin page's engagement numbers", () => {
    it("counts a volunteer's own video once it's out", async () => {
      signedInAs("VOLUNTEER");
      expect(await resolveVideoRequest(request())).toMatchObject({
        tracked: true,
        platform: "WEB",
      });
    });

    it("counts the app as the app", async () => {
      getMobileUser.mockResolvedValue({
        id: "VOLUNTEER-1",
        role: "VOLUNTEER",
        email: "v@example.test",
      });
      expect(await resolveVideoRequest(request())).toMatchObject({
        userId: "VOLUNTEER-1",
        tracked: true,
        platform: "APP",
      });
    });

    it("leaves out an admin's preview before release", async () => {
      signedInAs("ADMIN");
      getYearInReviewSettings.mockResolvedValue({ enabled: false, year });
      expect(await resolveVideoRequest(request())).toMatchObject({
        tracked: false,
      });
    });

    it("leaves out an admin watching someone else's video", async () => {
      signedInAs("ADMIN");
      expect(
        await resolveVideoRequest(request("?userId=someone-else")),
      ).toMatchObject({ tracked: false });
    });

    it("leaves out an admin's own video for another year", async () => {
      signedInAs("ADMIN");
      expect(
        await resolveVideoRequest(request(`?year=${year - 1}`)),
      ).toMatchObject({ tracked: false });
    });
  });
});
