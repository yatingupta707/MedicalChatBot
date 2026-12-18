import { diagnosisRequestBytes } from "./diagnoseApi";

export const PHOTO_TOO_LARGE = "photo too large";
export const UNSUPPORTED_FORMAT = "unsupported format";
export const UPLOAD_FAILED = "upload failed";

/** Inclusive maximum Script request body. One byte over this returns 413 before the Script runs. */
export const SCRIPT_BODY_LIMIT = 262_144;
/** Stay under the host limit even with an 8,000-character transcript. */
const SAFE_BODY_BYTES = 250 * 1024;
const RESERVED_TRANSCRIPT = "x".repeat(8000);

const EDGES = [1024, 768, 512];
const QUALITIES = [0.8, 0.65, 0.5];

export type PreparedPhoto = {
  previewUrl: string;
  base64: string;
  mimeType: "image/jpeg";
  requestBytes: number;
};

function photoError(message: string): Error {
  return new Error(message);
}

function isHeic(file: File): boolean {
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return type === "image/heic" || type === "image/heif" || name.endsWith(".heic") || name.endsWith(".heif");
}

function isSupported(file: File): boolean {
  const type = file.type.toLowerCase();
  if (
    type === "image/jpeg" ||
    type === "image/jpg" ||
    type === "image/png" ||
    type === "image/webp" ||
    type === "image/heic" ||
    type === "image/heif"
  ) {
    return true;
  }
  return /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name);
}

async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    if (!isHeic(file)) throw photoError(UNSUPPORTED_FORMAT);
  }

  try {
    const { default: heic2any } = await import("heic2any");
    const converted = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.92 });
    const blob = Array.isArray(converted) ? converted[0] : converted;
    return await createImageBitmap(blob);
  } catch {
    throw photoError(UNSUPPORTED_FORMAT);
  }
}

function render(bitmap: ImageBitmap, edge: number, quality: number): Promise<Blob> {
  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = longest > edge ? edge / longest : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw photoError(UPLOAD_FAILED);
  context.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(photoError(UPLOAD_FAILED));
        else resolve(blob);
      },
      "image/jpeg",
      quality,
    );
  });
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  if (!isSupported(file)) throw photoError(UNSUPPORTED_FORMAT);

  const bitmap = await decode(file);
  try {
    let fallback: PreparedPhoto | null = null;
    for (const edge of EDGES) {
      for (const quality of QUALITIES) {
        const blob = await render(bitmap, edge, quality);
        const base64 = await blobToBase64(blob);
        const requestBytes = diagnosisRequestBytes(RESERVED_TRANSCRIPT, base64);
        const prepared: PreparedPhoto = {
          previewUrl: URL.createObjectURL(blob),
          base64,
          mimeType: "image/jpeg",
          requestBytes,
        };
        fallback = prepared;
        if (requestBytes <= SAFE_BODY_BYTES) return prepared;
        URL.revokeObjectURL(prepared.previewUrl);
      }
    }
    if (fallback) URL.revokeObjectURL(fallback.previewUrl);
    throw photoError(PHOTO_TOO_LARGE);
  } finally {
    bitmap.close();
  }
}
