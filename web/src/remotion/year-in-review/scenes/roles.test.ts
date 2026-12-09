import { describe, expect, it, vi } from "vitest";
import { rankingLayout } from "./Roles";

// theme.ts registers the brand fonts when it loads; there are none in Node.
vi.mock("@remotion/fonts", () => ({ loadFont: () => undefined }));

describe("rankingLayout", () => {
  it("lists a few roles at full size beside the photo", () => {
    expect(rankingLayout(1)).toEqual({ columns: 1, rowScale: 1 });
    expect(rankingLayout(9)).toEqual({ columns: 1, rowScale: 1 });
  });

  it("tightens the rows before giving up the photo", () => {
    const { columns, rowScale } = rankingLayout(11);
    expect(columns).toBe(1);
    expect(rowScale).toBeGreaterThanOrEqual(0.8);
    expect(rowScale).toBeLessThan(1);
  });

  it("runs a long list down two columns at full size", () => {
    expect(rankingLayout(12)).toEqual({ columns: 2, rowScale: 1 });
    expect(rankingLayout(18)).toEqual({ columns: 2, rowScale: 1 });
  });

  it("never shrinks rows below four fifths", () => {
    expect(rankingLayout(40).rowScale).toBe(0.8);
  });
});
