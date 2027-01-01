import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  mergeAuthoritativeRecord,
  recordsEqualIgnoringKeys,
  resolveSelectionId,
} from '../src/lib/snapshotMerge';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const cms = () => read('src/components/erp/CmsManagerModule.tsx');
const fees = () => read('src/components/erp/FeeManagementSubTabs.tsx');

test('selection resolution: hydrate, keep, deleted fallback, empty clears', () => {
  // Mounted before hydration: empty selection adopts the first student.
  assert.equal(resolveSelectionId('', ['s1', 's2']), 's1');
  assert.equal(resolveSelectionId(null, ['s1']), 's1');
  // A still-valid selection is never moved by a poll.
  assert.equal(resolveSelectionId('s2', ['s1', 's2']), 's2');
  // Selected record deleted elsewhere: fall back, never point at a ghost.
  assert.equal(resolveSelectionId('gone', ['s1', 's2']), 's1');
  assert.equal(resolveSelectionId('gone', []), '');
  assert.equal(resolveSelectionId('', []), '');
});

test('own-save echo detection ignores version/timestamp bumps only', () => {
  const draft = { footerText: 'Typed', version: 3, updatedAt: 'a', sections: [{ id: 'hero' }] };
  const echo = { ...draft, version: 4, updatedAt: 'b', updatedBy: 'Owner' };
  assert.equal(
    recordsEqualIgnoringKeys(draft, echo, ['version', 'updatedAt', 'updatedBy']),
    true,
  );
  const remote = { ...echo, footerText: 'Someone else' };
  assert.equal(
    recordsEqualIgnoringKeys(draft, remote, ['version', 'updatedAt', 'updatedBy']),
    false,
  );
  assert.equal(recordsEqualIgnoringKeys(null, echo, []), false);
});

test('builder draft merge keeps edited fields, takes remote untouched fields', () => {
  const last = { footerText: 'Old', primaryColor: '#111', sections: [{ id: 'hero', order: 1 }] };
  // Poll with a fresh object identity but identical values: edits survive.
  assert.deepEqual(
    mergeAuthoritativeRecord(last, { ...last, footerText: 'Typed' }, { ...last }),
    { ...last, footerText: 'Typed' },
  );
  // Remote colour change applies while the typed footer is preserved.
  assert.deepEqual(
    mergeAuthoritativeRecord(
      last,
      { ...last, footerText: 'Typed' },
      { ...last, primaryColor: '#222' },
    ),
    { footerText: 'Typed', primaryColor: '#222', sections: last.sections },
  );
});

test('CmsManagerModule builder no longer overwrites draft on poll identity', () => {
  const src = cms();
  assert.doesNotMatch(
    src,
    /useEffect\(\(\) => \{\s*setDraftConfig\(mergeWithDefaultSections/,
  );
  assert.match(src, /lastAuthoritativeDraftRef/);
  assert.match(src, /snapshotJsonEqual\(incoming, lastAuthoritative\)/);
  assert.match(src, /mergeAuthoritativeRecord\(/);
  assert.match(src, /builderStaleNotice/);
  // Rollback still adopts the restored config wholesale.
  assert.match(src, /ownBuilderSyncRef\.current = true/);
});

test('CmsManagerModule content/inventory dialogs guard deleted/changed records', () => {
  const src = cms();
  assert.match(src, /openEditing\(item\)/);
  assert.match(src, /openEditingInv\(it\)/);
  assert.equal((src.match(/reconcileEditingDraft\(/g) || []).length, 2);
  assert.match(src, /This entry was removed in another session, so the edit dialog was closed/);
  assert.match(
    src,
    /This inventory item was removed in another session, so the edit dialog was closed/,
  );
  assert.match(src, /editingStaleNotice/);
  assert.match(src, /editingInvStaleNotice/);
  // Save-time guards stop a deleted record being resurrected.
  assert.match(src, /!items\.some\(\(i\) => i\.id === editing\.id\)/);
  assert.match(src, /!inventory\.some\(\(i\) => i\.id === editingInv\.id\)/);
  // Pending delete confirmations clear when the record vanishes.
  assert.match(src, /confirmDeleteId && !items\.some/);
  assert.match(src, /confirmDeleteInvId && !inventory\.some/);
});

test('fee overview selection hydrates and falls back after deletion', () => {
  const src = fees();
  assert.match(src, /resolveSelectionId\(\s*selectedStudentId,/);
  assert.match(src, /The selected student was removed in another session/);
  // Dialogs acting on the vanished student close with the selection.
  assert.match(src, /setEditJoinOpen\(false\)/);
  assert.match(src, /setRemindOpen\(false\)/);
  // Receipt dialog follows the authoritative list and closes when gone.
  assert.match(src, /receipts\.find\(\(r\) => r\.id === activeReceipt\.id\)/);
  assert.match(src, /That receipt is no longer available/);
  // Changed-under-dialog notices keep edits instead of re-seeding forms.
  assert.match(src, /overviewDialogStaleNotice/);
  assert.match(src, /editJoinBaseRef/);
  assert.match(src, /remindBaseRef/);
});

test('fee tabs refresh silently via version sync without blanking edits', () => {
  const src = fees();
  // Overview, submissions, offers and billing settings all version-sync.
  assert.equal((src.match(/useVersionSyncRefresh\(/g) || []).length, 4);
  assert.match(src, /loadOverview\(selectedStudentId, \{ silent: true \}\)/);
  assert.match(src, /loadSubmissions\(statusFilter, \{ silent: true \}\)/);
  assert.match(src, /loadOffers\(\{ silent: true \}\)/);
  assert.match(src, /loadSettings\(\{ silent: true \}\)/);
  // Silent refreshes keep last good data on failure and are race-guarded.
  for (const token of [
    'overviewRequestRef',
    'submissionsRequestRef',
    'offersRequestRef',
    'settingsRequestRef',
  ]) assert.ok(src.includes(token), token);
});

test('submission and offer dialogs guard deleted/handled/changed records', () => {
  const src = fees();
  assert.match(src, /already handled in another session, so the \$\{label\} dialog was closed/);
  assert.match(src, /submissionDialogStaleNotice/);
  assert.match(src, /previewSubmissionId/);
  // Confirm-time guards re-check pending status before POSTing.
  assert.equal(
    (src.match(/sub\.status === 'pending_verification'/g) || []).length >= 2,
    true,
  );
  assert.match(src, /offerFormBaseRef/);
  assert.match(src, /This offer was deleted in another session, so the edit dialog was closed/);
  assert.match(src, /confirmDeleteOfferId && !offers\.some/);
});

test('billing settings refresh three-way merges instead of destroying edits', () => {
  const src = fees();
  assert.match(src, /lastAuthoritativeSettingsRef/);
  assert.match(src, /Billing settings were updated in another session\. Your unsaved edits are kept/);
  // Own save becomes the new authoritative base.
  assert.match(src, /lastAuthoritativeSettingsRef\.current = res\.settings/);
  const docs = read('docs/realtime-sync.md');
  assert.doesNotMatch(docs, /not auto-refreshed/);
  assert.match(docs, /three-way merge/);
});
