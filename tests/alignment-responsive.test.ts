import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const modules = () => read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffErpModules.kt');
const people = () => read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffPeopleModule.kt');

test('android Academics grid title yields width, Add Table never wraps', () => {
  const src = modules();
  assert.match(src, /"Exam Timetable Grid" else "Timetable Spreadsheet Grid",\s+style = MaterialTheme\.typography\.labelLarge,\s+color = SarthiColors\.Navy,\s+maxLines = 2,\s+overflow = TextOverflow\.Ellipsis,\s+modifier = Modifier\.weight\(1f\)/);
  assert.match(src, /Text\("Add Table", maxLines = 1, softWrap = false\)/);
  assert.match(src, /Text\("Clear Table", color = SarthiColors\.DangerText, maxLines = 1, softWrap = false\)/);
  assert.doesNotMatch(src, /Text\("Add Table"\)/);
});

test('android top nav scrolls inside its surface, indicator covers full tab height', () => {
  const src = read('android/app/src/main/java/com/successsarthi/app/ui/components/SignatureAnimations.kt');
  assert.doesNotMatch(src, /\.fillMaxWidth\(\)\s+\.horizontalScroll\(scrollState\)/);
  assert.match(src, /if \(scrollable\) Modifier\.horizontalScroll\(scrollState\) else Modifier/);
  assert.match(src, /\.height\(48\.dp\)/);
  assert.doesNotMatch(src, /targetBounds\.first - 24f/);
  assert.match(src, /SarthiSpacing\.lg\.toPx\(\)/);
});

test('android Gallery/Camera and Student Directory actions stay single-line', () => {
  const shared = read('android/app/src/main/java/com/successsarthi/app/ui/components/ErpSharedComponents.kt');
  assert.match(shared, /Text\("Gallery", maxLines = 1, softWrap = false/);
  assert.match(shared, /Text\("Camera", maxLines = 1, softWrap = false/);
  assert.equal((shared.match(/Modifier\.weight\(1f\)\.heightIn\(min = 48\.dp\)/g) ?? []).length >= 2, true);
  const dir = people();
  assert.doesNotMatch(dir, /Text\("Reset PW"/);
  assert.match(dir, /Text\("Reset Password", maxLines = 1, softWrap = false\)/);
  assert.match(dir, /"Import CSV",\s+maxLines = 1,\s+softWrap = false/);
  assert.match(dir, /ThumbZoneSearchBar\(/);
});

test('web parity: spreadsheet header wraps, actions are 44px nowrap', () => {
  const ops = read('src/components/erp/OperationsModule.tsx');
  assert.match(ops, /min-w-0 flex-1 basis-48/);
  assert.equal((ops.match(/min-h-\[44px\] shrink-0 items-center gap-1 whitespace-nowrap/g) ?? []).length, 2);
  const uploader = read('src/components/ui/UnifiedFileUploader.tsx');
  assert.match(uploader, /min-h-\[44px\] shrink-0 items-center gap-1\.5 whitespace-nowrap rounded-lg bg-\[#0F2942\]/);
  assert.match(uploader, /min-h-\[44px\] shrink-0 items-center gap-1\.5 whitespace-nowrap rounded-lg border/);
});
