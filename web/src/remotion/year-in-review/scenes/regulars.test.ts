import { describe, expect, it, vi } from "vitest";
import { sharedLine } from "./Regulars";

// theme.ts registers the brand fonts when it loads; there are none in Node.
vi.mock("@remotion/fonts", () => ({ loadFont: () => undefined }));

const regular = {
  name: "Mere",
  photoUrl: null,
  nights: 9,
  months: [0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  weekday: 4,
  role: "Kitchen Prep" as string | null,
};

describe("sharedLine", () => {
  it("says the usual night and the shift they shared", () => {
    expect(sharedLine(regular)).toBe("Mostly Thursdays on Kitchen Prep");
  });

  it("leaves the shift out when they never worked the same one", () => {
    expect(sharedLine({ ...regular, role: null })).toBe("Mostly Thursdays");
  });

  it("names the one night they shared", () => {
    expect(
      sharedLine({
        ...regular,
        nights: 1,
        months: [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      }),
    ).toBe("A Thursday in March on Kitchen Prep");
  });
});
