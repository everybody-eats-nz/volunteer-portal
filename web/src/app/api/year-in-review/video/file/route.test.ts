import { vi, describe, it, expect, beforeEach } from "vitest";

const { resolveVideoRequest, getReadyVideoPath, readVideo, recordServedEvent } =
  vi.hoisted(() => ({
    resolveVideoRequest: vi.fn(),
    getReadyVideoPath: vi.fn(),
    readVideo: vi.fn(),
    recordServedEvent: vi.fn(),
  }));

vi.mock("next/server", async () => {
  const actual =
    await vi.importActual<typeof import("next/server")>("next/server");
  // Runs the work straight away, so the test can see what was recorded.
  return { ...actual, after: (work: () => unknown) => work() };
});
vi.mock("@/lib/year-in-review-access.server", () => ({ resolveVideoRequest }));
vi.mock("@/lib/year-in-review-render.server", () => ({ getReadyVideoPath }));
vi.mock("@/lib/year-in-review-video-storage.server", () => ({ readVideo }));
vi.mock("@/lib/year-in-review-engagement.server", () => ({
  recordServedEvent,
}));

import { GET } from "./route";

const target = (overrides: Record<string, unknown> = {}) => ({
  userId: "user-1",
  year: 2026,
  isManager: false,
  tracked: true,
  platform: "APP",
  ...overrides,
});

const get = () =>
  GET(new Request("http://localhost/api/year-in-review/video/file"));

describe("GET /api/year-in-review/video/file", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getReadyVideoPath.mockResolvedValue("videos/user-1-2026.mp4");
    readVideo.mockResolvedValue(Buffer.from("mp4"));
  });

  it("counts the app's download as a share", async () => {
    resolveVideoRequest.mockResolvedValue(target());
    const res = await get();
    expect(res.status).toBe(200);
    expect(recordServedEvent).toHaveBeenCalledWith({
      userId: "user-1",
      year: 2026,
      platform: "APP",
      kind: "SHARED",
    });
  });

  it("leaves the web page's fetch to the page, which reports its own taps", async () => {
    resolveVideoRequest.mockResolvedValue(target({ platform: "WEB" }));
    await get();
    expect(recordServedEvent).not.toHaveBeenCalled();
  });

  it("leaves out downloads that don't count, such as an admin's", async () => {
    resolveVideoRequest.mockResolvedValue(target({ tracked: false }));
    await get();
    expect(recordServedEvent).not.toHaveBeenCalled();
  });

  it("records nothing when there's no video to send", async () => {
    resolveVideoRequest.mockResolvedValue(target());
    getReadyVideoPath.mockResolvedValue(null);
    const res = await get();
    expect(res.status).toBe(404);
    expect(recordServedEvent).not.toHaveBeenCalled();
  });
});
