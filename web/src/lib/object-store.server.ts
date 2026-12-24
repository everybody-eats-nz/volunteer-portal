import { AwsClient } from "aws4fetch";

/**
 * Where uploaded files physically live. `STORAGE_PROVIDER` picks one:
 *
 * - `supabase` (default): Supabase Storage, one Supabase bucket per bucket
 *   name below.
 * - `r2`: Cloudflare R2, or anything else that speaks S3. Bucket names become
 *   the first folder inside two real buckets, one public (`S3_BUCKET`) and one
 *   private (`S3_PRIVATE_BUCKET`), so object keys are the same on both sides
 *   and files can be copied across, and back, without renaming anything.
 *
 * It's a runtime setting so the live portal can be switched, and switched
 * back, by restarting it rather than by shipping code. The runbook is
 * docs/move-off-supabase.md.
 */
export type StorageProvider = "supabase" | "r2";

export type UploadOptions = {
  contentType: string;
  /** Seconds browsers and the CDN may keep the file. */
  maxAge?: number;
  /** Replace a file already at this key. Supabase refuses to otherwise. */
  overwrite?: boolean;
};

type ObjectStore = {
  upload(
    bucket: string,
    key: string,
    body: Blob | Buffer,
    options: UploadOptions
  ): Promise<void>;
  /** The file, or null when there isn't one. */
  download(bucket: string, key: string): Promise<Buffer | null>;
  /** Succeeds when the file is already gone. */
  remove(bucket: string, key: string): Promise<void>;
  publicUrl(bucket: string, key: string): string;
};

/** Buckets that must never have a public address. */
const PRIVATE_BUCKETS = new Set(["year-in-review"]);

export function storageProvider(): StorageProvider {
  const provider = process.env.STORAGE_PROVIDER || "supabase";
  if (provider === "supabase" || provider === "r2") return provider;
  throw new Error(
    `STORAGE_PROVIDER must be "supabase" or "r2", not "${provider}"`
  );
}

/**
 * Whether there is real file storage to use at all: local dev and CI often
 * have none. Choosing R2 counts as configured even when a setting is missing,
 * so a mistake there is reported instead of quietly falling back to disk.
 */
export function storageConfigured(): boolean {
  return (
    storageProvider() === "r2" ||
    Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
        process.env.SUPABASE_SERVICE_ROLE_KEY
    )
  );
}

export function getObjectStore(): ObjectStore {
  return storageProvider() === "r2" ? r2Store : supabaseStore;
}

function assertPublic(bucket: string) {
  if (PRIVATE_BUCKETS.has(bucket)) {
    throw new Error(`Files in ${bucket} are private and have no public URL`);
  }
}

// ---------------------------------------------------------------------------
// Supabase Storage
// ---------------------------------------------------------------------------

// Imported lazily: lib/supabase throws at import time when it isn't
// configured, which is the normal state once the portal is on R2.
const supabase = () => import("./supabase");

const supabaseStore: ObjectStore = {
  async upload(bucket, key, body, { contentType, maxAge, overwrite = false }) {
    const storage = (await supabase()).getSupabaseAdmin().storage;
    const upload = () =>
      storage.from(bucket).upload(key, body, {
        contentType,
        upsert: overwrite,
        ...(maxAge === undefined ? {} : { cacheControl: String(maxAge) }),
      });

    let { error } = await upload();
    // The first private file ever: create its bucket, then try again.
    if (error && PRIVATE_BUCKETS.has(bucket) && /not found/i.test(error.message)) {
      await storage.createBucket(bucket, { public: false });
      ({ error } = await upload());
    }
    if (error) throw new Error(error.message);
  },

  async download(bucket, key) {
    const storage = (await supabase()).getSupabaseAdmin().storage;
    const { data, error } = await storage.from(bucket).download(key);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  },

  async remove(bucket, key) {
    const storage = (await supabase()).getSupabaseAdmin().storage;
    const { error } = await storage.from(bucket).remove([key]);
    if (error) throw new Error(error.message);
  },

  publicUrl(bucket, key) {
    assertPublic(bucket);
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!base) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL");
    return `${trimSlashes(base)}/storage/v1/object/public/${bucket}/${encodeKey(key)}`;
  },
};

// ---------------------------------------------------------------------------
// Cloudflare R2 (S3 API)
// ---------------------------------------------------------------------------

const REQUIRED_R2_SETTINGS = [
  "S3_ENDPOINT",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "S3_BUCKET",
  "S3_PRIVATE_BUCKET",
] as const;

function r2Settings() {
  const missing: string[] = REQUIRED_R2_SETTINGS.filter(
    (name) => !process.env[name]
  );
  // Inlined at build time, so it can't be read through a computed name.
  const publicUrl = process.env.NEXT_PUBLIC_STORAGE_URL;
  if (!publicUrl) missing.push("NEXT_PUBLIC_STORAGE_URL (set at build time)");
  if (missing.length > 0) {
    throw new Error(`Missing R2 storage settings: ${missing.join(", ")}`);
  }
  // One bucket for both would put private files behind the public address.
  if (process.env.S3_BUCKET === process.env.S3_PRIVATE_BUCKET) {
    throw new Error("S3_BUCKET and S3_PRIVATE_BUCKET must be different buckets");
  }
  return {
    endpoint: trimSlashes(process.env.S3_ENDPOINT!),
    publicUrl: trimSlashes(publicUrl!),
    client: new AwsClient({
      accessKeyId: process.env.S3_ACCESS_KEY_ID!,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
      service: "s3",
      region: process.env.S3_REGION || "auto",
      retries: 3,
    }),
  };
}

async function r2Request(
  method: "PUT" | "GET" | "DELETE",
  bucket: string,
  key: string,
  init: { body?: Blob | Buffer; headers?: Record<string, string> } = {}
): Promise<Response> {
  const { client, endpoint } = r2Settings();
  const realBucket = PRIVATE_BUCKETS.has(bucket)
    ? process.env.S3_PRIVATE_BUCKET
    : process.env.S3_BUCKET;
  // Read up front, so a retry sends the same bytes again.
  const body =
    init.body instanceof Blob
      ? await init.body.arrayBuffer()
      : init.body && new Uint8Array(init.body);

  const response = await client.fetch(
    `${endpoint}/${realBucket}/${bucket}/${encodeKey(key)}`,
    { method, headers: init.headers, body }
  );
  if (!response.ok && response.status !== 404) {
    // S3 errors are XML; the code ("AccessDenied") is the useful part.
    const code = /<Code>([^<]+)<\/Code>/.exec(await response.text())?.[1];
    throw new Error(
      `R2 ${method} failed with ${response.status}${code ? ` ${code}` : ""}`
    );
  }
  return response;
}

const r2Store: ObjectStore = {
  // `overwrite` isn't needed: S3 always replaces, and every key that must not
  // be replaced has a timestamp and random part in it.
  async upload(bucket, key, body, { contentType, maxAge }) {
    const response = await r2Request("PUT", bucket, key, {
      body,
      headers: {
        "Content-Type": contentType,
        ...(maxAge === undefined
          ? {}
          : {
              "Cache-Control": `${PRIVATE_BUCKETS.has(bucket) ? "private" : "public"}, max-age=${maxAge}`,
            }),
      },
    });
    // 404 on a write means the bucket itself doesn't exist.
    if (!response.ok) throw new Error("R2 PUT failed: bucket not found");
  },

  async download(bucket, key) {
    const response = await r2Request("GET", bucket, key);
    if (!response.ok) return null;
    return Buffer.from(await response.arrayBuffer());
  },

  async remove(bucket, key) {
    await r2Request("DELETE", bucket, key);
  },

  publicUrl(bucket, key) {
    assertPublic(bucket);
    return `${r2Settings().publicUrl}/${bucket}/${encodeKey(key)}`;
  },
};

function trimSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

function encodeKey(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}
