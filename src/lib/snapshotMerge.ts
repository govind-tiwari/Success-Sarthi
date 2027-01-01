/**
 * Reconciling local UI state with authoritative snapshot updates.
 *
 * The staff portal polls a full ERP snapshot (App.hydrateSnapshot). Every
 * poll replaces collections/settings with freshly parsed objects, so object
 * identity changes even when nothing changed remotely. Consumers that copy
 * a record into local state therefore go stale in two opposite ways:
 *  - read-only copies (certificate preview, payslip, receipt) keep showing
 *    the old record after an update, and keep showing it after a delete;
 *  - form drafts get silently overwritten by a poll, or silently overwrite
 *    a newer authoritative record when saved.
 *
 * The helpers here are the shared, testable rules:
 *  - derive read-only selections by id from the current collection;
 *  - three-way merge form objects (last authoritative / local / incoming)
 *    so unsaved local fields survive a poll while untouched fields take
 *    the authoritative value;
 *  - reconcile an open edit dialog against the authoritative record:
 *    close when it was deleted, refresh when the draft is untouched,
 *    keep (and flag) a dirty draft instead of losing the user's typing.
 */

export function snapshotJsonEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * Field-level (top-level key) three-way merge.
 * Keys the user changed locally since `lastAuthoritative` keep the local
 * value; every other key takes the incoming authoritative value. When the
 * incoming snapshot is unchanged this returns the local object values, so
 * typing in a settings form is not reverted by the next poll. When the
 * local object is clean this is exactly the incoming object.
 */
export function mergeAuthoritativeRecord<T extends Record<string, unknown>>(
  lastAuthoritative: T | null | undefined,
  local: T,
  incoming: T,
): T {
  if (!lastAuthoritative) return incoming;
  if (snapshotJsonEqual(local, lastAuthoritative)) return incoming;
  if (snapshotJsonEqual(incoming, lastAuthoritative)) return local;
  const merged: Record<string, unknown> = { ...incoming };
  const keys = new Set([...Object.keys(lastAuthoritative), ...Object.keys(local)]);
  for (const key of keys) {
    if (!snapshotJsonEqual(local[key], lastAuthoritative[key])) {
      if (key in local) merged[key] = local[key];
      else delete merged[key];
    }
  }
  return merged as T;
}

export type EditingDraftAction = 'keep' | 'refresh' | 'close-deleted' | 'keep-dirty-changed';

/**
 * Decide what an open edit dialog should do after a snapshot update.
 * `baseAuthoritativeJson` / `baseDraftJson` are JSON captured when the
 * dialog opened (they can differ when opening normalizes the record).
 */
export function reconcileEditingDraft(args: {
  authoritative: unknown | null | undefined;
  draft: unknown;
  baseAuthoritativeJson: string | null;
  baseDraftJson: string | null;
}): EditingDraftAction {
  const { authoritative, draft, baseAuthoritativeJson, baseDraftJson } = args;
  if (authoritative == null) return 'close-deleted';
  if (baseAuthoritativeJson == null || baseDraftJson == null) return 'keep';
  const authoritativeChanged = JSON.stringify(authoritative) !== baseAuthoritativeJson;
  if (!authoritativeChanged) return 'keep';
  const draftDirty = JSON.stringify(draft) !== baseDraftJson;
  return draftDirty ? 'keep-dirty-changed' : 'refresh';
}

/**
 * Resolve a by-id selection against the authoritative id list.
 * Hydration (selection still empty when the list arrives) and deletion
 * (selected id no longer present) both fall back to the first record;
 * an empty list clears the selection instead of pointing at a ghost.
 */
export function resolveSelectionId(
  currentId: string | null | undefined,
  ids: readonly string[],
): string {
  if (currentId && ids.includes(currentId)) return currentId;
  return ids[0] ?? '';
}

/**
 * True when two records differ only in the ignored keys. Used to spot
 * the echo of the user's own save/publish (version/updatedAt bumps)
 * arriving through a snapshot poll, which must be adopted silently
 * rather than reported as a conflicting remote change.
 */
export function recordsEqualIgnoringKeys(
  a: Record<string, unknown> | null | undefined,
  b: Record<string, unknown> | null | undefined,
  ignoredKeys: readonly string[],
): boolean {
  if (!a || !b) return false;
  const ignored = new Set(ignoredKeys);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (ignored.has(key)) continue;
    if (!snapshotJsonEqual(a[key], b[key])) return false;
  }
  return true;
}
