import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { shift: { findUnique: vi.fn() } },
}));

import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";
import AdminShiftPage from "./page";

const mockSession = getServerSession as ReturnType<typeof vi.fn>;
const mockFindShift = prisma.shift.findUnique as ReturnType<typeof vi.fn>;

const render = (id = "shift_123") =>
  AdminShiftPage({ params: Promise.resolve({ id }) });

describe("/admin/shifts/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSession.mockResolvedValue({ user: { role: "ADMIN" } });
  });

  it("sends a signed-out visitor to login, back to this shift after", async () => {
    mockSession.mockResolvedValue(null);

    await expect(render()).rejects.toThrow(
      "REDIRECT:/login?callbackUrl=%2Fadmin%2Fshifts%2Fshift_123"
    );
    expect(mockFindShift).not.toHaveBeenCalled();
  });

  it("sends a volunteer to the dashboard without looking up the shift", async () => {
    mockSession.mockResolvedValue({ user: { role: "VOLUNTEER" } });

    await expect(render()).rejects.toThrow("REDIRECT:/dashboard");
    expect(mockFindShift).not.toHaveBeenCalled();
  });

  it("opens the roster on the shift's day and restaurant, highlighting it", async () => {
    mockFindShift.mockResolvedValue({
      id: "shift_123",
      // 10:30am on Fri 4 Dec in Auckland
      start: new Date("2026-12-03T21:30:00Z"),
      location: "Wellington",
    });

    await expect(render()).rejects.toThrow(
      "REDIRECT:/admin/shifts?date=2026-12-04&location=Wellington&shiftId=shift_123"
    );
    expect(mockFindShift).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "shift_123" } })
    );
  });

  it("explains on the roster when the shift no longer exists", async () => {
    mockFindShift.mockResolvedValue(null);

    await expect(render()).rejects.toThrow("REDIRECT:/admin/shifts?missing=1");
  });
});
