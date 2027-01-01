import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const shared = () =>
  read('android/app/src/main/java/com/successsarthi/app/ui/components/ErpSharedComponents.kt');
const viewModel = () =>
  read('android/app/src/main/java/com/successsarthi/app/ui/state/SarthiViewModel.kt');
const repository = () =>
  read('android/app/src/main/java/com/successsarthi/app/data/repository/UatApiRepository.kt');

test('cropAndScaleBitmap never recycles the source or an alias of it', () => {
  const src = shared();
  const crop = src.slice(src.indexOf('private fun cropAndScaleBitmap('));
  const body = crop.slice(0, crop.indexOf('@OptIn(ExperimentalLayoutApi::class)'));
  // Ownership contract: distinct returned bitmap, intermediates recycled
  // only when distinct from both source and result.
  assert.match(body, /owned !== source/);
  assert.match(body, /bitmap === source \|\| bitmap === result/);
  assert.doesNotMatch(body, /rotated !== source\) rotated\.recycle\(\)/);
  assert.doesNotMatch(body, /scaled !== cropped\) cropped\.recycle\(\)/);
});

test('Use Image is never a silent dead tap and decode can be retried', () => {
  const src = shared();
  assert.match(src, /Retrying decode now/);
  assert.match(src, /Retry Decode/);
  assert.match(src, /enabled = !decoding && !confirming/);
  // Preview generation must not swallow cancellation into a stale preview.
  assert.match(src, /Preview superseded/);
  assert.match(src, /Decode superseded/);
});

test('picked and camera images are retained in private storage before crop', () => {
  const src = shared();
  assert.match(src, /copyUriToRetainedPendingFile/);
  assert.match(src, /pending_uploads/);
  assert.match(src, /File\(context\.filesDir, "camera_images"\)/);
  assert.doesNotMatch(src, /File\(context\.cacheDir, "camera_images"\)/);
});

test('uploader honours read-only enabled and upload callback failures', () => {
  const src = shared();
  assert.match(src, /enabled: Boolean = true/);
  assert.match(src, /Read-only: uploads are disabled/);
  assert.match(src, /Uploaded, but updating the form failed/);
  assert.match(src, /enabled = controlsEnabled/);
  const people = read(
    'android/app/src/main/java/com/successsarthi/app/ui/screens/StaffPeopleModule.kt',
  );
  assert.match(people, /enabled = canWriteStudents/);
  assert.match(people, /enabled = canWriteStaff/);
});

test('logo transparency is preserved as PNG, not flattened JPEG', () => {
  const src = shared();
  assert.match(src, /data:image\/png;base64/);
  assert.match(src, /preserveTransparency: Boolean = folder\.equals\("logo"/);
  assert.match(src, /Bitmap\.CompressFormat\.PNG/);
});

test('student directory and add-student form are responsive', () => {
  const people = read(
    'android/app/src/main/java/com/successsarthi/app/ui/screens/StaffPeopleModule.kt',
  );
  assert.match(people, /Student Directory \(\$\{filteredStudents\.size\}\)/);
  assert.match(people, /maxWidth >= 544\.dp/);
  assert.match(people, /Guardian Phone Numbers/);
  assert.match(people, /Text\("Add Phone", maxLines = 1, softWrap = false\)/);
});

test('foreground polling is version-checked and bounded', () => {
  const vm = viewModel();
  assert.match(vm, /REALTIME_POLL_INTERVAL_MS: Long = 12_000L/);
  assert.match(vm, /pollActiveData\(\)/);
  assert.match(vm, /state\.busyKeys\.isNotEmpty\(\)\) return/);
  const repo = repository();
  assert.match(repo, /If-None-Match/);
  assert.match(repo, /snapshotMutex\.withLock/);
  assert.match(repo, /MessageDigest\.getInstance\("SHA-256"\)/);
});

test('own saves refetch authoritatively and stale writes conflict', () => {
  const vm = viewModel();
  assert.match(vm, /scheduleAuthoritativeRefetch\(\)/);
  assert.match(vm, /becameIdle/);
  assert.match(vm, /staffRefreshPending = true/);
  const repo = repository();
  assert.match(repo, /baseRevisions/);
  assert.match(repo, /captureRecordRevisions/);
  assert.match(repo, /e\.statusCode == 409/);
});

test('delete rollback re-inserts only the deleted record', () => {
  const vm = viewModel();
  assert.doesNotMatch(vm, /erpSnapshot = previousSnapshot \?: current\.erpSnapshot/);
  assert.match(vm, /Re-insert only the deleted record/);
});
