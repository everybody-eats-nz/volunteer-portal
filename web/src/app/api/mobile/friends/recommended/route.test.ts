import { describe, it, expect, vi, beforeEach } from "vitest";

vi.stubEnv("NEXTAUTH_URL", "https://volunteers.example.org");

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: vi.fn() } },
}));
vi.mock("@/lib/mobile-auth", () => ({ requireMobileUser: vi.fn() }));
vi.mock("@/lib/friends-data", () => ({
  getRecommendedFriendsForUser: vi.fn(),
}));

import { GET } from "./route";
import { prisma } from "@/lib/prisma";
import { requireMobileUser } from "@/lib/mobile-auth";
import { getRecommendedFriendsForUser } from "@/lib/friends-data";

const mockAuth = requireMobileUser as unknown as ReturnType<typeof vi.fn>;
const mockFindUser = prisma.user.findUnique as unknown as ReturnType<
  typeof vi.fn
>;
const mockRecommended = getRecommendedFriendsForUser as unknown as ReturnType<
  typeof vi.fn
>;

const request = () => new Request("http://localhost/api/mobile/friends/recommended");

describe("GET /api/mobile/friends/recommended", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ userId: "me" });
    mockFindUser.mockResolvedValue({ id: "me", email: "me@example.org" });
  });

  it("links to inline photos instead of inlining them", async () => {
    const hosted = "https://project.supabase.co/storage/v1/object/public/a.jpg";
    mockRecommended.mockResolvedValue([
      {
        id: "inline-user",
        profilePhotoUrl: `data:image/jpeg;base64,${"A".repeat(8_000)}`,
        sharedShiftsCount: 3,
      },
      { id: "hosted-user", profilePhotoUrl: hosted, sharedShiftsCount: 2 },
      { id: "no-photo", profilePhotoUrl: null, sharedShiftsCount: 2 },
    ]);

    const res = await GET(request());
    const body = await res.text();
    const { recommendedFriends } = JSON.parse(body);

    expect(body).not.toContain("data:image");
    expect(recommendedFriends[0].profilePhotoUrl).toMatch(
      /^https:\/\/volunteers\.example\.org\/api\/photos\/inline-user\/[\w-]{22}$/
    );
    expect(recommendedFriends[0].sharedShiftsCount).toBe(3);
    expect(recommendedFriends[1].profilePhotoUrl).toBe(hosted);
    expect(recommendedFriends[2].profilePhotoUrl).toBeNull();
  });

  it("returns 401 without a session", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await GET(request())).status).toBe(401);
  });
});
