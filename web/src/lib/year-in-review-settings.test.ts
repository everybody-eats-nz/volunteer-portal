import { describe, expect, it } from "vitest";
import { DEFAULT_TWIN_WEIGHTING } from "@/lib/year-in-review";
import { readTwinWeighting } from "@/lib/year-in-review-settings";

describe("readTwinWeighting", () => {
  const tuned = {
    weights: { roles: 0.2, weekdays: 0.2, months: 0.1, volume: 0.5 },
    floor: 0.45,
  };

  it("reads back what an admin saved", () => {
    expect(readTwinWeighting(JSON.stringify(tuned))).toEqual(tuned);
  });

  it("falls back to the video's own weighting when there's nothing saved", () => {
    expect(readTwinWeighting(undefined)).toEqual(DEFAULT_TWIN_WEIGHTING);
    expect(readTwinWeighting("not json")).toEqual(DEFAULT_TWIN_WEIGHTING);
  });

  it("won't take a weighting that can't score anyone", () => {
    const none = {
      ...tuned,
      weights: { roles: 0, weekdays: 0, months: 0, volume: 0 },
    };
    expect(readTwinWeighting(JSON.stringify(none))).toEqual(
      DEFAULT_TWIN_WEIGHTING,
    );
  });

  it("won't take a part that's missing or out of range", () => {
    for (const bad of [
      { ...tuned, weights: { ...tuned.weights, volume: 4 } },
      { ...tuned, weights: { roles: 1 } },
      { ...tuned, floor: -0.1 },
      { weights: tuned.weights },
    ]) {
      expect(readTwinWeighting(JSON.stringify(bad))).toEqual(
        DEFAULT_TWIN_WEIGHTING,
      );
    }
  });
});
