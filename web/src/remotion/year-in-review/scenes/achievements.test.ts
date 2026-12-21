import { describe, expect, it, vi } from "vitest";
import { plateLayout } from "./Achievements";

// theme.ts registers the brand fonts when it loads; there are none in Node.
vi.mock("@remotion/fonts", () => ({ loadFont: () => undefined }));

describe("plateLayout", () => {
  it("sets a few plates down big", () => {
    expect(plateLayout(1)).toMatchObject({ columns: 1, plate: 400 });
    expect(plateLayout(2).columns).toBe(2);
    expect(plateLayout(5).columns).toBe(3);
  });

  it("avoids leaving one plate over on the last row", () => {
    // Three columns would end 3, 3, 1; four end 4, 3.
    expect(plateLayout(7).columns).toBe(4);
  });

  it("keeps a long run on the table with readable plates", () => {
    for (const count of [12, 20, 30]) {
      const { columns, plate } = plateLayout(count);
      expect(columns).toBeLessThanOrEqual(6);
      expect(plate).toBeGreaterThanOrEqual(90);
    }
  });
});
