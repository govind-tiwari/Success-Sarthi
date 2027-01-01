/**
 * Shared image-upload contract for web, the presign API and (mirrored) Android.
 *
 * Rules:
 * - Every stored image is at most 5 MiB. Oversize images always produce
 *   IMAGE_TOO_LARGE_MESSAGE verbatim, on every surface.
 * - Type is decided by content sniffing, never by extension or claimed MIME.
 * - Stored formats: JPEG, PNG, WebP, GIF, SVG (owner-only, safety-scanned).
 *   BMP and HEIC/HEIF are accepted at selection time and converted to
 *   WebP/JPEG on the client before upload; they are never stored as-is.
 * - Raster dimensions are capped (per-side and total pixels) so a small
 *   compressed file cannot decompress into an unbounded bitmap.
 */

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const IMAGE_TOO_LARGE_MESSAGE = 'Image size must not exceed 5 MB.';
export const MAX_IMAGE_DIMENSION = 12000;
export const MAX_IMAGE_PIXELS = 40_000_000;
export const IMAGE_DIMENSIONS_MESSAGE =
  'Image dimensions are too large. Maximum is 12000 x 12000 pixels and 40 megapixels.';
export const UNSUPPORTED_IMAGE_MESSAGE =
  'Unsupported image format. Choose a JPG, JPEG, PNG, WebP, GIF, BMP, HEIC, HEIF or SVG image.';
export const HEIC_CONVERSION_FAILED_MESSAGE =
  'This HEIC/HEIF image could not be converted in this browser. Please convert it to JPG or PNG and try again.';
export const UNSAFE_SVG_MESSAGE =
  'This SVG contains scripts, event handlers or external references and cannot be uploaded. Please export a clean SVG without scripts or linked files.';
export const CONVERT_BEFORE_UPLOAD_MESSAGE =
  'BMP and HEIC/HEIF images must be converted to JPG, PNG or WebP before upload.';

/** Header bytes a client must send to the presign API for sniff verification. */
export const MAGIC_HEADER_BYTES = 64;

export type SniffedMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif'
  | 'image/bmp'
  | 'image/heic'
  | 'image/heif'
  | 'image/svg+xml'
  | 'application/pdf';

export const STORED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
] as const;

export const CONVERTIBLE_IMAGE_MIME_TYPES = ['image/bmp', 'image/heic', 'image/heif'] as const;

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf',
};

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  dib: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
};

export function extensionForMime(mime: string): string {
  return MIME_TO_EXT[mime.toLowerCase()] ?? 'bin';
}

export function mimeForExtension(fileName: string): string | null {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return EXT_TO_MIME[ext] ?? null;
}

/** Replace whatever extension the client claimed with the sniffed canonical one. */
export function normalizeFileNameExtension(fileName: string, mime: string): string {
  const base = fileName.replace(/\.[^.\\/]*$/, '').trim() || 'image';
  return `${base}.${extensionForMime(mime)}`;
}

export function normalizeClaimedMime(mime: string | null | undefined): string {
  const m = (mime ?? '').trim().toLowerCase().split(';')[0].trim();
  if (m === 'image/jpg' || m === 'image/pjpeg') return 'image/jpeg';
  if (m === 'image/x-ms-bmp' || m === 'image/x-bmp') return 'image/bmp';
  if (m === 'image/heic-sequence') return 'image/heic';
  if (m === 'image/heif-sequence') return 'image/heif';
  return m;
}

/** HEIC and HEIF are one family; a claim of either matches a sniff of either. */
export function mimeFamilyMatches(claimed: string, sniffed: string): boolean {
  const a = normalizeClaimedMime(claimed);
  const b = normalizeClaimedMime(sniffed);
  if (a === b) return true;
  const heifFamily = new Set(['image/heic', 'image/heif']);
  return heifFamily.has(a) && heifFamily.has(b);
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  for (let i = start; i < start + length && i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs']);
const HEIF_BRANDS = new Set(['mif1', 'mif2', 'msf1', 'heif']);

/**
 * Sniff the real type from leading bytes. For SVG the caller should pass as
 * much leading text as it has (comments/doctype may precede the <svg> tag).
 */
export function sniffMime(bytes: Uint8Array): SniffedMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    return 'image/webp';
  }
  const gifHeader = ascii(bytes, 0, 6);
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') return 'image/gif';
  if (
    bytes.length >= 14 &&
    bytes[0] === 0x42 && bytes[1] === 0x4d &&
    // Reserved bytes must be zero and the DIB header size must be plausible;
    // a bare "BM" prefix also starts some text/executable files.
    bytes[6] === 0 && bytes[7] === 0 && bytes[8] === 0 && bytes[9] === 0 &&
    [12, 16, 40, 52, 56, 108, 124].includes(readU32LE(bytes, 14))
  ) {
    return 'image/bmp';
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4).toLowerCase();
    if (HEIC_BRANDS.has(brand)) return 'image/heic';
    if (HEIF_BRANDS.has(brand)) return 'image/heif';
    // Compatible brands follow the minor version; scan a few for HEIF.
    for (let offset = 16; offset + 4 <= Math.min(bytes.length, 64); offset += 4) {
      const compat = ascii(bytes, offset, 4).toLowerCase();
      if (HEIC_BRANDS.has(compat)) return 'image/heic';
      if (HEIF_BRANDS.has(compat)) return 'image/heif';
    }
  }
  if (ascii(bytes, 0, 5) === '%PDF-') return 'application/pdf';
  const text = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 4096)))
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();
  if (
    text.startsWith('<svg') ||
    ((text.startsWith('<?xml') || text.startsWith('<!doctype') || text.startsWith('<!--')) &&
      text.includes('<svg'))
  ) {
    return 'image/svg+xml';
  }
  return null;
}

function readU16LE(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}
function readU32LE(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}
function readU32BE(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}
function readI32LE(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
}

export interface ImageDimensions {
  width: number;
  height: number;
}

/**
 * Parse pixel dimensions from container headers without decoding the image.
 * Returns null when the header slice is too short or the format carries no
 * cheap header dimensions (caller then falls back to a decode/bounds check).
 */
export function parseImageDimensions(bytes: Uint8Array, mime: string): ImageDimensions | null {
  try {
    switch (mime) {
      case 'image/png': {
        if (bytes.length < 24 || ascii(bytes, 12, 4) !== 'IHDR') return null;
        return { width: readU32BE(bytes, 16), height: readU32BE(bytes, 20) };
      }
      case 'image/gif': {
        if (bytes.length < 10) return null;
        return { width: readU16LE(bytes, 6), height: readU16LE(bytes, 8) };
      }
      case 'image/bmp': {
        if (bytes.length < 26) return null;
        const dibSize = readU32LE(bytes, 14);
        if (dibSize === 12) {
          return { width: readU16LE(bytes, 18), height: readU16LE(bytes, 20) };
        }
        return { width: Math.abs(readI32LE(bytes, 18)), height: Math.abs(readI32LE(bytes, 22)) };
      }
      case 'image/webp': {
        if (bytes.length < 30) return null;
        const chunk = ascii(bytes, 12, 4);
        if (chunk === 'VP8X') {
          const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
          const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
          return { width, height };
        }
        if (chunk === 'VP8L') {
          if (bytes[20] !== 0x2f) return null;
          const bits = readU32LE(bytes, 21);
          return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
        }
        if (chunk === 'VP8 ') {
          // Frame tag (3) + start code 9D 01 2A (3), then 14-bit dims.
          if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
          return { width: readU16LE(bytes, 26) & 0x3fff, height: readU16LE(bytes, 28) & 0x3fff };
        }
        return null;
      }
      case 'image/jpeg': {
        // Walk marker segments looking for a Start Of Frame.
        let offset = 2;
        while (offset + 9 < bytes.length) {
          if (bytes[offset] !== 0xff) return null;
          let marker = bytes[offset + 1];
          while (marker === 0xff && offset + 2 < bytes.length) {
            offset += 1;
            marker = bytes[offset + 1];
          }
          if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            offset += 2;
            continue;
          }
          if (marker === 0xda || marker === 0xd9) return null; // SOS/EOI before SOF
          const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3];
          if (segmentLength < 2) return null;
          const isSof =
            marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
          if (isSof) {
            return {
              height: (bytes[offset + 5] << 8) | bytes[offset + 6],
              width: (bytes[offset + 7] << 8) | bytes[offset + 8],
            };
          }
          offset += 2 + segmentLength;
        }
        return null;
      }
      case 'image/heic':
      case 'image/heif': {
        // Find the ispe (image spatial extents) box in the meta box.
        for (let i = 0; i + 12 < bytes.length; i += 1) {
          if (ascii(bytes, i + 4, 4) === 'ispe') {
            const width = readU32BE(bytes, i + 12);
            const height = readU32BE(bytes, i + 16);
            if (width > 0 && height > 0) return { width, height };
          }
        }
        return null;
      }
      case 'image/svg+xml': {
        const text = new TextDecoder('utf-8', { fatal: false }).decode(
          bytes.subarray(0, Math.min(bytes.length, 8192))
        );
        const viewBox = text.match(/viewBox\s*=\s*["']\s*[\d.+-]+\s+[\d.+-]+\s+([\d.]+)\s+([\d.]+)/i);
        if (viewBox) {
          return { width: Math.ceil(parseFloat(viewBox[1])), height: Math.ceil(parseFloat(viewBox[2])) };
        }
        const w = text.match(/<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i);
        const h = text.match(/<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i);
        if (w && h) return { width: Math.ceil(parseFloat(w[1])), height: Math.ceil(parseFloat(h[1])) };
        return null;
      }
      default:
        return null;
    }
  } catch {
    return null;
  }
}

export function dimensionsWithinLimits(dims: ImageDimensions | null | undefined): boolean {
  if (!dims) return true;
  const { width, height } = dims;
  return (
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= MAX_IMAGE_DIMENSION &&
    height <= MAX_IMAGE_DIMENSION &&
    width * height <= MAX_IMAGE_PIXELS
  );
}

/**
 * SVG is XML that can carry script. We reject (never silently rewrite) any
 * SVG with scriptable or externally-referencing content. This runs on the
 * full file on the client; the presign API additionally restricts SVG to
 * Owner/Super Admin and public-content folders because a presigned direct
 * upload cannot re-scan the bytes server-side.
 */
export function findSvgSafetyIssue(svgText: string): string | null {
  const text = svgText.replace(/^\uFEFF/, '');
  const lower = text.toLowerCase();
  if (!/<svg[\s>]/.test(lower)) return 'not-svg';
  if (/<!doctype[^>]*\[/.test(lower) || /<!entity/.test(lower)) return 'doctype-entity';
  if (/<\s*(script|foreignobject|iframe|object|embed|form|input|button|a\s[^>]*href\s*=\s*["']\s*(?:javascript|data):)/.test(lower)) {
    return 'scriptable-element';
  }
  if (/\son\w+\s*=/.test(lower)) return 'event-handler';
  if (/(?:href|src|xlink:href)\s*=\s*["']\s*(?:javascript|vbscript|data\s*:\s*text\/html)/.test(lower)) {
    return 'script-url';
  }
  // External references: anything that is not a fragment or an inline raster.
  const refs = lower.matchAll(/(?:href|src|xlink:href)\s*=\s*["']([^"']*)["']/g);
  for (const ref of refs) {
    const value = ref[1].trim();
    if (value.startsWith('#')) continue;
    if (/^data:image\/(png|jpeg|gif|webp);base64,/.test(value)) continue;
    return 'external-reference';
  }
  if (/@import|url\s*\(\s*["']?\s*(?:https?:)?\/\//.test(lower)) return 'external-css';
  if (/expression\s*\(|-moz-binding/.test(lower)) return 'css-expression';
  return null;
}

export interface UploadValidationFailure {
  ok: false;
  error: string;
  status: number;
}

export interface UploadValidationSuccess {
  ok: true;
  /** Sniffed (real) content type. */
  contentType: SniffedMime;
  dimensions: ImageDimensions | null;
  needsConversion: boolean;
}

export type UploadValidation = UploadValidationSuccess | UploadValidationFailure;

/**
 * Validate an upload from its size + leading bytes. Used by the web client
 * (full header slice), the presign API (client-supplied header hex) and tests.
 * `headerBytes` should be at least MAGIC_HEADER_BYTES when available; SVG
 * callers pass the full text separately via `svgText` for the safety scan.
 */
export function validateUploadHeader(input: {
  fileSize: number;
  headerBytes: Uint8Array;
  declaredMime?: string | null;
  /** Non-image ceiling (PDF). Images are always capped at MAX_IMAGE_BYTES. */
  maxNonImageBytes?: number;
  svgText?: string | null;
  /** When true (server storage), BMP/HEIC/HEIF are rejected: convert first. */
  requireStoredFormat?: boolean;
}): UploadValidation {
  const { fileSize, headerBytes } = input;
  if (!Number.isInteger(fileSize) || fileSize <= 0) {
    return { ok: false, error: 'Selected file is empty (0 bytes).', status: 400 };
  }
  const sniffed = sniffMime(headerBytes);
  if (!sniffed) {
    return { ok: false, error: UNSUPPORTED_IMAGE_MESSAGE, status: 400 };
  }
  const isImage = sniffed.startsWith('image/');
  if (isImage && fileSize > MAX_IMAGE_BYTES) {
    return { ok: false, error: IMAGE_TOO_LARGE_MESSAGE, status: 413 };
  }
  if (!isImage && input.maxNonImageBytes !== undefined && fileSize > input.maxNonImageBytes) {
    const mb = Math.round(input.maxNonImageBytes / (1024 * 1024));
    return { ok: false, error: `File size must be ${mb} MB or less.`, status: 413 };
  }
  const declared = normalizeClaimedMime(input.declaredMime);
  if (declared && declared !== 'application/octet-stream' && !mimeFamilyMatches(declared, sniffed)) {
    return {
      ok: false,
      error: `File content (${sniffed}) does not match its declared type (${declared}). Please choose the original file.`,
      status: 400,
    };
  }
  const needsConversion = (CONVERTIBLE_IMAGE_MIME_TYPES as readonly string[]).includes(sniffed);
  if (needsConversion && input.requireStoredFormat) {
    return { ok: false, error: CONVERT_BEFORE_UPLOAD_MESSAGE, status: 400 };
  }
  if (sniffed === 'image/svg+xml' && input.svgText != null) {
    if (findSvgSafetyIssue(input.svgText)) {
      return { ok: false, error: UNSAFE_SVG_MESSAGE, status: 400 };
    }
  }
  const dimensions = isImage ? parseImageDimensions(headerBytes, sniffed) : null;
  if (dimensions && !dimensionsWithinLimits(dimensions)) {
    return { ok: false, error: IMAGE_DIMENSIONS_MESSAGE, status: 400 };
  }
  return { ok: true, contentType: sniffed, dimensions, needsConversion };
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

export function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(clean) || clean.length % 2 !== 0) return null;
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** SHA-256 of file bytes, for content-based duplicate detection. */
export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const digest = await subtle.digest('SHA-256', bytes as BufferSource);
    return bytesToHex(new Uint8Array(digest));
  } catch {
    return null;
  }
}

/**
 * Per-folder stored-MIME matrix. This is the single contract shared by the
 * web uploader (explicit `accept` + upfront requirements), the presign API
 * (authoritative rejection) and tests. A field must never silently accept a
 * type its consumer cannot render: no PDF logo/passport/QR, no SVG outside
 * owner-managed public-content folders, no GIF passport photo.
 * BMP/HEIC/HEIF are selection-time only and convert to WebP/JPEG, so they
 * are allowed wherever their conversion target is allowed.
 */
export const UPLOAD_FOLDERS = [
  'banners',
  'gallery',
  'catalog',
  'logo',
  'admissions',
  'students',
  'staff',
  'receipts',
  'certificates',
  'svg-studio',
  'homework',
  'payment-proofs',
  'payment-qr',
] as const;
export type UploadFolderName = (typeof UPLOAD_FOLDERS)[number];

const RASTER = ['image/jpeg', 'image/png', 'image/webp'] as const;
const PUBLIC_IMAGE = [...RASTER, 'image/gif', 'image/svg+xml'] as const;
const DOCUMENT = [...RASTER, 'image/gif', 'application/pdf'] as const;

export const FOLDER_STORED_MIME_MATRIX: Record<UploadFolderName, readonly string[]> = {
  banners: PUBLIC_IMAGE,
  gallery: PUBLIC_IMAGE,
  catalog: PUBLIC_IMAGE,
  logo: PUBLIC_IMAGE,
  'svg-studio': ['image/svg+xml'],
  students: RASTER,
  staff: RASTER,
  'payment-qr': RASTER,
  admissions: DOCUMENT,
  homework: DOCUMENT,
  receipts: DOCUMENT,
  certificates: DOCUMENT,
  'payment-proofs': DOCUMENT,
};

export function isUploadFolder(value: string): value is UploadFolderName {
  return (UPLOAD_FOLDERS as readonly string[]).includes(value);
}

/** Stored-format check (post-conversion). Unknown folders allow nothing. */
export function folderAllowsStoredMime(folder: string, mime: string): boolean {
  if (!isUploadFolder(folder)) return false;
  return FOLDER_STORED_MIME_MATRIX[folder].includes(normalizeClaimedMime(mime));
}

/** Selection-time check: convertible sources pass if WebP/JPEG would. */
export function folderAllowsSelectedMime(folder: string, mime: string): boolean {
  const normalized = normalizeClaimedMime(mime);
  if ((CONVERTIBLE_IMAGE_MIME_TYPES as readonly string[]).includes(normalized)) {
    return folderAllowsStoredMime(folder, 'image/webp');
  }
  return folderAllowsStoredMime(folder, normalized);
}

const MIME_LABEL: Record<string, string> = {
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/gif': 'GIF',
  'image/svg+xml': 'SVG',
  'application/pdf': 'PDF',
};

export function folderMimeError(folder: string, mime: string): string {
  const allowed = isUploadFolder(folder)
    ? FOLDER_STORED_MIME_MATRIX[folder].map((m) => MIME_LABEL[m] ?? m).join(', ')
    : 'none';
  return `File type ${normalizeClaimedMime(mime) || 'unknown'} is not allowed for "${folder}". Allowed: ${allowed}.`;
}

/**
 * Explicit file-picker `accept` for a folder, derived from the matrix so a
 * caller that forgets `accept` can never offer PDF for a logo/passport.
 */
export function acceptForFolder(folder: string): string {
  if (!isUploadFolder(folder)) return '';
  const stored = FOLDER_STORED_MIME_MATRIX[folder];
  const parts: string[] = [...stored];
  if (folderAllowsSelectedMime(folder, 'image/bmp')) {
    parts.push('image/bmp', 'image/heic', 'image/heif');
  }
  for (const mime of [...parts]) {
    const ext = extensionForMime(mime);
    if (ext !== 'bin') parts.push(`.${ext}`);
    if (mime === 'image/jpeg') parts.push('.jpeg');
  }
  return Array.from(new Set(parts)).join(',');
}

/** Image-only accept for the camera input (never PDF). */
export function cameraAcceptForFolder(folder: string): string {
  return acceptForFolder(folder)
    .split(',')
    .filter((rule) => rule !== 'application/pdf' && rule !== '.pdf')
    .join(',');
}

/**
 * Requirements shown before the user picks a file, so size/format/ratio
 * failures are not discovered only after selection or crop.
 */
export function uploadRequirementsText(folder: string, cropRatioLabel?: string): string {
  if (!isUploadFolder(folder)) return '';
  const stored = FOLDER_STORED_MIME_MATRIX[folder];
  const labels = stored.map((m) => MIME_LABEL[m] ?? m);
  const convertible = folderAllowsSelectedMime(folder, 'image/bmp');
  const formatText = convertible
    ? `${labels.join(', ')} (BMP, HEIC, HEIF are converted automatically)`
    : labels.join(', ');
  const pdfAllowed = stored.includes('application/pdf');
  const sizeText = pdfAllowed
    ? 'Images and PDF up to 5 MB each'
    : 'Images up to 5 MB each';
  const ratioText = cropRatioLabel ? ` Recommended ratio ${cropRatioLabel}.` : '';
  return `${formatText}. ${sizeText}.${ratioText}`;
}

/**
 * Inline (data URL) logo budget. The settings record stores the whole data
 * URL, so the limit is on the encoded string length, not the raw bytes:
 * a 40 KB file base64-encodes to ~53 KB and was previously truncated to
 * 40,000 chars on save, silently corrupting the logo. Anything over the
 * budget is rejected loudly; it is never sliced.
 */
export const MAX_INLINE_LOGO_DATA_URL_CHARS = 40000;
/** Largest raw byte count whose base64 data URL fits the budget above. */
export const MAX_INLINE_LOGO_BYTES = Math.floor(((MAX_INLINE_LOGO_DATA_URL_CHARS - 32) * 3) / 4);

export function inlineLogoDataUrlFits(dataUrl: string): boolean {
  return dataUrl.length <= MAX_INLINE_LOGO_DATA_URL_CHARS;
}

export type SchoolLogoUrlValidation =
  | { ok: true; kind: 'empty' | 'remote' | 'relative' | 'inline'; logoKey: string | null }
  | { ok: false; error: string };

/** Extract `<school>/logo/<file>` key from a stored logo URL, if present. */
export function deriveLogoKeyFromUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return null;
  let pathname = trimmed;
  try {
    pathname = new URL(trimmed, 'https://placeholder.invalid').pathname;
  } catch {
    pathname = trimmed.split(/[?#]/)[0];
  }
  const segments = pathname.split('/').filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  const logoIndex = segments.indexOf('logo');
  if (logoIndex < 1 || logoIndex !== segments.length - 2) return null;
  const key = segments.slice(logoIndex - 1).join('/');
  return /^[A-Za-z0-9._-]+\/logo\/[A-Za-z0-9._-]+$/.test(key) ? key : null;
}

export function isValidLogoKey(key: string | null | undefined, schoolId?: string): boolean {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!/^[A-Za-z0-9._-]+\/logo\/[A-Za-z0-9._-]+$/.test(trimmed)) return false;
  if (schoolId && trimmed.split('/')[0] !== schoolId) return false;
  return true;
}

/**
 * Validate a logo value before it is persisted. Rejects blob: previews,
 * PDF/SVG data URLs and oversize inline images instead of truncating them.
 */
export function validateSchoolLogoUrl(rawUrl: string | null | undefined): SchoolLogoUrlValidation {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return { ok: true, kind: 'empty', logoKey: null };
  if (/^blob:/i.test(trimmed)) {
    return {
      ok: false,
      error: 'Logo upload did not finish storing. Please retry the upload before saving.',
    };
  }
  if (/^data:/i.test(trimmed)) {
    if (!/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return {
        ok: false,
        error: 'Invalid inline logo. Only base64 PNG, JPG, WebP or GIF logos can be stored inline.',
      };
    }
    if (!inlineLogoDataUrlFits(trimmed)) {
      return {
        ok: false,
        error: `Inline logo is too large to store safely (limit ${MAX_INLINE_LOGO_DATA_URL_CHARS} characters, about ${Math.floor(MAX_INLINE_LOGO_BYTES / 1024)} KB). Configure object storage or upload a smaller cropped logo.`,
      };
    }
    return { ok: true, kind: 'inline', logoKey: null };
  }
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    if (/\.pdf(?:[?#]|$)/i.test(trimmed)) {
      return { ok: false, error: 'School logo must be an image, not a PDF.' };
    }
    return { ok: true, kind: 'remote', logoKey: deriveLogoKeyFromUrl(trimmed) };
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { ok: true, kind: 'relative', logoKey: deriveLogoKeyFromUrl(trimmed) };
  }
  return {
    ok: false,
    error: 'Invalid schoolLogoUrl. Only http(s), relative paths, or a small base64 image are allowed.',
  };
}

/**
 * Cache-busting version for a logo URL. Upload keys are already unique per
 * upload, but a replaced logo can reuse a URL (public base / CDN), so reads
 * append a deterministic version derived from the key (or URL) identity.
 * Signed URLs and data URLs are returned untouched.
 */
export function versionedLogoUrl(
  rawUrl: string | null | undefined,
  logoKey?: string | null,
  versionSeed?: string | null
): string {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  if (/[?&](?:X-Amz-Signature|Signature)=/.test(trimmed)) return trimmed;
  const seed = (versionSeed || logoKey || deriveLogoKeyFromUrl(trimmed) || '').trim();
  if (!seed) return trimmed;
  let hash = 5381;
  for (let i = 0; i < seed.length; i += 1) {
    hash = ((hash << 5) + hash + seed.charCodeAt(i)) >>> 0;
  }
  const version = hash.toString(16).padStart(8, '0');
  if (/[?&]v=/.test(trimmed)) {
    return trimmed.replace(/([?&]v=)[^&#]*/, `$1${version}`);
  }
  return `${trimmed}${trimmed.includes('?') ? '&' : '?'}v=${version}`;
}

/** Real metadata for an existing asset URL; never fabricates size/type. */
export function assetMetadataFromUrl(rawUrl: string | null | undefined): {
  key: string;
  name: string;
  contentType: string;
  size?: number;
} {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (trimmed.startsWith('data:')) {
    const match = trimmed.match(/^data:([^;,]+)/i);
    const contentType = normalizeClaimedMime(match?.[1]) || 'image/png';
    const base64 = trimmed.split(',')[1] ?? '';
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    return {
      key: '',
      name: `logo.${extensionForMime(contentType)}`,
      contentType,
      size: Math.max(0, Math.floor((base64.length * 3) / 4) - padding),
    };
  }
  let pathname = trimmed;
  try {
    pathname = new URL(trimmed, 'https://placeholder.invalid').pathname;
  } catch {
    pathname = trimmed.split(/[?#]/)[0];
  }
  const segments = pathname.split('/').filter(Boolean);
  const name = segments[segments.length - 1] || 'image';
  const key = segments.length >= 3 ? segments.slice(-3).join('/') : '';
  return {
    key: /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(key) ? key : '',
    name,
    contentType: mimeForExtension(name) ?? 'application/octet-stream',
  };
}
