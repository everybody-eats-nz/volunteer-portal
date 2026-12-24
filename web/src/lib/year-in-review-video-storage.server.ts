import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getObjectStore, storageConfigured } from "@/lib/object-store.server";

/**
 * Where finished Everybody Eats, Served MP4s live.
 *
 * A private bucket when file storage is configured (production): the videos
 * carry names and friends' photos, so they are never public and are only
 * served through the auth-checked /api/year-in-review/video/file route.
 * Without storage (local dev, CI) they go to a local directory, which is fine
 * for a cache: a missing file just means rendering again.
 */

const BUCKET = "year-in-review";

const localDir = () =>
  process.env.YEAR_IN_REVIEW_VIDEO_DIR ??
  path.join(os.tmpdir(), "year-in-review-videos");

export async function saveVideo(storagePath: string, data: Buffer) {
  if (!storageConfigured()) {
    const file = path.join(localDir(), storagePath);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
    return;
  }

  try {
    await getObjectStore().upload(BUCKET, storagePath, data, {
      contentType: "video/mp4",
      overwrite: true,
    });
  } catch (error) {
    throw new Error(
      `Video upload failed: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

export async function readVideo(storagePath: string): Promise<Buffer | null> {
  if (!storageConfigured()) {
    return readFile(path.join(localDir(), storagePath)).catch(() => null);
  }
  try {
    return await getObjectStore().download(BUCKET, storagePath);
  } catch (error) {
    console.error("Couldn't read a video from storage:", error);
    return null;
  }
}

export async function deleteVideo(storagePath: string) {
  if (!storageConfigured()) {
    await rm(path.join(localDir(), storagePath), { force: true });
    return;
  }
  await getObjectStore().remove(BUCKET, storagePath);
}
