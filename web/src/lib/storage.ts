import { getObjectStore } from "./object-store.server";
import {
  ALLOWED_FILE_TYPES,
  MAX_FILE_SIZE,
  getFileExtension,
} from "./storage-utils";

export {
  ALLOWED_FILE_TYPES,
  MAX_FILE_SIZE,
  getFileExtension,
  formatFileSize,
} from "./storage-utils";

export const STORAGE_BUCKET = "resource-hub";
export const PROFILE_PHOTOS_BUCKET = "profile-photos";
/**
 * Odometer photos from the van mileage log. Its own bucket rather than sharing
 * one: these are evidence behind a funding report with a retention life of its
 * own, and they must never sit alongside the licence images that land later
 * (those go somewhere private and admin-only). See docs/van-mileage-log.md.
 */
export const VAN_ODOMETER_BUCKET = "van-odometer";
/** Phones produce large JPEGs and the dial is all that matters. */
export const MAX_ODOMETER_PHOTO_SIZE = 4 * 1024 * 1024;
export const MAX_PROFILE_PHOTO_SIZE = 1 * 1024 * 1024; // 1MB
/**
 * Folder inside the shared public bucket for the fleet's van photos. Unlike
 * odometer photos these are reference images shown in the admin fleet list and
 * on the driver's status screen, so they live with the other public admin
 * uploads rather than in the evidence bucket.
 */
export const VAN_PHOTO_FOLDER = "van-photos";
/** The browser crops and re-encodes before upload, so anything larger is a bug. */
export const MAX_VEHICLE_PHOTO_SIZE = 4 * 1024 * 1024;

/**
 * Upload a file to whichever storage the portal is using, and get its public URL
 */
export async function uploadFile(
  file: File,
  folder: string = "uploads",
  bucket: string = STORAGE_BUCKET
): Promise<{ url: string; path: string }> {
  // Validate file size
  if (file.size > MAX_FILE_SIZE) {
    throw new Error(`File size exceeds ${MAX_FILE_SIZE / 1024 / 1024}MB limit`);
  }

  // Generate unique file path
  const timestamp = Date.now();
  const randomString = Math.random().toString(36).substring(2, 8);

  // Extract file extension and base name
  const fileExtension = getFileExtension(file.name);
  const baseName = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;

  // Sanitize base name strictly: these names end up in URLs and storage keys
  // - Replace all non-alphanumeric characters (except hyphens/underscores) with underscores
  // - Remove multiple consecutive underscores/hyphens
  // - Remove leading/trailing underscores/hyphens
  const sanitizedBaseName = baseName
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/[_-]+/g, "_")
    .replace(/^[_-]+|[_-]+$/g, "")
    .toLowerCase();

  // Build filename with sanitized name and original extension
  const sanitizedFileName = fileExtension
    ? `${sanitizedBaseName}.${fileExtension}`
    : sanitizedBaseName;

  // Ensure we have a valid filename after sanitization
  if (!sanitizedBaseName) {
    throw new Error(
      "Invalid filename: could not generate a valid name from the file. Please rename your file with alphanumeric characters."
    );
  }

  const filePath = `${folder}/${timestamp}-${randomString}-${sanitizedFileName}`;

  const store = getObjectStore();

  try {
    await store.upload(bucket, filePath, file, {
      contentType: file.type,
      maxAge: 3600,
    });
  } catch (error) {
    console.error("File upload error:", error);
    throw new Error(
      `Failed to upload file: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  return { url: store.publicUrl(bucket, filePath), path: filePath };
}

/**
 * Delete a file from storage (admin only). Fine if it's already gone.
 */
export async function deleteFile(filePath: string, bucket: string = STORAGE_BUCKET): Promise<void> {
  try {
    await getObjectStore().remove(bucket, filePath);
  } catch (error) {
    console.error("File delete error:", error);
    throw new Error(
      `Failed to delete file: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Validate file type based on resource type
 */
export function validateFileType(
  file: File,
  resourceType: "PDF" | "IMAGE" | "DOCUMENT"
): boolean {
  const allowedTypes = ALLOWED_FILE_TYPES[resourceType];
  return allowedTypes.includes(file.type);
}
