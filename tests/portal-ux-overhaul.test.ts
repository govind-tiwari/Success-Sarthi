import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { formatPublishedAt } from '../src/lib/dateFormatting';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('publish dates handle ISO, legacy, concatenated and date-only values in IST', () => {
  assert.match(formatPublishedAt('2027-01-01T13:06:00.000Z'), /1 Jan 2027.*6:36.*IST/);
  assert.match(formatPublishedAt('2027-01-01 18:36'), /1 Jan 2027.*6:36.*IST/);
  assert.match(formatPublishedAt('2027-01-0118:36'), /1 Jan 2027.*6:36.*IST/);
  assert.match(formatPublishedAt('2026-12-28'), /28 Dec 2026/);
  assert.equal(formatPublishedAt(''), 'Date not recorded');
});

test('authenticated portal design system is fluid and content-driven', () => {
  const css = read('src/app/globals.css');
  for (const token of [
    '--portal-content-max',
    '--portal-control-height: 2.75rem',
    '.portal-container',
    '.portal-kpi-grid',
    '.portal-form-grid',
    '.portal-tablist',
    '.portal-table-wrap',
    'minmax(min(100%, 10.5rem), 1fr)',
    'overscroll-behavior-inline: contain',
  ]) assert.ok(css.includes(token), token);
});

test('staff shell has collapsible desktop nav and accessible mobile drawer', () => {
  const shell = read('src/components/PortalWorkspace.tsx');
  assert.match(shell, /sidebarCollapsed/);
  assert.match(shell, /Collapse navigation/);
  assert.match(shell, /aria-controls="portal-sidebar"/);
  assert.match(shell, /document\.body\.style\.overflow = 'hidden'/);
  assert.match(shell, /portal-container flex-1/);
});

test('student portal uses shared container, tablist and touch targets', () => {
  const student = read('src/components/StudentPortalView.tsx');
  assert.match(student, /portal-container/);
  assert.match(student, /portal-tablist/);
  assert.match(student, /min-h-\[44px\]/);
  assert.doesNotMatch(student, /publishedAt\.slice/);
});

test('authenticated tables expose column scope and focusable scroll regions', () => {
  for (const path of [
    'src/components/erp/PeopleClassesModule.tsx',
    'src/components/erp/FeeManagementSubTabs.tsx',
    'src/components/erp/OperationsModule.tsx',
    'src/components/StudentPortalView.tsx',
  ]) {
    const source = read(path);
    assert.match(source, /<th scope="col"/, path);
    assert.match(source, /portal-table-wrap" tabIndex=\{0\}/, path);
  }
});

test('Android Builder has one root column and formatted publish dates', () => {
  const cms = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffCmsModule.kt');
  assert.match(cms, /Column\(verticalArrangement = Arrangement\.spacedBy\(12\.dp\)\) \{\s+Surface\(/);
  assert.match(cms, /formatPublishedAt\(ver\.publishedAt\)/);
  assert.doesNotMatch(cms, /publishedAt\.take\(16\)/);
  assert.match(cms, /Gallery photo #/);
});

test('Android student actions cannot squeeze Reset Password', () => {
  const people = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffPeopleModule.kt');
  assert.match(people, /Text\("Reset Password", maxLines = 1, softWrap = false\)/);
  assert.match(people, /contentPadding = PaddingValues\(horizontal = 12\.dp, vertical = 8\.dp\)/);
  assert.doesNotMatch(people, /Text\("Reset PW"/);
});

test('Android tabs expose selected semantics and restore module state', () => {
  const tabs = read('android/app/src/main/java/com/successsarthi/app/ui/components/SignatureAnimations.kt');
  assert.match(tabs, /selectableGroup\(\)/);
  assert.match(tabs, /selected = isSelected/);
  assert.match(tabs, /animateScrollTo/);
  assert.match(read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffErpScreen.kt'), /rememberSaveable\(allowedModules\)/);
  assert.match(read('android/app/src/main/java/com/successsarthi/app/ui/screens/StudentPortalScreen.kt'), /rememberSaveable \{ mutableIntStateOf\(0\) \}/);
});

test('image upload requirements and recovery are shown before failure', () => {
  const web = read('src/components/ui/UnifiedFileUploader.tsx');
  const crop = read('src/components/ui/ImageCropDialog.tsx');
  const android = read('android/app/src/main/java/com/successsarthi/app/ui/components/ErpSharedComponents.kt');
  assert.match(web, /up to 5 MB each/);
  assert.match(web, /Crop opens for JPG, PNG and WebP/);
  assert.match(web, /could not be decoded for cropping/);
  assert.match(web, /role="button"/);
  assert.match(crop, /Use original image/);
  assert.match(crop, /94dvh/);
  assert.match(android, /up to 5 MB each/);
  assert.match(android, /Could not open the photo picker/);
  assert.match(android, /Preview could not be generated for this ratio/);
  assert.match(android, /Use Original Image/);
  assert.match(android, /forceNoCrop = true/);
});

test('role scoped overview drawer modal tabs and student visibility guards', () => {
  const portal = read('src/components/PortalWorkspace.tsx');
  const modal = read('src/components/ui/ModalDialog.tsx');
  const motion = read('src/components/ui/motion.tsx');
  const student = read('src/components/StudentPortalView.tsx');
  assert.match(portal, /canSeeBilling/);
  assert.match(portal, /personType === 'student'/);
  assert.match(portal, /invisible -translate-x-full lg:visible/);
  assert.match(modal, /closeOnBackdrop = false/);
  assert.match(motion, /ArrowRight/);
  assert.match(motion, /tabIndex=\{active \? 0 : -1\}/);
  assert.match(student, /ac\.published === true/);
  assert.doesNotMatch(student, /published == null/);
});

test('fee reminder has no pending period selector on web or Android', () => {
  const web = read('src/components/erp/FeeManagementSubTabs.tsx');
  const android = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffBillingExtensions.kt');
  const route = read('src/app/api/fees/admin/remind/route.ts');
  assert.doesNotMatch(web, /Select Pending Billing Period/);
  assert.doesNotMatch(web, /remindPeriods/);
  assert.match(web, /Month-wise pending/);
  assert.match(android, /billingPeriods = emptyList\(\)/);
  assert.match(route, /authoritative month-wise ledger/);
});
