import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { buildShiftEventSchema } from "./seo";

const shift = {
  id: "shift-123",
  name: "Kitchen Prep",
  description: null,
  startDate: new Date("2027-01-17T22:00:00.000Z"),
  endDate: new Date("2027-01-18T02:00:00.000Z"),
  location: "Glen Innes",
  locationAddress: "133 Line Road, Glen Innes, Auckland",
  capacity: 4,
  spotsAvailable: 2,
};

describe("buildShiftEventSchema", () => {
  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_URL", "https://volunteers.everybodyeats.nz/");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses the shift's own share card as an absolute image URL", () => {
    expect(buildShiftEventSchema(shift).image).toBe(
      "https://volunteers.everybodyeats.nz/shifts/shift-123/opengraph-image"
    );
  });

  it("points at a share card route that exists", () => {
    // The URL is built by hand, so catch the route being moved or removed.
    expect(
      existsSync(
        path.join(process.cwd(), "src/app/shifts/[id]/opengraph-image.tsx")
      )
    ).toBe(true);
  });

  it("doesn't claim a performer for a volunteer shift", () => {
    expect(buildShiftEventSchema(shift)).not.toHaveProperty("performer");
  });
});
