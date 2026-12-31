import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { bucketApi, storage } = vi.hoisted(() => {
  const bucketApi = { upload: vi.fn(), download: vi.fn(), remove: vi.fn() };
  return {
    bucketApi,
    storage: { from: vi.fn(() => bucketApi), createBucket: vi.fn() },
  };
});
vi.mock("./supabase", () => ({ getSupabaseAdmin: () => ({ storage }) }));

import {
  getObjectStore,
  storageConfigured,
  storageProvider,
} from "./object-store.server";

const R2 = {
  STORAGE_PROVIDER: "r2",
  S3_ENDPOINT: "https://account.r2.cloudflarestorage.com",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
  S3_BUCKET: "portal-public",
  S3_PRIVATE_BUCKET: "portal-private",
  NEXT_PUBLIC_STORAGE_URL: "https://files.example.org",
};

function stub(env: Record<string, string>) {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

beforeEach(() => {
  vi.clearAllMocks();
  stub({
    STORAGE_PROVIDER: "",
    NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role",
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("storageProvider", () => {
  it("stays on Supabase unless told otherwise", () => {
    expect(storageProvider()).toBe("supabase");
  });

  it("refuses a value it doesn't know rather than guessing", () => {
    stub({ STORAGE_PROVIDER: "cloudflare" });
    expect(() => storageProvider()).toThrow(/STORAGE_PROVIDER/);
  });
});

describe("storageConfigured", () => {
  it("is false without Supabase settings, so local dev uses the disk", () => {
    stub({ SUPABASE_SERVICE_ROLE_KEY: "" });
    expect(storageConfigured()).toBe(false);
  });

  it("is true once R2 is chosen, even if a setting is missing", () => {
    stub({ STORAGE_PROVIDER: "r2", S3_BUCKET: "" });
    expect(storageConfigured()).toBe(true);
  });
});

describe("Supabase", () => {
  it("uploads with the type and cache time, without replacing files", async () => {
    bucketApi.upload.mockResolvedValue({ error: null });
    const body = Buffer.from("photo");
    await getObjectStore().upload("profile-photos", "uploads/a.jpg", body, {
      contentType: "image/jpeg",
      maxAge: 3600,
    });
    expect(storage.from).toHaveBeenCalledWith("profile-photos");
    expect(bucketApi.upload).toHaveBeenCalledWith("uploads/a.jpg", body, {
      contentType: "image/jpeg",
      upsert: false,
      cacheControl: "3600",
    });
  });

  it("creates the private bucket for the first private file", async () => {
    bucketApi.upload
      .mockResolvedValueOnce({ error: { message: "Bucket not found" } })
      .mockResolvedValueOnce({ error: null });
    await getObjectStore().upload("year-in-review", "u/1.mp4", Buffer.from("v"), {
      contentType: "video/mp4",
      overwrite: true,
    });
    expect(storage.createBucket).toHaveBeenCalledWith("year-in-review", {
      public: false,
    });
    expect(bucketApi.upload).toHaveBeenCalledTimes(2);
  });

  it("never creates a public bucket by accident", async () => {
    bucketApi.upload.mockResolvedValue({ error: { message: "Bucket not found" } });
    await expect(
      getObjectStore().upload("van-odometer", "odometer/a.jpg", Buffer.from("x"), {
        contentType: "image/jpeg",
      })
    ).rejects.toThrow("Bucket not found");
    expect(storage.createBucket).not.toHaveBeenCalled();
  });

  it("builds the same public URL Supabase gives", () => {
    expect(getObjectStore().publicUrl("resource-hub", "resources/a.pdf")).toBe(
      "https://project.supabase.co/storage/v1/object/public/resource-hub/resources/a.pdf"
    );
  });
});

describe("R2", () => {
  const fetchMock = vi.fn<(request: Request) => Promise<Response>>();
  const sent = () => fetchMock.mock.calls[0][0];

  beforeEach(() => {
    stub(R2);
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("puts public files in the public bucket, under the old bucket's name", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    await getObjectStore().upload(
      "profile-photos",
      "uploads/a.jpg",
      new File(["photo"], "a.jpg", { type: "image/jpeg" }),
      { contentType: "image/jpeg", maxAge: 3600 }
    );
    expect(sent().method).toBe("PUT");
    expect(sent().url).toBe(
      "https://account.r2.cloudflarestorage.com/portal-public/profile-photos/uploads/a.jpg"
    );
    expect(sent().headers.get("content-type")).toBe("image/jpeg");
    expect(sent().headers.get("cache-control")).toBe("public, max-age=3600");
    expect(sent().headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(await sent().text()).toBe("photo");
  });

  it("puts videos in the private bucket and gives them no public URL", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    const store = getObjectStore();
    await store.upload("year-in-review", "u/1.mp4", Buffer.from("v"), {
      contentType: "video/mp4",
      maxAge: 60,
      overwrite: true,
    });
    expect(sent().headers.get("cache-control")).toBe("private, max-age=60");
    expect(sent().url).toBe(
      "https://account.r2.cloudflarestorage.com/portal-private/year-in-review/u/1.mp4"
    );
    expect(() => store.publicUrl("year-in-review", "u/1.mp4")).toThrow(/private/);
  });

  it("returns null for a file that isn't there", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 404 }));
    expect(await getObjectStore().download("year-in-review", "u/1.mp4")).toBeNull();
  });

  it("treats deleting a missing file as done", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 404 }));
    await expect(
      getObjectStore().remove("profile-photos", "uploads/a.jpg")
    ).resolves.toBeUndefined();
  });

  it("fails an upload when the bucket doesn't exist", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 404 }));
    await expect(
      getObjectStore().upload("profile-photos", "uploads/a.jpg", Buffer.from("x"), {
        contentType: "image/jpeg",
      })
    ).rejects.toThrow(/bucket not found/);
  });

  it("reports R2's own error code", async () => {
    fetchMock.mockResolvedValue(
      new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 })
    );
    await expect(
      getObjectStore().download("year-in-review", "u/1.mp4")
    ).rejects.toThrow("R2 GET failed with 403 AccessDenied");
  });

  it("builds public URLs on the custom domain", () => {
    stub({ NEXT_PUBLIC_STORAGE_URL: "https://files.example.org/" });
    expect(getObjectStore().publicUrl("van-odometer", "odometer/a b.jpg")).toBe(
      "https://files.example.org/van-odometer/odometer/a%20b.jpg"
    );
  });

  it("names every missing setting", () => {
    stub({ S3_BUCKET: "", NEXT_PUBLIC_STORAGE_URL: "" });
    expect(() => getObjectStore().publicUrl("resource-hub", "a.pdf")).toThrow(
      /S3_BUCKET, NEXT_PUBLIC_STORAGE_URL/
    );
  });

  it("refuses one bucket for public and private files", () => {
    stub({ S3_PRIVATE_BUCKET: R2.S3_BUCKET });
    expect(() => getObjectStore().publicUrl("resource-hub", "a.pdf")).toThrow(
      /different buckets/
    );
  });
});
