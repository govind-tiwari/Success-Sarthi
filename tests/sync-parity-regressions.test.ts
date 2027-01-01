import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

test('production APK defaults to shared production API, never UAT', () => {
  const workflow = read('.github/workflows/build-android-apk.yml');
  assert.match(workflow, /default: 'production'/);
  assert.match(workflow, /default: 'https:\/\/www\.successsarathi\.com'/);
  assert.doesNotMatch(workflow, /successsarthi\.com/);
  assert.match(workflow, /Production APK must not use the UAT Vercel URL/);

  const gradle = read('android/app/build.gradle.kts');
  assert.match(gradle, /isProductionBuild\) "https:\/\/www\.successsarathi\.com"/);
  assert.match(gradle, /if \(isProductionBuild\) "postgres" else "supabase"/);

  const appConfig = read('android/app/src/main/java/com/successsarthi/app/config/AppConfig.kt');
  assert.match(appConfig, /AppEnvironment\.PRODUCTION -> POSTGRES/);
});

test('mobile 404 errors keep server detail instead of generic record message', () => {
  const polish = read('android/app/src/main/java/com/successsarthi/app/ui/components/PolishDetails.kt');
  assert.doesNotMatch(polish, /This record could not be found/);
  const api = read('android/app/src/main/java/com/successsarthi/app/data/network/ApiClient.kt');
  assert.match(api, /request\.url\.encodedPath/);
});

test('inventory is builder-controlled and hidden in APK by default', () => {
  assert.match(read('src/types/erp.ts'), /inventoryEnabled\?: boolean/);
  assert.match(read('src/lib/seedData.ts'), /inventoryEnabled: false/);
  assert.match(read('src/app/api/uat/erp/route.ts'), /inventoryEnabled: r\.inventoryEnabled === true/);
  assert.match(read('src/components/erp/CmsManagerModule.tsx'), /Enable inventory module/);
  const androidCms = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffCmsModule.kt');
  assert.match(androidCms, /inventoryEnabled = snapshot\.settings\.websiteConfig\?\.inventoryEnabled == true/);
  assert.match(androidCms, /if \(inventoryEnabled\) add\("Inventory/);
  // Backend collection support is retained for future enablement.
  assert.match(read('src/app/api/uat/erp/route.ts'), /'inventory',/);
});

test('campus gallery is image-only multi-upload on web and Android', () => {
  const web = read('src/components/erp/CmsManagerModule.tsx');
  assert.match(web, /multiple=\{section === 'gallery'\}/);
  assert.match(web, /title: '',\s+subtitle: '',\s+category: '',/);
  assert.match(web, /Add Campus Gallery photos/);
  // Notice fields remain.
  assert.match(web, /Entry description or notice text/);

  const android = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffCmsModule.kt');
  assert.match(android, /PickMultipleVisualMedia\(30\)/);
  assert.match(android, /Select Photos \(multiple allowed\)/);
  assert.match(android, /title = "",\s+subtitle = "",\s+category = "",/);
});

test('android offers support create, edit and delete against shared API', () => {
  const repo = read('android/app/src/main/java/com/successsarthi/app/data/repository/UatApiRepository.kt');
  assert.match(repo, /api\.post\("\/api\/fees\/offers"/);
  assert.match(repo, /api\.patch\("\/api\/fees\/offers"/);
  assert.match(repo, /suspend fun deleteFeeOffer/);
  assert.match(repo, /api\.delete\(\s+"\/api\/fees\/offers\?id=/);
  const ui = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffBillingExtensions.kt');
  assert.match(ui, /editingOfferId/);
  assert.match(ui, /Confirm Delete/);
  const vm = read('android/app/src/main/java/com/successsarthi/app/ui/state/SarthiViewModel.kt');
  assert.match(vm, /fun deleteFeeOffer/);
  assert.match(vm, /Never hide a sync failure/);
});
