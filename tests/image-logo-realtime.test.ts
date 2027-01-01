import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  MAX_INLINE_LOGO_BYTES,
  MAX_INLINE_LOGO_DATA_URL_CHARS,
  acceptForFolder,
  assetMetadataFromUrl,
  bytesToHex,
  cameraAcceptForFolder,
  deriveLogoKeyFromUrl,
  folderAllowsSelectedMime,
  folderAllowsStoredMime,
  inlineLogoDataUrlFits,
  uploadRequirementsText,
  validateSchoolLogoUrl,
  versionedLogoUrl,
} from '../src/lib/storage/imageUpload';
import {
  PUBLIC_VERSION_POLL_MS,
  REALTIME_LATENCY_STATEMENT,
  STAFF_VERSION_POLL_MS,
  STUDENT_VERSION_POLL_MS,
  syncVersionChanged,
} from '../src/lib/sync/realtime';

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
  // not installed here
}

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

function pngHeader(w = 800, h = 600): Uint8Array {
  const u32be = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
  const bytes = new Uint8Array(64);
  bytes.set([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...u32be(13), 0x49, 0x48, 0x44, 0x52, ...u32be(w), ...u32be(h), 8, 6, 0, 0, 0,
  ]);
  return bytes;
}

test('folder/MIME matrix: no PDF logo/passport/QR, no SVG documents, explicit accept', () => {
  for (const folder of ['logo', 'students', 'staff', 'payment-qr', 'banners', 'gallery']) {
    assert.equal(folderAllowsStoredMime(folder, 'application/pdf'), false, folder);
    assert.ok(!acceptForFolder(folder).includes('pdf'), folder);
    assert.ok(!cameraAcceptForFolder(folder).includes('pdf'), folder);
  }
  for (const folder of ['students', 'staff', 'payment-qr', 'admissions', 'payment-proofs', 'homework']) {
    assert.equal(folderAllowsStoredMime(folder, 'image/svg+xml'), false, folder);
  }
  assert.equal(folderAllowsStoredMime('logo', 'image/svg+xml'), true);
  assert.equal(folderAllowsStoredMime('students', 'image/gif'), false, 'no GIF passport');
  assert.equal(folderAllowsStoredMime('payment-proofs', 'application/pdf'), true);
  assert.equal(folderAllowsStoredMime('svg-studio', 'image/png'), false);
  assert.equal(folderAllowsSelectedMime('logo', 'image/heic'), true, 'convertible');
  assert.equal(folderAllowsSelectedMime('payment-qr', 'image/heic'), true);
  assert.equal(folderAllowsStoredMime('unknown-folder', 'image/png'), false);
  // Upfront requirements name formats + size before selection.
  assert.match(uploadRequirementsText('logo', '1:1'), /SVG.*5 MB.*1:1/);
  assert.match(uploadRequirementsText('payment-proofs'), /PDF.*5 MB/);
  assert.ok(!uploadRequirementsText('students', '3:4').includes('PDF'));
});

test('inline logo: encoded-length budget, rejection instead of truncation', () => {
  assert.ok(MAX_INLINE_LOGO_BYTES < 40 * 1024, 'raw 40KB base64 exceeds the char budget');
  const fits = `data:image/png;base64,${'A'.repeat(1000)}`;
  assert.equal(inlineLogoDataUrlFits(fits), true);
  assert.equal(validateSchoolLogoUrl(fits).ok, true);
  const tooBig = `data:image/png;base64,${'A'.repeat(MAX_INLINE_LOGO_DATA_URL_CHARS)}`;
  const rejected = validateSchoolLogoUrl(tooBig);
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.match(rejected.error, /too large/);
  assert.equal(validateSchoolLogoUrl('blob:https://example.test/abc').ok, false);
  assert.equal(validateSchoolLogoUrl('https://cdn.example.test/logo.pdf').ok, false);
  assert.equal(validateSchoolLogoUrl('data:application/pdf;base64,AAAA').ok, false);
  assert.deepEqual(validateSchoolLogoUrl(''), { ok: true, kind: 'empty', logoKey: null });
  const route = read('src/app/api/uat/erp/route.ts');
  assert.ok(!route.includes('rawLogoUrl.slice(0, 40000)'), 'logo must never be truncated on save');
  assert.match(route, /validateSchoolLogoUrl/);
});

test('logo key derivation, versioned URL and real asset metadata', () => {
  const url = 'https://media.example.test/success-sarthi/logo/123-abc-logo.png';
  assert.equal(deriveLogoKeyFromUrl(url), 'success-sarthi/logo/123-abc-logo.png');
  assert.equal(deriveLogoKeyFromUrl('https://example.test/photo.png'), null);
  const versioned = versionedLogoUrl(url, 'success-sarthi/logo/123-abc-logo.png');
  assert.match(versioned, /\?v=[0-9a-f]{8}$/);
  assert.notEqual(
    versionedLogoUrl(url, 'success-sarthi/logo/other.png'),
    versioned,
    'a replaced logo key busts the cache'
  );
  const signed = 'https://r2.example.test/success-sarthi/logo/a.png?X-Amz-Signature=abc';
  assert.equal(versionedLogoUrl(signed, 'success-sarthi/logo/a.png'), signed);
  const meta = assetMetadataFromUrl(url);
  assert.equal(meta.key, 'success-sarthi/logo/123-abc-logo.png');
  assert.equal(meta.name, '123-abc-logo.png');
  assert.equal(meta.contentType, 'image/png');
  assert.equal(meta.size, undefined, 'unknown size is omitted, not fabricated');
});

test('crop dialog: single retained decode, stale area cleared, media error, safe Use Original', () => {
  const crop = read('src/components/ui/ImageCropDialog.tsx');
  assert.match(crop, /decodeImageOnce/);
  assert.ok(!crop.includes('loadImageElement'), 'render must reuse the retained decode');
  for (const handler of [
    'handlePresetChange',
    'handleZoomChange',
    'handleBaseRotationChange',
    'handleFineRotationChange',
    'handleCropChange',
  ]) {
    const idx = crop.indexOf(`const ${handler}`);
    assert.ok(idx >= 0, handler);
    assert.match(crop.slice(idx, idx + 220), /setCroppedAreaPixels\(null\)/, handler);
  }
  assert.match(crop, /mediaError/);
  assert.match(crop, /onUseOriginal && !mediaError/);
  assert.match(crop, /disabled=\{isApplying \|\| !croppedAreaPixels \|\| Boolean\(mediaError\)\}/);
  const decode = read('src/lib/storage/decodeImage.ts');
  assert.match(decode, /WeakMap<File/);
});

test('uploader: storage failure is loud, accept intersected, presigned edit, upfront requirements', () => {
  const uploader = read('src/components/ui/UnifiedFileUploader.tsx');
  assert.match(uploader, /filterAcceptForFolder/);
  assert.match(uploader, /uploadRequirementsText\(/);
  assert.match(uploader, /cameraAcceptForFolder\(folder\)/);
  assert.ok(!uploader.includes("mode: data.mode || 'prototype-local'"), 'no fake local success');
  assert.match(uploader, /File storage is not configured/);
  assert.match(uploader, /getPresignedDownloadUrl\(asset\.key\)/, 'edit uses presigned GET');
  assert.match(uploader, /canUseOriginal/);
  assert.match(uploader, /Original image cannot be used/);
  // Exactly one decode path in validation; no second decode before crop.
  assert.ok(!uploader.includes('readDecodedDimensions'));
  assert.match(uploader, /decodeImageOnce/);
});

test('logo settings UI: failed upload never clears logo, key+metadata persisted', () => {
  const settings = read('src/components/erp/CloudStorageSettings.tsx');
  assert.match(settings, /accept=\{acceptForFolder\('logo'\)\}/);
  assert.match(settings, /schoolLogoKey: hasRealKey \? single\.key/);
  assert.match(settings, /Your current logo was kept/);
  assert.ok(!settings.includes("key: 'school-logo'"), 'no fabricated asset key');
  assert.ok(!settings.includes('size: 0'), 'no fabricated asset size');
  const cms = read('src/components/erp/CmsManagerModule.tsx');
  assert.ok(!cms.includes('size: 1'), 'no fabricated CMS asset size');
});

test('presign API: storage unavailable 503, matrix + metadata + presigned edit URL', async () => {
  const { POST } = await import('../src/app/api/storage/r2/presign-upload/route');
  const post = (body: Record<string, unknown>) =>
    POST(
      new Request('https://example.test/api/storage/r2/presign-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schoolId: 'success-sarthi', folder: 'admissions', ...body }),
      })
    );
  const header = bytesToHex(pngHeader().subarray(0, 64));
  const savedEnv = { ...process.env };
  delete process.env.R2_ACCOUNT_ID;
  delete process.env.R2_ACCESS_KEY_ID;
  delete process.env.R2_SECRET_ACCESS_KEY;
  delete process.env.AWS_S3_BUCKET;
  try {
    const unavailable = await post({
      fileName: 'a.png',
      contentType: 'image/png',
      fileSize: 1024,
      magicHeaderHex: header,
      width: 800,
      height: 600,
    });
    assert.equal(unavailable.status, 503, 'storage unavailable must fail loudly');
    assert.match((await unavailable.json()).error, /not configured/);

    process.env.R2_ACCOUNT_ID = 'test-account';
    process.env.R2_ACCESS_KEY_ID = 'test-key';
    process.env.R2_SECRET_ACCESS_KEY = 'test-secret';
    process.env.R2_PUBLIC_BASE_URL = 'https://media.example.test';
    const ok = await post({
      fileName: 'photo.jpg',
      contentType: 'image/png',
      fileSize: 1024,
      magicHeaderHex: header,
      width: 800,
      height: 600,
      contentHash: 'a'.repeat(64),
    });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.ok(String(body.key).endsWith('.png'));
    assert.equal(body.contentType, 'image/png');
    assert.equal(body.size, 1024);
    assert.equal(body.width, 800);
    assert.ok(body.downloadUrl, 'presigned GET for preview/edit');
    assert.equal(body.publicUrl, null, 'admissions is a private folder');
  } finally {
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) delete process.env[key];
    }
    Object.assign(process.env, savedEnv);
  }
  const route = read('src/app/api/storage/r2/presign-upload/route.ts');
  assert.match(route, /folderAllowsStoredMime\(requestedFolder, sniffValidation\.contentType\)/);
  assert.match(route, /status: 503/);
  assert.match(route, /'content-hash': contentHash/);
});

test('logo sync backend: key-authoritative resolve, CAS, authoritative save, no stale CDN', () => {
  const route = read('src/app/api/uat/erp/route.ts');
  assert.match(route, /withResolvedSchoolLogo/);
  assert.match(route, /schoolLogoKey: nextLogoKey/);
  assert.match(route, /status: 409/, 'settings CAS conflict');
  assert.match(route, /authoritativeSettings/);
  assert.ok(!route.includes("'Cache-Control': 'public, s-maxage"), 'no stale-while-revalidate logo payloads');
  assert.match(route, /public, no-cache, must-revalidate/);
  assert.match(route, /collection === 'version'/);
  const publicMedia = read('src/lib/server/publicMedia.ts');
  assert.match(publicMedia, /resolveSchoolLogoUrl/);
  assert.match(publicMedia, /schoolLogoUrl: settings\.schoolLogoUrl \?\? ''/, 'removal propagates as empty');
  assert.match(read('src/app/page.tsx'), /force-dynamic/);
});

test('payment proof uses the shared uploader with dimensions', () => {
  const fees = read('src/components/student/StudentFeesTab.tsx');
  assert.match(fees, /folder="payment-proofs"/);
  assert.match(fees, /accept=\{acceptForFolder\('payment-proofs'\)\}/);
  assert.ok(!fees.includes("folder: 'payment-proofs'"), 'no custom presign path');
  assert.ok(!fees.includes('detectProofMimeFromMagicBytes'));
});

test('realtime propagation: version polling intervals, own-save refetch, exact latency', () => {
  assert.equal(STAFF_VERSION_POLL_MS, 10_000);
  assert.equal(PUBLIC_VERSION_POLL_MS, 15_000);
  assert.equal(STUDENT_VERSION_POLL_MS, 15_000);
  assert.match(REALTIME_LATENCY_STATEMENT, /Not instant push/);
  assert.equal(syncVersionChanged(null, 'a'), true);
  assert.equal(syncVersionChanged('a', 'a'), false);
  assert.equal(syncVersionChanged('a', 'b'), true);
  assert.equal(syncVersionChanged('a', null), false);

  const app = read('src/App.tsx');
  assert.match(app, /fetchSyncVersion/);
  assert.match(app, /STAFF_VERSION_POLL_MS/);
  assert.match(app, /PUBLIC_VERSION_POLL_MS/);
  assert.match(app, /scheduleAuthoritativeRefetch/);
  assert.match(app, /visibilitychange/);
  assert.match(app, /'online'/);
  const adapter = read('src/lib/backend/providers/supabase/adapter.ts');
  assert.match(adapter, /invalidateSnapshotCache/);
  assert.match(adapter, /Immediate authoritative refetch/);
  const feeTabs = read('src/components/erp/FeeManagementSubTabs.tsx');
  assert.match(feeTabs, /useVersionSyncRefresh/);
  const studentFees = read('src/components/student/StudentFeesTab.tsx');
  assert.match(studentFees, /STUDENT_VERSION_POLL_MS/);
});
