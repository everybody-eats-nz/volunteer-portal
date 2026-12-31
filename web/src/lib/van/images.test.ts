import { afterEach, describe, expect, it, vi } from "vitest";
import { canOptimiseImage } from "./images";

afterEach(() => vi.unstubAllEnvs());

describe("canOptimiseImage", () => {
  it("allows our own assets and both places uploads can live", () => {
    vi.stubEnv("NEXT_PUBLIC_STORAGE_URL", "https://files.example.org");
    expect(canOptimiseImage("/van-placeholder.svg")).toBe(true);
    expect(
      canOptimiseImage(
        "https://project.supabase.co/storage/v1/object/public/resource-hub/a.jpg"
      )
    ).toBe(true);
    expect(
      canOptimiseImage("https://files.example.org/resource-hub/van-photos/a.jpg")
    ).toBe(true);
  });

  it("refuses any host next/image isn't configured for", () => {
    vi.stubEnv("NEXT_PUBLIC_STORAGE_URL", "");
    expect(canOptimiseImage("https://files.example.org/a.jpg")).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_STORAGE_URL", "https://files.example.org");
    expect(canOptimiseImage("https://elsewhere.example/a.jpg")).toBe(false);
    expect(canOptimiseImage("not a url")).toBe(false);
  });
});
