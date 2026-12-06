import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: vi.fn() } },
}));

import { NextRequest } from "next/server";
import { GET } from "./route";
import { prisma } from "@/lib/prisma";
import { inlinePhotoHash } from "@/lib/profile-photo-urls";

const findUnique = prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>;

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PHOTO = `data:image/png;base64,${PNG_BYTES.toString("base64")}`;

const get = (userId: string, hash: string, ip = "203.0.113.1") =>
  GET(
    new NextRequest(`http://localhost/api/photos/${userId}/${hash}`, {
      headers: { "x-forwarded-for": ip },
    }),
    { params: Promise.resolve({ userId, hash }) }
  );

describe("GET /api/photos/[userId]/[hash]", () => {
  beforeEach(() => findUnique.mockReset());

  it("serves the stored photo as a long-lived image", async () => {
    findUnique.mockResolvedValue({ profilePhotoUrl: PHOTO });

    const res = await get("user-1", inlinePhotoHash(PHOTO));

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toBe(
      "private, max-age=31536000, immutable"
    );
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG_BYTES)).toBe(true);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: "user-1" },
      select: { profilePhotoUrl: true },
    });
  });

  it("404s a hash minted for an earlier photo", async () => {
    findUnique.mockResolvedValue({ profilePhotoUrl: PHOTO });

    const res = await get("user-1", inlinePhotoHash("data:image/png;base64,AAAA"));

    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("404s a user whose photo is now hosted elsewhere", async () => {
    findUnique.mockResolvedValue({
      profilePhotoUrl: "https://project.supabase.co/a.jpg",
    });
    expect((await get("user-1", "anything")).status).toBe(404);
  });

  it("404s an unknown user or one without a photo", async () => {
    findUnique.mockResolvedValue(null);
    expect((await get("nobody", inlinePhotoHash(PHOTO))).status).toBe(404);

    findUnique.mockResolvedValue({ profilePhotoUrl: null });
    expect((await get("user-1", inlinePhotoHash(PHOTO))).status).toBe(404);
  });

  it("refuses to serve an inline SVG even with a matching hash", async () => {
    const svg = `data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`;
    findUnique.mockResolvedValue({ profilePhotoUrl: svg });
    expect((await get("user-1", inlinePhotoHash(svg))).status).toBe(404);
  });

  it("rate-limits one client without blocking others", async () => {
    findUnique.mockResolvedValue({ profilePhotoUrl: PHOTO });
    const hash = inlinePhotoHash(PHOTO);

    let last: Response | undefined;
    for (let i = 0; i < 601; i++) last = await get("user-1", hash, "198.51.100.7");

    expect(last?.status).toBe(429);
    expect(last?.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect((await get("user-1", hash, "198.51.100.8")).status).toBe(200);
  });
});
