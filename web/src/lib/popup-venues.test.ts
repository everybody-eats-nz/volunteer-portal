import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    location: { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  },
}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));

import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/client";
import { addPopupVenue } from "./popup-venues";
import { addPopupVenueAction } from "./actions/popup-venue";

type MockFn = ReturnType<typeof vi.fn>;
const findFirst = prisma.location.findFirst as unknown as MockFn;
const create = prisma.location.create as unknown as MockFn;
const updateMany = prisma.location.updateMany as unknown as MockFn;

const hall = {
  id: "loc-hall",
  name: "St Peter's Hall",
  address: "12 Kent Terrace, Mount Victoria, Wellington",
  isActive: true,
  isPopup: true,
};

describe("addPopupVenue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findFirst.mockResolvedValue(null);
    create.mockImplementation(async ({ data }) => ({
      name: data.name,
      address: data.address,
      isPopup: data.isPopup,
    }));
  });

  it("creates an active pop-up venue with a normalised name and address", async () => {
    const result = await addPopupVenue({
      name: "  St Peter's   Hall ",
      address: " 12 Kent Terrace,\n Mount Victoria ",
    });

    expect(create).toHaveBeenCalledWith({
      data: {
        name: "St Peter's Hall",
        address: "12 Kent Terrace, Mount Victoria",
        isActive: true,
        isPopup: true,
      },
      select: { name: true, address: true, isPopup: true },
    });
    expect(result).toEqual({
      status: "created",
      venue: {
        name: "St Peter's Hall",
        address: "12 Kent Terrace, Mount Victoria",
        isPopup: true,
      },
    });
  });

  it("looks for an existing venue case-insensitively", async () => {
    await addPopupVenue({ name: "st peter's hall", address: hall.address });

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { name: { equals: "st peter's hall", mode: "insensitive" } },
      })
    );
  });

  it.each([
    [{ name: "   ", address: "1 Road" }, "name"],
    [{ name: "x".repeat(101), address: "1 Road" }, "name"],
    [{ name: "Hall", address: " \n " }, "address"],
    [{ name: "Hall", address: "x".repeat(301) }, "address"],
  ])("rejects %o without touching the database", async (input, field) => {
    const result = await addPopupVenue(input);

    expect(result).toMatchObject({ status: "invalid", field });
    expect(findFirst).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("reuses a venue with the same name and address, keeping its stored details", async () => {
    findFirst.mockResolvedValue(hall);

    const result = await addPopupVenue({
      name: "ST PETER'S HALL",
      address: "12 kent terrace mount victoria  wellington",
    });

    expect(result).toEqual({
      status: "existing",
      venue: { name: hall.name, address: hall.address, isPopup: true },
      reenabled: false,
    });
    expect(updateMany).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("re-enables a disabled pop-up at the same address", async () => {
    findFirst.mockResolvedValue({ ...hall, isActive: false });
    updateMany.mockResolvedValue({ count: 1 });

    const result = await addPopupVenue({
      name: hall.name,
      address: hall.address,
    });

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: hall.id, isActive: false },
      data: { isActive: true },
    });
    expect(result).toMatchObject({ status: "existing", reenabled: true });
  });

  it("doesn't claim the re-enable when another admin got there first", async () => {
    findFirst.mockResolvedValue({ ...hall, isActive: false });
    updateMany.mockResolvedValue({ count: 0 });

    const result = await addPopupVenue({
      name: hall.name,
      address: hall.address,
    });

    expect(result).toMatchObject({ status: "existing", reenabled: false });
  });

  it("leaves a disabled restaurant disabled", async () => {
    findFirst.mockResolvedValue({
      ...hall,
      name: "Glen Innes",
      isActive: false,
      isPopup: false,
    });

    const result = await addPopupVenue({
      name: "glen innes",
      address: hall.address,
    });

    expect(result).toEqual({
      status: "restaurant_disabled",
      name: "Glen Innes",
    });
    expect(updateMany).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("selects an active restaurant at the same address", async () => {
    const restaurant = { ...hall, name: "Onehunga", isPopup: false };
    findFirst.mockResolvedValue(restaurant);

    const result = await addPopupVenue({
      name: "Onehunga",
      address: hall.address,
    });

    expect(result).toEqual({
      status: "existing",
      venue: { name: "Onehunga", address: hall.address, isPopup: false },
      reenabled: false,
    });
  });

  it("never changes the address of an existing venue: a different address is a name clash", async () => {
    findFirst.mockResolvedValue({ ...hall, isActive: false });

    const result = await addPopupVenue({
      name: hall.name,
      address: "7 Beauchamp Street, Karori",
    });

    expect(result).toEqual({
      status: "name_taken",
      existingAddress: hall.address,
    });
    expect(updateMany).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("answers from the winning row when another admin adds the same name first", async () => {
    findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(hall);
    create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "test",
      })
    );

    const result = await addPopupVenue({
      name: hall.name,
      address: hall.address,
    });

    expect(findFirst).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ status: "existing", reenabled: false });
  });

  it("rethrows other database errors", async () => {
    create.mockRejectedValueOnce(new Error("connection lost"));

    await expect(
      addPopupVenue({ name: hall.name, address: hall.address })
    ).rejects.toThrow("connection lost");
  });
});

describe("addPopupVenueAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findFirst.mockResolvedValue(null);
    create.mockImplementation(async ({ data }) => ({
      name: data.name,
      address: data.address,
      isPopup: data.isPopup,
    }));
  });

  it.each([null, { user: { id: "v-1", role: "VOLUNTEER" } }])(
    "refuses non-admins (%o)",
    async (session) => {
      (getServerSession as unknown as MockFn).mockResolvedValue(session);

      const result = await addPopupVenueAction({
        name: hall.name,
        address: hall.address,
      });

      expect(result).toEqual({ status: "unauthorized" });
      expect(create).not.toHaveBeenCalled();
    }
  );

  it("adds the venue for an admin", async () => {
    (getServerSession as unknown as MockFn).mockResolvedValue({
      user: { id: "a-1", role: "ADMIN" },
    });

    const result = await addPopupVenueAction({
      name: hall.name,
      address: hall.address,
    });

    expect(result).toMatchObject({ status: "created" });
  });

  it("reports a failure instead of throwing", async () => {
    (getServerSession as unknown as MockFn).mockResolvedValue({
      user: { id: "a-1", role: "ADMIN" },
    });
    create.mockRejectedValueOnce(new Error("connection lost"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await addPopupVenueAction({
      name: hall.name,
      address: hall.address,
    });

    expect(result).toEqual({ status: "error" });
  });
});
