'use client';

/**
 * Client-side conversion for formats we accept but never store:
 * BMP and HEIC/HEIF become WebP (JPEG fallback). Decoding uses the browser's
 * own codecs, so HEIC works where the platform supports it (Safari/iOS,
 * some Chrome/Android builds) and fails with a clear message elsewhere
 * instead of uploading an image most browsers cannot display.
 */

import {
  HEIC_CONVERSION_FAILED_MESSAGE,
  IMAGE_TOO_LARGE_MESSAGE,
  MAX_IMAGE_BYTES,
  normalizeFileNameExtension,
} from './imageUpload';

const MAX_CONVERTED_DIMENSION = 4096;

async function decodeToBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      // Fall through to the <img> decoder, which supports some formats
      // createImageBitmap rejects (and vice versa).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('decode failed'));
      img.src = url;
    });
    return img;
  } finally {
    // The bitmap/canvas draw happens after this returns for <img>; keep the
    // URL alive until the next tick so the decoded image stays usable.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function convertImageFileToStoredFormat(
  file: File,
  sniffedMime: string
): Promise<File> {
  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await decodeToBitmap(file);
  } catch {
    throw new Error(
      sniffedMime === 'image/heic' || sniffedMime === 'image/heif'
        ? HEIC_CONVERSION_FAILED_MESSAGE
        : 'This image could not be converted in this browser. Please convert it to JPG or PNG and try again.'
    );
  }
  const sourceWidth = 'naturalWidth' in source ? source.naturalWidth : source.width;
  const sourceHeight = 'naturalHeight' in source ? source.naturalHeight : source.height;
  if (!sourceWidth || !sourceHeight) {
    if ('close' in source) source.close();
    throw new Error(HEIC_CONVERSION_FAILED_MESSAGE);
  }

  try {
    // Re-encode, stepping quality/size down until the result fits the cap.
    const attempts: Array<{ maxDim: number; quality: number }> = [
      { maxDim: MAX_CONVERTED_DIMENSION, quality: 0.85 },
      { maxDim: MAX_CONVERTED_DIMENSION, quality: 0.7 },
      { maxDim: 2048, quality: 0.7 },
      { maxDim: 1280, quality: 0.6 },
    ];
    for (const attempt of attempts) {
      const scale = Math.min(1, attempt.maxDim / Math.max(sourceWidth, sourceHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to initialize image canvas.');
      ctx.drawImage(source as CanvasImageSource, 0, 0, canvas.width, canvas.height);
      let blob = await canvasToBlob(canvas, 'image/webp', attempt.quality);
      if (!blob || blob.type !== 'image/webp') {
        blob = await canvasToBlob(canvas, 'image/jpeg', attempt.quality);
      }
      canvas.width = 0;
      canvas.height = 0;
      if (blob && blob.size > 0 && blob.size <= MAX_IMAGE_BYTES) {
        const mime = blob.type || 'image/jpeg';
        return new File([blob], normalizeFileNameExtension(file.name, mime), {
          type: mime,
          lastModified: Date.now(),
        });
      }
    }
    throw new Error(IMAGE_TOO_LARGE_MESSAGE);
  } finally {
    if ('close' in source) source.close();
  }
}
