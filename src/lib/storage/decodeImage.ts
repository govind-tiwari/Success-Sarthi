'use client';

/**
 * Single retained decode per File object.
 *
 * Validation, the crop preview and the crop render used to decode the same
 * photo three times (dimension probe, react-easy-crop <img>, render-time
 * `new Image()`), which is slow and can OOM low-end phones on large camera
 * images. Now the first caller decodes once via an <img> element, the
 * decoded element + its object URL are retained in a WeakMap keyed by the
 * exact File, and every later stage reuses that same decode: the cropper
 * previews the retained object URL (browser image cache shares the decode)
 * and the renderer draws from the retained element. Callers that finish
 * with a file (crop confirmed/cancelled, direct upload validated) release
 * it explicitly; the WeakMap also lets GC reclaim abandoned files.
 */
export interface RetainedImageDecode {
  image: HTMLImageElement;
  objectUrl: string;
  width: number;
  height: number;
  /** Revoke the object URL and drop the retained decode. Idempotent. */
  release: () => void;
}

const retainedDecodes = new WeakMap<File, Promise<RetainedImageDecode>>();

export function decodeImageOnce(file: File): Promise<RetainedImageDecode> {
  const existing = retainedDecodes.get(file);
  if (existing) return existing;

  const promise = new Promise<RetainedImageDecode>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      retainedDecodes.delete(file);
      URL.revokeObjectURL(objectUrl);
      image.removeAttribute('src');
    };
    image.onload = () => {
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      if (!width || !height) {
        release();
        reject(new Error('Image has no decodable dimensions.'));
        return;
      }
      resolve({ image, objectUrl, width, height, release });
    };
    image.onerror = () => {
      release();
      reject(new Error('Image could not be decoded in this browser.'));
    };
    image.src = objectUrl;
  });

  retainedDecodes.set(file, promise);
  // A failed decode must not poison later retries with the same File.
  promise.catch(() => {
    if (retainedDecodes.get(file) === promise) retainedDecodes.delete(file);
  });
  return promise;
}

/** Release a retained decode if one exists; safe to call repeatedly. */
export function releaseDecodedImage(file: File | null | undefined): void {
  if (!file) return;
  const existing = retainedDecodes.get(file);
  if (!existing) return;
  retainedDecodes.delete(file);
  void existing.then((decoded) => decoded.release()).catch(() => {});
}
