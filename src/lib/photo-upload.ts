import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { sha256 } from "@noble/hashes/sha2.js";
import { apiFetch, ApiError } from "./api";

export type PhotoType = "front" | "left" | "right" | "rear";

export interface PickedPhoto {
  uri: string;
  base64: string;
  mimeType: string;
  byteSize: number;
  fileName: string;
  /** When the shutter was pressed, ISO 8601. Sent as-is, never replaced by upload time. */
  capturedAt: string;
}

/** Longest side after resizing. Enough to see a scratch, small enough for a depot's mobile signal. */
export const MAX_PHOTO_EDGE = 1600;
const JPEG_QUALITY = 0.7;

/**
 * Evidence photos come from the camera, at the moment they are taken
 * (issue fleetly#11). The app used the photo library before, so a
 * driver could hand in a photo from yesterday as the condition of the
 * van today, and `capturedAt` was stamped at upload time.
 *
 * The photo is resized and re-encoded on the device before upload
 * (docs/product-brief.md §10: "compressed on the mobile device before
 * upload"), which also strips the library's original metadata.
 *
 * On web (development only, no physical device here) expo-image-picker
 * turns launchCameraAsync into a file input with `capture`, which is
 * the closest the browser offers.
 */
export async function takePhoto(): Promise<PickedPhoto | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    throw new Error("Camera access is needed to take the photos. Allow it in your phone's settings.");
  }
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ["images"],
    quality: 1,
    exif: false,
  });
  const capturedAt = new Date().toISOString();
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];

  const longest = Math.max(asset.width ?? 0, asset.height ?? 0);
  const actions =
    longest > MAX_PHOTO_EDGE
      ? [{ resize: (asset.width ?? 0) >= (asset.height ?? 0) ? { width: MAX_PHOTO_EDGE } : { height: MAX_PHOTO_EDGE } }]
      : [];
  const resized = await ImageManipulator.manipulateAsync(asset.uri, actions, {
    compress: JPEG_QUALITY,
    format: ImageManipulator.SaveFormat.JPEG,
    base64: true,
  });
  if (!resized.base64) {
    throw new Error("Could not read this photo. Take it again.");
  }
  return {
    uri: resized.uri,
    base64: resized.base64,
    mimeType: "image/jpeg",
    byteSize: Math.floor((resized.base64.length * 3) / 4) - (resized.base64.endsWith("==") ? 2 : resized.base64.endsWith("=") ? 1 : 0),
    fileName: `photo-${Date.parse(capturedAt)}.jpg`,
    capturedAt,
  };
}

/** Node's Buffer (polyfilled — see src/lib/polyfills.ts) decodes base64 identically on native and web. */
function base64ToBytes(base64: string): Uint8Array {
  return new Uint8Array(Buffer.from(base64, "base64"));
}

function bytesToHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

export interface UploadPhotoResult {
  photoId: string;
}

/**
 * The full round trip CreatePhotoIntentDto/trip-photo.controller.ts
 * expects: ask the API for a signed upload slot, PUT the actual bytes
 * straight to Supabase Storage (not through our own API — the signed
 * URL is exactly for bypassing that), then confirm so the server
 * re-checks the uploaded object's real size against what was declared.
 * checksum is client-computed and recorded as declared, not re-verified
 * server-side — see CreatePhotoIntentDto's own comment on why.
 */
export async function uploadPhoto(
  tripId: string,
  photoType: PhotoType,
  photo: PickedPhoto,
): Promise<UploadPhotoResult> {
  const bytes = base64ToBytes(photo.base64);
  const checksum = bytesToHex(sha256(bytes));

  const intent = await apiFetch<{ photoId: string; uploadUrl: string }>(
    `/trips/${tripId}/photos`,
    {
      method: "POST",
      body: {
        photoType,
        mimeType: photo.mimeType,
        byteSize: bytes.byteLength,
        checksum,
        originalFilename: photo.fileName,
        capturedAt: photo.capturedAt,
      },
    },
  );

  // A Uint8Array is a genuinely valid fetch body at runtime everywhere
  // (Node, browsers, RN's fetch) — this cast works around a TypeScript/
  // DOM-lib version friction (recent TS's typed-array generics vs the
  // DOM lib's BodyInit union rejecting ArrayBufferLike's
  // SharedArrayBuffer arm), not a real type error.
  const uploadRes = await fetch(intent.uploadUrl, {
    method: "PUT",
    headers: { "content-type": photo.mimeType },
    body: bytes as BodyInit,
  });
  if (!uploadRes.ok) {
    throw new ApiError(`Could not upload the photo (${uploadRes.status}).`, uploadRes.status);
  }

  await apiFetch(`/trips/${tripId}/photos/${intent.photoId}/confirm`, { method: "POST" });
  return { photoId: intent.photoId };
}

/**
 * damage-photo.controller.ts's intent/confirm shape — same signed-URL
 * round trip as uploadPhoto() above (ask for a slot, PUT the bytes
 * straight to Storage, confirm), just against
 * /vehicles/:vehicleId/damage/:damageId/photos instead of a trip's own
 * photos. Used for damage reported at the closing condition check,
 * which report-damage-view.tsx's own comment explains is gated exactly
 * like the four end photos — this is that gate's photo half.
 */
export async function uploadDamagePhoto(
  vehicleId: string,
  damageId: string,
  photo: PickedPhoto,
): Promise<UploadPhotoResult> {
  const bytes = base64ToBytes(photo.base64);
  const checksum = bytesToHex(sha256(bytes));

  const intent = await apiFetch<{ photoId: string; uploadUrl: string }>(
    `/vehicles/${vehicleId}/damage/${damageId}/photos`,
    {
      method: "POST",
      body: {
        mimeType: photo.mimeType,
        byteSize: bytes.byteLength,
        checksum,
        originalFilename: photo.fileName,
        capturedAt: photo.capturedAt,
      },
    },
  );

  const uploadRes = await fetch(intent.uploadUrl, {
    method: "PUT",
    headers: { "content-type": photo.mimeType },
    body: bytes as BodyInit,
  });
  if (!uploadRes.ok) {
    throw new ApiError(`Could not upload the photo (${uploadRes.status}).`, uploadRes.status);
  }

  await apiFetch(`/vehicles/${vehicleId}/damage/${damageId}/photos/${intent.photoId}/confirm`, {
    method: "POST",
  });
  return { photoId: intent.photoId };
}
