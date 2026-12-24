import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: { shift: { findMany: vi.fn() } },
}));
vi.mock("@/lib/mobile-auth", () => ({
  requireMobileAdmin: vi.fn().mockResolvedValue({ userId: "admin-1" }),
}));

import { GET } from "./route";
import { prisma } from "@/lib/prisma";

const findMany = vi.mocked(prisma.shift.findMany);

function get(query: string) {
  return GET(
    new Request(`http://localhost/api/mobile/admin/shifts/today${query}`)
  );
}

describe("GET /api/mobile/admin/shifts/today", () => {
  beforeEach(() => {
    findMany.mockReset();
    findMany.mockResolvedValue([]);
  });

  it.each(["413289646", "2026-02-30", "2026-12-16T00:00:00Z", ""])(
    "rejects date=%j without querying",
    async (date) => {
      const res = await get(`?date=${date}`);

      expect(res.status).toBe(400);
      expect(findMany).not.toHaveBeenCalled();
    }
  );

  it("queries the NZ day for a valid date", async () => {
    const res = await get("?date=2026-12-16");

    expect(res.status).toBe(200);
    expect(findMany.mock.calls[0][0]?.where?.start).toEqual({
      gte: new Date("2026-12-15T11:00:00.000Z"),
      lte: new Date("2026-12-16T10:59:59.999Z"),
    });
  });

  it("defaults to today", async () => {
    expect((await get("")).status).toBe(200);
    expect(findMany).toHaveBeenCalledOnce();
  });
});
