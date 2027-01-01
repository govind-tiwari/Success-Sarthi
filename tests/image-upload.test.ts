import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  IMAGE_TOO_LARGE_MESSAGE,
  MAX_IMAGE_BYTES,
  bytesToHex,
  findSvgSafetyIssue,
  normalizeFileNameExtension,
  parseImageDimensions,
  sha256Hex,
  sniffMime,
  validateUploadHeader,
} from '../src/lib/storage/imageUpload';

// Allow importing modules that guard with `import 'server-only'`
const require = createRequire(import.meta.url);
try {
  const serverOnlyPath = require.resolve('server-only');
  require.cache[serverOnlyPath] = {
    id: serverOnlyPath,
    filename: serverOnlyPath,
    loaded: true,
    exports: {},
  } as NodeModule;
} catch {
  // server-only not installed in this environment; route import may still work
}

function u32be(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}
function u32le(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
}
function asciiBytes(text: string): number[] {
  return Array.from(text, (c) => c.charCodeAt(0));
}
function pad(bytes: number[], length: number): Uint8Array {
  const out = new Uint8Array(Math.max(length, bytes.length));
  out.set(bytes);
  return out;
}

export const synthetic = {
  png: (w = 800, h = 600) =>
    pad(
      [
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
        ...u32be(13), ...asciiBytes('IHDR'), ...u32be(w), ...u32be(h),
        8, 6, 0, 0, 0,
      ],
      64
    ),
  jpeg: (w = 1024, h = 768) =>
    pad(
      [
        0xff, 0xd8,
        0xff, 0xe0, 0x00, 0x10, ...asciiBytes('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0,
        0xff, 0xc0, 0x00, 0x11, 8, (h >> 8) & 0xff, h & 0xff, (w >> 8) & 0xff, w & 0xff,
        3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
      ],
      64
    ),
  webpVp8x: (w = 640, h = 480) => {
    const wm = w - 1;
    const hm = h - 1;
    return pad(
      [
        ...asciiBytes('RIFF'), ...u32le(22), ...asciiBytes('WEBP'),
        ...asciiBytes('VP8X'), ...u32le(10), 0, 0, 0, 0,
        wm & 0xff, (wm >> 8) & 0xff, (wm >> 16) & 0xff,
        hm & 0xff, (hm >> 8) & 0xff, (hm >> 16) & 0xff,
      ],
      64
    );
  },
  gif: (w = 320, h = 240) =>
    pad([...asciiBytes('GIF89a'), w & 0xff, (w >> 8) & 0xff, h & 0xff, (h >> 8) & 0xff, 0x70, 0, 0], 64),
  bmp: (w = 200, h = 100) =>
    pad(
      [
        0x42, 0x4d, ...u32le(54), 0, 0, 0, 0, ...u32le(54),
        ...u32le(40), ...u32le(w), ...u32le(h), 1, 0, 24, 0,
      ],
      64
    ),
  heic: (w = 4032, h = 3024) =>
    pad(
      [
        ...u32be(24), ...asciiBytes('ftyp'), ...asciiBytes('heic'), ...u32be(0),
        ...asciiBytes('mif1'), ...asciiBytes('heic'),
        ...u32be(20), ...asciiBytes('ispe'), ...u32be(0), ...u32be(w), ...u32be(h),
      ],
      128
    ),
  heif: () =>
    pad(
      [...u32be(24), ...asciiBytes('ftyp'), ...asciiBytes('mif1'), ...u32be(0), ...asciiBytes('mif1'), ...asciiBytes('hevc')],
      64
    ),
  pdf: () => pad(asciiBytes('%PDF-1.7\n'), 64),
  svg: (inner = '<rect width="10" height="10" fill="#123456"/>') =>
    new TextEncoder().encode(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50">${inner}</svg>`
    ),
};

test('image sniffing: every supported format is detected from content, not name', () => {
  assert.equal(sniffMime(synthetic.png()), 'image/png');
  assert.equal(sniffMime(synthetic.jpeg()), 'image/jpeg');
  assert.equal(sniffMime(synthetic.webpVp8x()), 'image/webp');
  assert.equal(sniffMime(synthetic.gif()), 'image/gif');
  assert.equal(sniffMime(synthetic.bmp()), 'image/bmp');
  assert.equal(sniffMime(synthetic.heic()), 'image/heic');
  assert.equal(sniffMime(synthetic.heif()), 'image/heif');
  assert.equal(sniffMime(synthetic.svg()), 'image/svg+xml');
  assert.equal(sniffMime(synthetic.pdf()), 'application/pdf');
  assert.equal(sniffMime(new TextEncoder().encode('MZ\x90\x00 this is not an image')), null);
  assert.equal(sniffMime(new Uint8Array([0x42, 0x4d, 1, 2, 3])), null, 'bare BM is not a BMP');
});

test('image dimensions: parsed from headers for decompression caps', () => {
  assert.deepEqual(parseImageDimensions(synthetic.png(800, 600), 'image/png'), { width: 800, height: 600 });
  assert.deepEqual(parseImageDimensions(synthetic.jpeg(1024, 768), 'image/jpeg'), { width: 1024, height: 768 });
  assert.deepEqual(parseImageDimensions(synthetic.webpVp8x(640, 480), 'image/webp'), { width: 640, height: 480 });
  // VP8L: 0x2f signature then 14-bit (width-1) and (height-1)
  const vp8lBits = (319) | (239 << 14);
  const vp8l = pad(
    [...asciiBytes('RIFF'), ...u32le(17), ...asciiBytes('WEBP'), ...asciiBytes('VP8L'), ...u32le(5), 0x2f, ...u32le(vp8lBits)],
    64
  );
  assert.deepEqual(parseImageDimensions(vp8l, 'image/webp'), { width: 320, height: 240 });
  // VP8 lossy: frame tag + 9D 01 2A start code + 14-bit dimensions
  const vp8 = pad(
    [
      ...asciiBytes('RIFF'), ...u32le(22), ...asciiBytes('WEBP'), ...asciiBytes('VP8 '), ...u32le(10),
      0, 0, 0, 0x9d, 0x01, 0x2a, 0x80, 0x02, 0xe0, 0x01,
    ],
    64
  );
  assert.deepEqual(parseImageDimensions(vp8, 'image/webp'), { width: 640, height: 480 });
  assert.deepEqual(parseImageDimensions(synthetic.gif(320, 240), 'image/gif'), { width: 320, height: 240 });
  assert.deepEqual(parseImageDimensions(synthetic.bmp(200, 100), 'image/bmp'), { width: 200, height: 100 });
  assert.deepEqual(parseImageDimensions(synthetic.heic(4032, 3024), 'image/heic'), { width: 4032, height: 3024 });
  assert.deepEqual(parseImageDimensions(synthetic.svg(), 'image/svg+xml'), { width: 100, height: 50 });
});

test('image size: exactly 5 MiB passes, 5 MiB + 1 byte gets the exact message', () => {
  const header = synthetic.png();
  const atLimit = validateUploadHeader({
    fileSize: MAX_IMAGE_BYTES,
    headerBytes: header,
    declaredMime: 'image/png',
    requireStoredFormat: true,
  });
  assert.equal(atLimit.ok, true);

  for (const bytes of [synthetic.png(), synthetic.jpeg(), synthetic.gif(), synthetic.bmp(), synthetic.heic()]) {
    const over = validateUploadHeader({
      fileSize: MAX_IMAGE_BYTES + 1,
      headerBytes: bytes,
      declaredMime: null,
    });
    assert.equal(over.ok, false);
    if (!over.ok) {
      assert.equal(over.error, 'Image size must not exceed 5 MB.');
      assert.equal(over.error, IMAGE_TOO_LARGE_MESSAGE);
      assert.equal(over.status, 413);
    }
  }
});

test('image validation: mismatch, conversion formats, dimension bombs', () => {
  const disguised = validateUploadHeader({
    fileSize: 1024,
    headerBytes: synthetic.pdf(),
    declaredMime: 'image/png',
  });
  assert.equal(disguised.ok, false);

  for (const bytes of [synthetic.bmp(), synthetic.heic(), synthetic.heif()]) {
    const clientSide = validateUploadHeader({ fileSize: 2048, headerBytes: bytes, declaredMime: null });
    assert.equal(clientSide.ok, true);
    if (clientSide.ok) assert.equal(clientSide.needsConversion, true);
    const serverSide = validateUploadHeader({
      fileSize: 2048,
      headerBytes: bytes,
      declaredMime: null,
      requireStoredFormat: true,
    });
    assert.equal(serverSide.ok, false, 'BMP/HEIC/HEIF must never be stored as-is');
  }

  const bomb = validateUploadHeader({
    fileSize: 4096,
    headerBytes: synthetic.png(12000, 12000),
    declaredMime: 'image/png',
  });
  assert.equal(bomb.ok, false, '144 MP exceeds the pixel cap even though each side is allowed');

  const tooWide = validateUploadHeader({
    fileSize: 4096,
    headerBytes: synthetic.gif(20000, 10),
    declaredMime: 'image/gif',
  });
  assert.equal(tooWide.ok, false);
});

test('SVG safety: clean SVG passes, scriptable/external SVG is rejected', () => {
  assert.equal(findSvgSafetyIssue(new TextDecoder().decode(synthetic.svg())), null);
  const unsafe = [
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="alert(1)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><body xmlns="http://www.w3.org/1999/xhtml">x</body></foreignObject></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><text>x</text></a></svg>',
    '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg"><text>&xxe;</text></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(https://evil.example/x.css);</style></svg>',
  ];
  for (const svg of unsafe) {
    assert.notEqual(findSvgSafetyIssue(svg), null, svg);
    const result = validateUploadHeader({
      fileSize: svg.length,
      headerBytes: new TextEncoder().encode(svg),
      declaredMime: 'image/svg+xml',
      svgText: svg,
    });
    assert.equal(result.ok, false, svg);
  }
  // Inline raster data URIs and fragment references stay allowed.
  assert.equal(
    findSvgSafetyIssue(
      '<svg xmlns="http://www.w3.org/2000/svg"><defs><path id="p" d="M0 0"/></defs><use href="#p"/></svg>'
    ),
    null
  );
});

test('file names: extension is normalized from the sniffed type', () => {
  assert.equal(normalizeFileNameExtension('photo.heic', 'image/webp'), 'photo.webp');
  assert.equal(normalizeFileNameExtension('scan.png.exe', 'image/png'), 'scan.png.png');
  assert.equal(normalizeFileNameExtension('no-extension', 'image/gif'), 'no-extension.gif');
});

test('dedupe: identical bytes hash identically, different bytes do not', async () => {
  const a = await sha256Hex(synthetic.png());
  const b = await sha256Hex(synthetic.png());
  const c = await sha256Hex(synthetic.jpeg());
  assert.ok(a && /^[0-9a-f]{64}$/.test(a));
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('validateUploadFile: gif/bmp/heic accepted for conversion, oversize exact message', async () => {
  const { validateUploadFile } = await import('../src/lib/storage/r2');

  const gif = await validateUploadFile(new File([synthetic.gif()], 'anim.gif', { type: 'image/gif' }));
  assert.equal(gif.ok, true);
  assert.equal(gif.contentType, 'image/gif');
  assert.equal(gif.width, 320);

  const bmp = await validateUploadFile(new File([synthetic.bmp()], 'pic.bmp', { type: 'image/x-ms-bmp' }));
  assert.equal(bmp.ok, true);
  assert.equal(bmp.needsConversion, true);

  const heic = await validateUploadFile(new File([synthetic.heic()], 'IMG_1.HEIC', { type: '' }));
  assert.equal(heic.ok, true);
  assert.equal(heic.contentType, 'image/heic');
  assert.equal(heic.needsConversion, true);
  assert.equal(heic.width, 4032);

  const oversizeBytes = new Uint8Array(MAX_IMAGE_BYTES + 1);
  oversizeBytes.set(synthetic.png());
  const oversize = await validateUploadFile(
    new File([oversizeBytes], 'big.png', { type: 'image/png' })
  );
  assert.equal(oversize.ok, false);
  assert.equal(oversize.error, 'Image size must not exceed 5 MB.');

  const unsafeSvg = await validateUploadFile(
    new File(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], 'x.svg', {
      type: 'image/svg+xml',
    })
  );
  assert.equal(unsafeSvg.ok, false);
});

test('presign API: 5 MB exact message, mandatory sniffing, dimension agreement, canonical key', async () => {
  const { POST } = await import('../src/app/api/storage/r2/presign-upload/route');
  const post = (body: Record<string, unknown>) =>
    POST(
      new Request('https://example.test/api/storage/r2/presign-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schoolId: 'success-sarthi', folder: 'admissions', ...body }),
      })
    );

  const pngHeader = bytesToHex(synthetic.png(800, 600).subarray(0, 64));

  const oversize = await post({
    fileName: 'big.png',
    contentType: 'image/png',
    fileSize: MAX_IMAGE_BYTES + 1,
    magicHeaderHex: pngHeader,
    width: 800,
    height: 600,
  });
  assert.equal(oversize.status, 413);
  assert.equal((await oversize.json()).error, 'Image size must not exceed 5 MB.');

  const missingMagic = await post({
    fileName: 'a.png',
    contentType: 'image/png',
    fileSize: 1024,
    width: 800,
    height: 600,
  });
  assert.equal(missingMagic.status, 400);

  const mismatchedMagic = await post({
    fileName: 'a.png',
    contentType: 'image/png',
    fileSize: 1024,
    magicHeaderHex: bytesToHex(synthetic.pdf().subarray(0, 64)),
    width: 800,
    height: 600,
  });
  assert.equal(mismatchedMagic.status, 400);

  const bmpStored = await post({
    fileName: 'a.bmp',
    contentType: 'image/bmp',
    fileSize: 1024,
    magicHeaderHex: bytesToHex(synthetic.bmp().subarray(0, 64)),
    width: 200,
    height: 100,
  });
  assert.equal(bmpStored.status, 400);

  const dimensionLie = await post({
    fileName: 'a.png',
    contentType: 'image/png',
    fileSize: 1024,
    magicHeaderHex: pngHeader,
    width: 801,
    height: 600,
  });
  assert.equal(dimensionLie.status, 400);

  const missingDimensions = await post({
    fileName: 'a.png',
    contentType: 'image/png',
    fileSize: 1024,
    magicHeaderHex: pngHeader,
  });
  assert.equal(missingDimensions.status, 400);

  // Without storage configured the presign must fail loudly (503), never
  // report a prototype-local success that clients persist as empty URL.
  const savedEnv = { ...process.env };
  delete process.env.R2_ACCOUNT_ID;
  delete process.env.R2_ACCESS_KEY_ID;
  delete process.env.R2_SECRET_ACCESS_KEY;
  delete process.env.AWS_S3_BUCKET;
  try {
    const unavailable = await post({
      fileName: 'photo.jpg',
      contentType: 'image/png',
      fileSize: 1024,
      magicHeaderHex: pngHeader,
      width: 800,
      height: 600,
    });
    assert.equal(unavailable.status, 503);

    process.env.R2_ACCOUNT_ID = 'test-account';
    process.env.R2_ACCESS_KEY_ID = 'test-key';
    process.env.R2_SECRET_ACCESS_KEY = 'test-secret';
    const valid = await post({
      fileName: 'photo.jpg',
      contentType: 'image/png',
      fileSize: 1024,
      magicHeaderHex: pngHeader,
      width: 800,
      height: 600,
    });
    assert.equal(valid.status, 200);
    const validBody = await valid.json();
    assert.ok(String(validBody.key).endsWith('.png'), `key extension must follow sniffed type: ${validBody.key}`);
    assert.equal(validBody.contentType, 'image/png');
    assert.ok(validBody.downloadUrl, 'presigned GET for preview/edit');
  } finally {
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) delete process.env[key];
    }
    Object.assign(process.env, savedEnv);
  }
});

test('web + Android parity: exact message, formats, dedupe, queue, conversion wired', () => {
  const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

  const uploader = read('src/components/ui/UnifiedFileUploader.tsx');
  assert.ok(uploader.includes('IMAGE_TOO_LARGE_MESSAGE'));
  assert.ok(uploader.includes('MAX_CONCURRENT_UPLOADS'));
  assert.ok(uploader.includes('seenHashes'), 'batch dedupe must not rely on async state');
  assert.ok(uploader.includes('previewUrl'), 'upload tasks show previews');
  assert.ok(uploader.includes('convertImageFileToStoredFormat'));
  assert.ok(uploader.includes('acceptForFolder') && uploader.includes('filterAcceptForFolder'), 'explicit per-folder accept');

  const policy = read('android/app/src/main/java/com/successsarthi/app/data/ImageUploadPolicy.kt');
  assert.ok(policy.includes('const val IMAGE_TOO_LARGE_MESSAGE: String = "Image size must not exceed 5 MB."'));
  assert.ok(policy.includes('5L * 1024L * 1024L'));
  for (const mime of ['image/gif', 'image/bmp', 'image/heic', 'image/heif']) {
    assert.ok(policy.includes(mime), `Android policy missing ${mime}`);
  }

  const gallery = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffCmsModule.kt');
  assert.ok(gallery.includes('ImageUploadPolicy.IMAGE_TOO_LARGE_MESSAGE'));
  assert.ok(gallery.includes('seenHashes'));
  assert.ok(gallery.includes('galleryFailedUris'), 'failed gallery photos can be retried');
  assert.ok(!gallery.includes('15 * 1024 * 1024'), 'gallery must not keep the old 15 MB cap');
  assert.ok(!gallery.includes('readBytes()'), 'gallery must not load unbounded files into memory');

  const vm = read('android/app/src/main/java/com/successsarthi/app/ui/state/SarthiViewModel.kt');
  assert.ok(vm.includes('ImageUploadPolicy.sniffMime'));
  assert.ok(vm.includes('ImageUploadPolicy.IMAGE_TOO_LARGE_MESSAGE'));
});
