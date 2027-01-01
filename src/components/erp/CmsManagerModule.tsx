'use client';
import { newRecordId } from '../../lib/erpHelpers';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  GripVertical,
  History,
  LayoutTemplate,
  Loader2,
  Package,
  Plus,
  Rocket,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { SafeImage } from '../SafeImage';
import { PublicWebsite } from '../PublicWebsite';
import { EmptyStateCard } from '../ui/EmptyStateCard';
import { ModalDialog } from '../ui/ModalDialog';
import { AdminPageHeader } from '../ui/AdminPrimitives';
import { SlidingTabPill } from '../ui/motion';
import { UnifiedFileUploader, type UploadedAsset } from '../ui/UnifiedFileUploader';
import { assetMetadataFromUrl } from '../../lib/storage/imageUpload';
import { isOwnerRole, normalizeRole } from '../../lib/auth/permissions';
import { DEFAULT_WEBSITE_CONFIG } from '../../lib/seedData';
import { deleteAssetFromR2 } from '../../lib/storage/r2';
import type {
  ContentSection,
  InventoryItem,
  PublicContentItem,
  PublicTopper,
  SchoolClass,
  SchoolSettings,
  UserRole,
  WebsiteConfig,
  WebsiteSectionConfig,
} from '../../types/erp';
import { PremiumNumberInput } from '@/components/ui/FormControls';
import { formatPublishedAt } from '../../lib/dateFormatting';
import {
  mergeAuthoritativeRecord,
  reconcileEditingDraft,
  recordsEqualIgnoringKeys,
  snapshotJsonEqual,
} from '../../lib/snapshotMerge';

interface Props {
  items: PublicContentItem[];
  schoolId: string;
  settings?: SchoolSettings;
  classes?: SchoolClass[];
  inventory?: InventoryItem[];
  userRole?: UserRole;
  toppers?: { overall: PublicTopper | null; byClass: PublicTopper[] };
  studentCount?: number;
  classCount?: number;
  onAddItem: (item: PublicContentItem) => void;
  onUpdateItem: (item: PublicContentItem) => void;
  onUpdateItems: (next: PublicContentItem[]) => void;
  onDeleteItem: (id: string) => void;
  onAddInventory?: (item: InventoryItem) => void;
  onUpdateInventory?: (item: InventoryItem) => void;
  onDeleteInventory?: (id: string) => void;
  onSaveWebsiteDraft?: (draft: WebsiteConfig) => Promise<void> | void;
  onPublishWebsite?: (config: WebsiteConfig, note?: string) => Promise<void> | void;
  onRollbackWebsite?: (version: number) => Promise<void> | void;
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
}

function mergeWithDefaultSections(config?: WebsiteConfig): WebsiteConfig {
  const base = config ?? DEFAULT_WEBSITE_CONFIG;
  const existingIds = new Set(base.sections.map((s) => s.id));
  const mergedSections = [
    ...base.sections.map((s) => ({ ...s })),
    ...DEFAULT_WEBSITE_CONFIG.sections
      .filter((def) => !existingIds.has(def.id))
      .map((def) => ({ ...def })),
  ].sort((a, b) => a.order - b.order);

  return {
    ...DEFAULT_WEBSITE_CONFIG,
    ...base,
    sections: mergedSections.map((s, idx) => ({ ...s, order: idx + 1 })),
  };
}

export const CmsManagerModule: React.FC<Props> = ({
  items,
  schoolId,
  settings,
  classes = [],
  inventory = [],
  userRole = 'owner',
  toppers,
  studentCount,
  classCount,
  onAddItem,
  onUpdateItem,
  onUpdateItems,
  onDeleteItem,
  onAddInventory,
  onUpdateInventory,
  onDeleteInventory,
  onSaveWebsiteDraft,
  onPublishWebsite,
  onRollbackWebsite,
  onAddAudit,
}) => {
  const idPrefix = useId();
  const canUseBuilder = isOwnerRole(userRole) || normalizeRole(userRole) === 'executive';
  const [cmsView, setCmsView] = useState<'builder' | 'items' | 'inventory'>(canUseBuilder ? 'builder' : 'items');
  const [invKind, setInvKind] = useState<InventoryItem['kind']>('book_set');
  const [invSku, setInvSku] = useState('');
  const [invTitle, setInvTitle] = useState('');
  const [invClassTag, setInvClassTag] = useState('All Grades');
  const [invPrice, setInvPrice] = useState('');
  const [invStock, setInvStock] = useState('10');
  const [editingInv, setEditingInv] = useState<InventoryItem | null>(null);
  const [confirmDeleteInvId, setConfirmDeleteInvId] = useState<string | null>(null);

  // Website Builder state. The snapshot poll replaces settings with fresh
  // objects every cycle, so draft sync must compare values, not identity:
  // an unchanged authoritative config must never overwrite unsaved edits.
  const initialDraftRef = useRef<WebsiteConfig | null>(null);
  if (!initialDraftRef.current) {
    initialDraftRef.current = mergeWithDefaultSections(
      settings?.websiteDraft ?? settings?.websiteConfig
    );
  }
  const [draftConfig, setDraftConfig] = useState<WebsiteConfig>(initialDraftRef.current);
  const draftConfigRef = useRef(draftConfig);
  draftConfigRef.current = draftConfig;
  const lastAuthoritativeDraftRef = useRef<WebsiteConfig>(initialDraftRef.current);
  const ownBuilderSyncRef = useRef(false);
  const [builderStaleNotice, setBuilderStaleNotice] = useState<string | null>(null);
  const [expandedSectionId, setExpandedSectionId] = useState<string | null>('hero');
  const [draggedSectionId, setDraggedSectionId] = useState<string | null>(null);
  const [publishNote, setPublishNote] = useState('');
  const [builderAction, setBuilderAction] = useState<'draft' | 'publish' | 'rollback' | null>(null);
  const [builderMsg, setBuilderMsg] = useState<{ tone: 'ok' | 'err'; text: string; seq?: number } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Reconcile the builder draft with authoritative settings changes
  // (hydration, another session's draft/publish, own save echo, rollback).
  // Clean drafts adopt the incoming config; dirty drafts keep the fields
  // the user edited (top-level three-way merge) and surface a notice
  // instead of silently losing typing on the next poll.
  useEffect(() => {
    const incoming = mergeWithDefaultSections(
      settings?.websiteDraft ?? settings?.websiteConfig
    );
    const lastAuthoritative = lastAuthoritativeDraftRef.current;
    if (snapshotJsonEqual(incoming, lastAuthoritative)) return;
    const draft = draftConfigRef.current;
    const adopt =
      ownBuilderSyncRef.current ||
      snapshotJsonEqual(draft, lastAuthoritative) ||
      // Echo of this user's own save/publish: only version/timestamps moved.
      recordsEqualIgnoringKeys(
        draft as unknown as Record<string, unknown>,
        incoming as unknown as Record<string, unknown>,
        ['version', 'updatedAt', 'updatedBy']
      );
    ownBuilderSyncRef.current = false;
    lastAuthoritativeDraftRef.current = incoming;
    if (adopt) {
      setDraftConfig(incoming);
      setBuilderStaleNotice(null);
      return;
    }
    setDraftConfig(
      mergeAuthoritativeRecord(
        lastAuthoritative as unknown as Record<string, unknown>,
        draft as unknown as Record<string, unknown>,
        incoming as unknown as Record<string, unknown>
      ) as unknown as WebsiteConfig
    );
    setBuilderStaleNotice(
      'The website configuration was updated in another session. Your unsaved builder edits are kept here; saving or publishing will overwrite that update.'
    );
  }, [settings?.websiteConfig, settings?.websiteDraft]);

  // CMS Content Items state
  const [section, setSection] = useState<ContentSection>('notice');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [category, setCategory] = useState('Academics');
  const [uploadedAsset, setUploadedAsset] = useState<UploadedAsset | null>(null);
  const [galleryAssets, setGalleryAssets] = useState<UploadedAsset[]>([]);
  const [consentVerified, setConsentVerified] = useState(true);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string; seq?: number } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [editing, setEditing] = useState<PublicContentItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingStaleNotice, setEditingStaleNotice] = useState<string | null>(null);
  const [editingInvStaleNotice, setEditingInvStaleNotice] = useState<string | null>(null);
  const [inventoryNotice, setInventoryNotice] = useState<string | null>(null);
  const editingBaseRef = useRef<{
    id: string;
    baseAuthoritativeJson: string;
    baseDraftJson: string;
    warnedJson?: string;
  } | null>(null);
  const editingInvBaseRef = useRef<{
    id: string;
    baseAuthoritativeJson: string;
    baseDraftJson: string;
    warnedJson?: string;
  } | null>(null);

  const openEditing = (item: PublicContentItem) => {
    editingBaseRef.current = {
      id: item.id,
      baseAuthoritativeJson: JSON.stringify(item),
      baseDraftJson: JSON.stringify(item),
    };
    setEditingStaleNotice(null);
    setEditing({ ...item });
  };
  const closeEditing = () => {
    editingBaseRef.current = null;
    setEditingStaleNotice(null);
    setEditing(null);
  };
  const openEditingInv = (item: InventoryItem) => {
    editingInvBaseRef.current = {
      id: item.id,
      baseAuthoritativeJson: JSON.stringify(item),
      baseDraftJson: JSON.stringify(item),
    };
    setEditingInvStaleNotice(null);
    setEditingInv({ ...item });
  };
  const closeEditingInv = () => {
    editingInvBaseRef.current = null;
    setEditingInvStaleNotice(null);
    setEditingInv(null);
  };

  // Snapshot polls must not leave an edit dialog pointing at a record
  // another session deleted (saving would resurrect it) or silently
  // overwrite a dirty draft with a newer authoritative copy.
  useEffect(() => {
    const base = editingBaseRef.current;
    if (!editing || !base || base.id !== editing.id) return;
    const authoritative = items.find((i) => i.id === editing.id) ?? null;
    const action = reconcileEditingDraft({
      authoritative,
      draft: editing,
      baseAuthoritativeJson: base.baseAuthoritativeJson,
      baseDraftJson: base.baseDraftJson,
    });
    if (action === 'close-deleted') {
      closeEditing();
      setMsg({
        tone: 'err',
        text: 'This entry was removed in another session, so the edit dialog was closed.',
      });
    } else if (action === 'refresh' && authoritative) {
      openEditing(authoritative);
    } else if (action === 'keep-dirty-changed' && authoritative) {
      if (base.warnedJson !== JSON.stringify(authoritative)) {
        base.warnedJson = JSON.stringify(authoritative);
        setEditingStaleNotice(
          'This entry was updated in another session. Your unsaved edits are kept here; saving will overwrite that update.'
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, editing]);

  useEffect(() => {
    const base = editingInvBaseRef.current;
    if (!editingInv || !base || base.id !== editingInv.id) return;
    const authoritative = inventory.find((i) => i.id === editingInv.id) ?? null;
    const action = reconcileEditingDraft({
      authoritative,
      draft: editingInv,
      baseAuthoritativeJson: base.baseAuthoritativeJson,
      baseDraftJson: base.baseDraftJson,
    });
    if (action === 'close-deleted') {
      closeEditingInv();
      setInventoryNotice(
        'This inventory item was removed in another session, so the edit dialog was closed.'
      );
    } else if (action === 'refresh' && authoritative) {
      openEditingInv(authoritative);
    } else if (action === 'keep-dirty-changed' && authoritative) {
      if (base.warnedJson !== JSON.stringify(authoritative)) {
        base.warnedJson = JSON.stringify(authoritative);
        setEditingInvStaleNotice(
          'This inventory item was updated in another session. Your unsaved edits are kept here; saving will overwrite that update.'
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inventory, editingInv]);

  // A pending delete confirmation for a record another session removed
  // must not linger (or fire) after the snapshot update.
  useEffect(() => {
    if (confirmDeleteId && !items.some((i) => i.id === confirmDeleteId)) {
      setConfirmDeleteId(null);
    }
    if (confirmDeleteInvId && !inventory.some((i) => i.id === confirmDeleteInvId)) {
      setConfirmDeleteInvId(null);
    }
  }, [items, inventory, confirmDeleteId, confirmDeleteInvId]);

  const filtered = useMemo(
    () =>
      items
        .filter((i) => i.section === section)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [items, section]
  );

  const sortedSections = useMemo(
    () => draftConfig.sections.toSorted((a, b) => a.order - b.order),
    [draftConfig.sections]
  );

  const updateSectionField = (
    sectionId: WebsiteSectionConfig['id'],
    patch: Partial<WebsiteSectionConfig>
  ) => {
    setDraftConfig((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === sectionId ? { ...s, ...patch } : s)),
    }));
  };

  const reorderSections = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const list = [...sortedSections];
    const fromIdx = list.findIndex((s) => s.id === fromId);
    const toIdx = list.findIndex((s) => s.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    const reindexed = list.map((s, idx) => ({ ...s, order: idx + 1 }));
    setDraftConfig((prev) => ({ ...prev, sections: reindexed }));
  };

  const moveSectionByStep = (sectionId: string, dir: -1 | 1) => {
    const list = [...sortedSections];
    const idx = list.findIndex((s) => s.id === sectionId);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
    const [moved] = list.splice(idx, 1);
    list.splice(swapIdx, 0, moved);
    setDraftConfig((prev) => ({
      ...prev,
      sections: list.map((s, i) => ({ ...s, order: i + 1 })),
    }));
  };

  const handleSaveDraft = async () => {
    if (!onSaveWebsiteDraft || builderAction) return;
    setBuilderAction('draft');
    setBuilderMsg(null);
    try {
      const nextDraft: WebsiteConfig = {
        ...draftConfig,
        updatedAt: new Date().toISOString(),
      };
      await onSaveWebsiteDraft(nextDraft);
      setBuilderMsg((prev) => ({
        tone: 'ok',
        text: 'Draft saved. Use "Preview Live Website" to verify before publishing.',
        seq: (prev?.seq ?? 0) + 1,
      }));
    } catch (err) {
      setBuilderMsg((prev) => ({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save website draft.',
        seq: (prev?.seq ?? 0) + 1,
      }));
    } finally {
      setBuilderAction(null);
    }
  };

  const handlePublish = async () => {
    if (!onPublishWebsite || builderAction) return;
    setBuilderAction('publish');
    setBuilderMsg(null);
    try {
      await onPublishWebsite(draftConfig, publishNote.trim() || undefined);
      setPublishNote('');
      setBuilderMsg((prev) => ({
        tone: 'ok',
        text: 'Published changes to the live website and saved a rollback snapshot.',
        seq: (prev?.seq ?? 0) + 1,
      }));
    } catch (err) {
      setBuilderMsg((prev) => ({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to publish website changes.',
        seq: (prev?.seq ?? 0) + 1,
      }));
    } finally {
      setBuilderAction(null);
    }
  };

  const handleRollback = async (version: number) => {
    if (!onRollbackWebsite || builderAction) return;
    setBuilderAction('rollback');
    setBuilderMsg(null);
    // The restored config is authoritative for this user too: adopt it
    // wholesale instead of three-way merging the dirty draft over it.
    ownBuilderSyncRef.current = true;
    try {
      await onRollbackWebsite(version);
      window.setTimeout(() => {
        ownBuilderSyncRef.current = false;
      }, 3000);
      setBuilderMsg((prev) => ({
        tone: 'ok',
        text: `Restored website layout to version v${version}.`,
        seq: (prev?.seq ?? 0) + 1,
      }));
    } catch (err) {
      ownBuilderSyncRef.current = false;
      setBuilderMsg((prev) => ({
        tone: 'err',
        text: err instanceof Error ? err.message : `Failed to restore version v${version}.`,
        seq: (prev?.seq ?? 0) + 1,
      }));
    } finally {
      setBuilderAction(null);
    }
  };

  const folderForContentSection = (sec: ContentSection) =>
    sec === 'banner' ? 'banners' : sec === 'catalog' ? 'catalog' : 'gallery';

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    // Campus Gallery is image-only: one record per uploaded photo, no
    // heading/title/description/category input. Notices keep their fields.
    if (section === 'gallery') {
      const assets = galleryAssets.filter((a) => a.key || (a.url && !a.url.startsWith('blob:')));
      if (assets.length === 0) {
        setMsg({ tone: 'err', text: 'Choose at least one photo to add to the gallery.' });
        return;
      }
      setIsSubmitting(true);
      setMsg(null);
      try {
        const baseOrder = filtered.reduce((max, i) => Math.max(max, i.sortOrder || 0), 0);
        assets.forEach((asset, idx) => {
          // Deterministic id from the storage key: retrying the same upload
          // upserts the same gallery record instead of duplicating the photo.
          const keySource = asset.key || asset.url;
          let hash = 0;
          for (let i = 0; i < keySource.length; i += 1) {
            hash = (Math.imul(31, hash) + keySource.charCodeAt(i)) | 0;
          }
          const item: PublicContentItem = {
            id: keySource ? `cnt_gallery_${(hash >>> 0).toString(36)}_${keySource.length}` : newRecordId('cnt'),
            schoolId,
            section: 'gallery',
            title: '',
            subtitle: '',
            category: '',
            mediaUrl: asset.url.startsWith('blob:') ? '' : asset.url,
            r2Key: asset.key || undefined,
            visible: true,
            sortOrder: baseOrder + idx + 1,
            consentVerified,
            updatedAt: new Date().toISOString().slice(0, 10),
          };
          onAddItem(item);
          onAddAudit('CMS_ADD_CONTENT', 'public_content', item.id, 'Added gallery photo');
        });
        setGalleryAssets([]);
        setMsg({
          tone: 'ok',
          text: `${assets.length} photo${assets.length === 1 ? '' : 's'} added to the Campus Gallery.`,
        });
      } catch (err) {
        setMsg({
          tone: 'err',
          text: err instanceof Error ? err.message : 'Unable to add gallery photos.',
        });
      } finally {
        setIsSubmitting(false);
      }
      return;
    }
    if (!title.trim()) return;
    setIsSubmitting(true);
    setMsg(null);
    try {
      const rawUrl = uploadedAsset?.url || '';
      const mediaUrl = rawUrl.startsWith('blob:') ? '' : rawUrl;
      const r2Key = uploadedAsset?.key;

      const newItem: PublicContentItem = {
        id: newRecordId('cnt'),
        schoolId,
        section,
        title: title.trim(),
        subtitle: subtitle.trim(),
        category: category.trim() || 'General',
        mediaUrl,
        r2Key,
        visible: true,
        sortOrder: filtered.length + 1,
        consentVerified: true,
        updatedAt: new Date().toISOString().slice(0, 10),
      };

      onAddItem(newItem);
      onAddAudit('CMS_ADD_CONTENT', 'public_content', newItem.id, `Added ${section}: ${newItem.title}`);
      setMsg((prev) => ({
        tone: 'ok',
        text: r2Key
          ? `Published "${newItem.title}" with attached media.`
          : `Published "${newItem.title}" to ${section}.`,
        seq: (prev?.seq ?? 0) + 1,
      }));
      setTitle('');
      setSubtitle('');
      setUploadedAsset(null);
    } catch (err) {
      setMsg((prev) => ({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to publish entry.',
        seq: (prev?.seq ?? 0) + 1,
      }));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editing || isSavingEdit) return;
    if (!items.some((i) => i.id === editing.id)) {
      closeEditing();
      setMsg({
        tone: 'err',
        text: 'This entry was removed in another session, so it was not saved again.',
      });
      return;
    }
    if (editing.section !== 'gallery' && !editing.title.trim()) return;
    setIsSavingEdit(true);
    setMsg(null);
    try {
      const rawUrl = typeof editing.mediaUrl === 'string' ? editing.mediaUrl.trim() : '';
      const sanitizedMediaUrl = rawUrl.startsWith('blob:') ? '' : rawUrl;
      const next = { ...editing, mediaUrl: sanitizedMediaUrl, updatedAt: new Date().toISOString().slice(0, 10) };
      onUpdateItem(next);
      onAddAudit('CMS_UPDATE_CONTENT', 'public_content', next.id, `Updated ${next.section}: ${next.title}`);
      setMsg((prev) => ({ tone: 'ok', text: `Saved changes to "${next.title}".`, seq: (prev?.seq ?? 0) + 1 }));
      closeEditing();
    } catch (err) {
      setMsg((prev) => ({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to save changes.',
        seq: (prev?.seq ?? 0) + 1,
      }));
    } finally {
      setIsSavingEdit(false);
    }
  };

  const toggleVisibility = (item: PublicContentItem) => {
    const next = { ...item, visible: !item.visible, updatedAt: new Date().toISOString().slice(0, 10) };
    onUpdateItem(next);
    onAddAudit('CMS_TOGGLE_VISIBILITY', 'public_content', item.id, `Set visible=${next.visible}`);
  };

  const duplicateItem = (item: PublicContentItem) => {
    const copy: PublicContentItem = {
      ...item,
      id: newRecordId('cnt'),
      title: `${item.title} (Copy)`,
      sortOrder: filtered.length + 1,
      r2Key: undefined,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    onAddItem(copy);
    onAddAudit('CMS_DUPLICATE_CONTENT', 'public_content', copy.id, `Duplicated ${item.section}: ${item.title}`);
    setMsg((prev) => ({ tone: 'ok', text: `Duplicated "${item.title}".`, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleDeleteWithCleanup = async (item: PublicContentItem) => {
    setDeletingId(item.id);
    try {
      if (item.r2Key) {
        try {
          await deleteAssetFromR2(item.r2Key);
        } catch {
          // Allow deleting CMS record even if R2 object is a demo seed key or storage is local
        }
      }
      onDeleteItem(item.id);
      onAddAudit('CMS_DELETE_CONTENT', 'public_content', item.id, `Deleted ${item.section}: ${item.title}`);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const reorder = (id: string, dir: -1 | 1) => {
    const idx = filtered.findIndex((i) => i.id === id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= filtered.length) return;
    const copy = [...filtered];
    const tmp = copy[idx].sortOrder;
    copy[idx] = { ...copy[idx], sortOrder: copy[swapIdx].sortOrder };
    copy[swapIdx] = { ...copy[swapIdx], sortOrder: tmp };
    const map = new Map(copy.map((c) => [c.id, c]));
    onUpdateItems(items.map((it) => map.get(it.id) || it));
  };

  const historyList = settings?.websiteHistory ?? [];
  const hasUnsavedDraft = Boolean(settings?.websiteDraft);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={LayoutTemplate}
        title="Public Website Builder & CMS"
        subtitle="Reorder and style website sections, preview drafts, publish versioned snapshots, and manage banners, catalog, gallery, and notices."
        actions={
          <SlidingTabPill<'builder' | 'items' | 'inventory'>
            items={[
              ...(canUseBuilder
                ? [
                    {
                      value: 'builder' as const,
                      label: 'Website Builder',
                      icon: <LayoutTemplate className="h-3.5 w-3.5" aria-hidden="true" />,
                    },
                  ]
                : []),
              {
                value: 'items' as const,
                label: `CMS Items (${items.length})`,
              },
              ...((settings?.websiteConfig?.inventoryEnabled || draftConfig.inventoryEnabled)
                ? [
                    {
                      value: 'inventory' as const,
                      label: `Inventory (${inventory.length})`,
                      icon: <Package className="h-3.5 w-3.5" aria-hidden="true" />,
                    },
                  ]
                : []),
            ]}
            value={cmsView}
            onChange={setCmsView}
            ariaLabel="CMS view switcher"
            size="sm"
            className="border border-slate-200/90 bg-slate-100/90"
            activeTabClassName="text-white"
            inactiveTabClassName="text-slate-600 hover:text-[#0F2942]"
            pillClassName="bg-[#0F2942] shadow-sm"
          />
        }
      />

      {cmsView === 'builder' && canUseBuilder && (
        <div className="space-y-6">
          {/* Action Toolbar */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#0F2942]">
                    Live Version: v{settings?.websiteConfig?.version ?? draftConfig.version}
                  </h3>
                  {hasUnsavedDraft && (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                      Draft Pending Publish
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Drag sections to reorder, toggle visibility, save a draft to preview, or publish directly to go live.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#0F2942] hover:bg-slate-50 cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Preview Live Website
                </button>
                <button
                  type="button"
                  disabled={!onSaveWebsiteDraft || builderAction !== null}
                  onClick={() => void handleSaveDraft()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#0F2942] bg-white px-3 py-2 text-xs font-medium text-[#0F2942] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  {builderAction === 'draft' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Save Draft
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              <input
                type="text"
                aria-label="Optional release note"
                value={publishNote}
                onChange={(e) => setPublishNote(e.target.value)}
                placeholder="Optional release note (e.g., Added admissions CTA & updated notice order)..."
                className="flex-1 min-w-[220px] min-h-[40px] rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={!onPublishWebsite || builderAction !== null}
                onClick={() => void handlePublish()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
              >
                {builderAction === 'publish' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Rocket className="h-3.5 w-3.5" aria-hidden="true" />}
                Publish Changes
              </button>
            </div>

            {builderStaleNotice && (
              <p
                role="status"
                aria-live="polite"
                className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800"
              >
                {builderStaleNotice}
              </p>
            )}
            {builderMsg && (
              <p
                key={`${builderMsg.tone}-${builderMsg.seq ?? builderMsg.text}`}
                role={builderMsg.tone === 'err' ? 'alert' : 'status'}
                aria-live="polite"
                className={`rounded-md border px-3 py-2 text-xs font-medium ${
                  builderMsg.tone === 'err'
                    ? 'anim-shake-error border-rose-200 bg-rose-50 text-rose-700'
                    : 'anim-pulse-confirm border-emerald-200 bg-emerald-50 text-emerald-700'
                }`}
              >
                {builderMsg.text}
              </p>
            )}
          </div>

          {/* Optional business modules (builder-controlled) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <label className="flex cursor-pointer items-start justify-between gap-4">
              <span>
                <span className="block text-sm font-semibold text-[#0F2942]">Inventory module</span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  Off by default. Turn on only if this business needs inventory: the Inventory tab
                  appears here and in the Android app after publishing. Existing inventory records
                  are kept either way.
                </span>
              </span>
              <input
                type="checkbox"
                aria-label="Enable inventory module"
                checked={Boolean(draftConfig.inventoryEnabled)}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, inventoryEnabled: e.target.checked }))
                }
                className="mt-1 h-5 w-5 shrink-0 accent-[#0F2942]"
              />
            </label>
          </div>

          {/* Site-Wide NFC Strip & Footer Copy */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#0F2942]">Site-Wide Highlights, Theme Colors &amp; Footer</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <div>
                <label htmlFor="cms-nfc-label" className="block font-medium text-slate-600">NFC Highlight Label</label>
                <input
                  id="cms-nfc-label"
                  value={draftConfig.nfcLabel || ''}
                  onChange={(e) => setDraftConfig((prev) => ({ ...prev, nfcLabel: e.target.value }))}
                  placeholder="Attendance System"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="cms-nfc-title" className="block font-medium text-slate-600">NFC Highlight Value</label>
                <input
                  id="cms-nfc-title"
                  value={draftConfig.nfcTitle || ''}
                  onChange={(e) => setDraftConfig((prev) => ({ ...prev, nfcTitle: e.target.value }))}
                  placeholder="13.56 MHz"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="cms-nfc-subtitle" className="block font-medium text-slate-600">NFC Highlight Subtitle</label>
                <input
                  id="cms-nfc-subtitle"
                  value={draftConfig.nfcSubtitle || ''}
                  onChange={(e) => setDraftConfig((prev) => ({ ...prev, nfcSubtitle: e.target.value }))}
                  placeholder="NTAG213 tap confirmation < 2s"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="cms-footer-text" className="block font-medium text-slate-600">Footer Tagline / Attribution</label>
                <input
                  id="cms-footer-text"
                  value={draftConfig.footerText || ''}
                  onChange={(e) => setDraftConfig((prev) => ({ ...prev, footerText: e.target.value }))}
                  placeholder="Official School Portal"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="cms-primary-color" className="block font-medium text-slate-600">Primary Color</label>
                  <input
                    id="cms-primary-color"
                    type="color"
                    value={draftConfig.primaryColor || '#0F2942'}
                    onChange={(e) => setDraftConfig((prev) => ({ ...prev, primaryColor: e.target.value }))}
                    className="mt-1 h-8 w-full cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                  />
                </div>
                <div>
                  <label htmlFor="cms-accent-color" className="block font-medium text-slate-600">Accent Color</label>
                  <input
                    id="cms-accent-color"
                    type="color"
                    value={draftConfig.accentColor || '#C99A32'}
                    onChange={(e) => setDraftConfig((prev) => ({ ...prev, accentColor: e.target.value }))}
                    className="mt-1 h-8 w-full cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Drag-and-Drop Section List */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F2942]">
                Page Sections ({sortedSections.filter((s) => s.enabled).length}/{sortedSections.length} Enabled)
              </h3>
              <span className="text-[11px] text-slate-500">Drag rows or use arrows to reorder</span>
            </div>

            <div className="space-y-2.5">
              {sortedSections.map((sec, idx) => {
                const isExpanded = expandedSectionId === sec.id;
                const isDragged = draggedSectionId === sec.id;
                return (
                  <div
                    key={sec.id}
                    draggable
                    onDragStart={() => setDraggedSectionId(sec.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedSectionId) reorderSections(draggedSectionId, sec.id);
                      setDraggedSectionId(null);
                    }}
                    onDragEnd={() => setDraggedSectionId(null)}
                    className={`rounded-lg border transition-colors ${
                      isDragged
                        ? 'border-[#0F2942] bg-[#0F2942]/5 opacity-80'
                        : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <GripVertical className="h-4 w-4 text-slate-400 cursor-grab shrink-0" aria-hidden="true" />
                        <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                          #{idx + 1}
                        </span>
                        <span className="truncate text-xs font-semibold text-[#0F2942]">{sec.label}</span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveSectionByStep(sec.id, -1)}
                          disabled={idx === 0}
                          aria-label={`Move ${sec.label} up`}
                          className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSectionByStep(sec.id, 1)}
                          disabled={idx === sortedSections.length - 1}
                          aria-label={`Move ${sec.label} down`}
                          className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSectionField(sec.id, { enabled: !sec.enabled })}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                            sec.enabled
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-slate-300 bg-white text-slate-500'
                          }`}
                        >
                          {sec.enabled ? <Eye className="h-3 w-3" aria-hidden="true" /> : <EyeOff className="h-3 w-3" aria-hidden="true" />}
                          {sec.enabled ? 'Enabled' : 'Hidden'}
                        </button>
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => setExpandedSectionId(isExpanded ? null : sec.id)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          {isExpanded ? 'Close' : 'Customize'}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="anim-origin-pop [--origin-x:50%] [--origin-y:0%] grid grid-cols-1 gap-3 border-t border-slate-200 bg-white p-4 sm:grid-cols-2 text-xs">
                        <div>
                          <label htmlFor={`${idPrefix}-${sec.id}-heading`} className="block font-medium text-slate-600">Heading</label>
                          <input
                            id={`${idPrefix}-${sec.id}-heading`}
                            value={sec.heading || ''}
                            onChange={(e) => updateSectionField(sec.id, { heading: e.target.value })}
                            className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                          />
                        </div>
                        <div>
                          <label htmlFor={`${idPrefix}-${sec.id}-badge`} className="block font-medium text-slate-600">Badge Text</label>
                          <input
                            id={`${idPrefix}-${sec.id}-badge`}
                            value={sec.badgeText || ''}
                            onChange={(e) => updateSectionField(sec.id, { badgeText: e.target.value })}
                            placeholder="Optional top badge"
                            className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor={`${idPrefix}-${sec.id}-subheading`} className="block font-medium text-slate-600">Subheading / Description</label>
                          <textarea
                            id={`${idPrefix}-${sec.id}-subheading`}
                            rows={2}
                            value={sec.subheading || ''}
                            onChange={(e) => updateSectionField(sec.id, { subheading: e.target.value })}
                            className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                          />
                        </div>
                        <div>
                          <label htmlFor={`${idPrefix}-${sec.id}-cta1`} className="block font-medium text-slate-600">Primary CTA Label</label>
                          <input
                            id={`${idPrefix}-${sec.id}-cta1`}
                            value={sec.primaryCtaLabel || ''}
                            onChange={(e) => updateSectionField(sec.id, { primaryCtaLabel: e.target.value })}
                            placeholder="e.g., Apply for Admission"
                            className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                          />
                        </div>
                        <div>
                          <label htmlFor={`${idPrefix}-${sec.id}-cta2`} className="block font-medium text-slate-600">Secondary CTA Label</label>
                          <input
                            id={`${idPrefix}-${sec.id}-cta2`}
                            value={sec.secondaryCtaLabel || ''}
                            onChange={(e) => updateSectionField(sec.id, { secondaryCtaLabel: e.target.value })}
                            placeholder="e.g., Open ERP Portal"
                            className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                          />
                        </div>
                        <div>
                          <label htmlFor={`${idPrefix}-${sec.id}-bg`} className="block font-medium text-slate-600">Background Tone</label>
                          <select
                            id={`${idPrefix}-${sec.id}-bg`}
                            value={sec.backgroundTone || 'light'}
                            onChange={(e) =>
                              updateSectionField(sec.id, {
                                backgroundTone: e.target.value as WebsiteSectionConfig['backgroundTone'],
                              })
                            }
                            className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                          >
                            <option value="light">Light (Default)</option>
                            <option value="slate">Slate Tint</option>
                            <option value="navy">Deep Navy</option>
                            <option value="warm">Warm Cream</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor={`${idPrefix}-${sec.id}-accent-hex`} className="block font-medium text-slate-600">Section Accent Color</label>
                          <div className="mt-1 flex items-center gap-2">
                            <input
                              type="color"
                              aria-label={`${sec.label} accent color picker`}
                              value={sec.accentColor || '#C99A32'}
                              onChange={(e) => updateSectionField(sec.id, { accentColor: e.target.value })}
                              className="h-8 w-12 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                            />
                            <input
                              id={`${idPrefix}-${sec.id}-accent-hex`}
                              aria-label={`${sec.label} accent hex color`}
                              value={sec.accentColor || ''}
                              onChange={(e) => updateSectionField(sec.id, { accentColor: e.target.value })}
                              placeholder="#C99A32"
                              className="flex-1 rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Version History & Rollback */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#0F2942]" />
              <h3 className="text-sm font-semibold text-[#0F2942]">Version History &amp; Rollback</h3>
            </div>
            {historyList.length === 0 ? (
              <EmptyStateCard
                compact
                icon={History}
                title="No published snapshots yet"
                subtitle='Click "Publish Changes" above to create your first versioned rollback snapshot.'
              />
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {historyList.map((entry) => (
                  <div key={entry.version} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div>
                      <p className="font-semibold text-slate-900">
                        <span className="font-mono text-[#0F2942]">v{entry.version}</span>
                        {entry.note ? ` · ${entry.note}` : ''}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Published {formatPublishedAt(entry.publishedAt)} by {entry.publishedBy}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!onRollbackWebsite || builderAction !== null}
                      onClick={() => void handleRollback(entry.version)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#0F2942] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Restore Version
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {cmsView === 'items' && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 w-fit">
            {(['banner', 'catalog', 'gallery', 'notice'] as ContentSection[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setSection(tab);
                  setUploadedAsset(null);
                  setGalleryAssets([]);
                }}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                  section === tab ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <form onSubmit={handleAdd} className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#0F2942]">
              {section === 'gallery' ? 'Add Campus Gallery photos' : `Add new ${section} entry`}
            </h3>
            {section === 'gallery' && (
              <p className="text-xs text-slate-500">
                Select one or many photos. No title or description needed; they appear on the
                website and in the app in the order shown below.
              </p>
            )}
            {section !== 'gallery' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                aria-label="Entry headline or title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Headline / title"
                className="sm:col-span-2 rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                aria-label="Entry category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Category (e.g., Facilities)"
                className="rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            )}
            {section !== 'gallery' && (
            <textarea
              aria-label="Entry description or notice text"
              rows={2}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Description or notice text..."
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
            )}
            <UnifiedFileUploader
              folder={folderForContentSection(section)}
              schoolId={schoolId}
              cropPreset={section === 'banner' ? 'banner' : 'gallery'}
              enableCrop={section !== 'gallery'}
              multiple={section === 'gallery'}
              allowCamera
              deleteRemoteOnRemove
              accept={section === 'gallery' ? 'image/jpeg,image/png,image/webp,image/gif,image/bmp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif' : 'image/jpeg,image/png,image/webp,image/gif,image/bmp,image/heic,image/heif,image/svg+xml,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.svg'}
              schoolLogoUrl={settings?.schoolLogoUrl}
              schoolName={settings?.schoolName}
              label={section === 'gallery' ? 'Upload gallery photos' : `Upload ${section} image (Optional)`}
              hint={
                section === 'gallery'
                  ? 'Select multiple JPEG, PNG or WebP photos at once'
                  : section === 'banner'
                    ? '16:9 widescreen crop recommended'
                    : '4:3 crop recommended'
              }
              value={section === 'gallery' ? galleryAssets : uploadedAsset}
              onUploaded={(asset) => {
                if (section === 'gallery') {
                  const list = Array.isArray(asset) ? asset : [asset];
                  setGalleryAssets(
                    list.map((a) => ({ ...a, url: a.url.startsWith('blob:') ? '' : a.url }))
                  );
                  return;
                }
                const single = Array.isArray(asset) ? asset[0] : asset;
                if (!single) {
                  setUploadedAsset(null);
                  return;
                }
                const sanitizedUrl = single.url.startsWith('blob:') ? '' : single.url;
                setUploadedAsset({ ...single, url: sanitizedUrl });
              }}
              onRemove={(asset) => {
                if (section === 'gallery') {
                  setGalleryAssets((prev) => prev.filter((a) => a.key !== asset.key));
                } else {
                  setUploadedAsset(null);
                }
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                {section === 'gallery' && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentVerified}
                      onChange={(e) => setConsentVerified(e.target.checked)}
                    />
                    Parental consent verified
                  </label>
                )}
              </div>
              <button
                type="submit"
                disabled={isSubmitting || (section === 'gallery' && galleryAssets.length === 0)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
              >
                {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                {isSubmitting
                  ? 'Publishing...'
                  : section === 'gallery'
                    ? `Add ${galleryAssets.length || ''} Photo${galleryAssets.length === 1 ? '' : 's'}`.trim()
                    : 'Publish Entry'}
              </button>
            </div>
            {msg && (
              <p
                key={`${msg.tone}-${msg.seq ?? msg.text}`}
                role={msg.tone === 'err' ? 'alert' : 'status'}
                aria-live="polite"
                className={`rounded-md border px-3 py-2 text-xs font-medium ${
                  msg.tone === 'err'
                    ? 'anim-shake-error border-rose-200 bg-rose-50 text-rose-700'
                    : 'anim-pulse-confirm border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {msg.text}
              </p>
            )}
          </form>

          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {filtered.map((item, idx) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {(item.mediaUrl || item.r2Key) && (
                    <div className="h-12 w-16 shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-100">
                      <SafeImage
                        src={item.mediaUrl}
                        r2Key={item.r2Key}
                        alt={item.title}
                        className="h-full w-full object-cover"
                        fallbackLabel={item.title}
                        schoolLogoUrl={settings?.schoolLogoUrl}
                        schoolName={settings?.schoolName}
                      />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500">
                      #{idx + 1} · {item.category} · {item.visible ? 'Visible' : 'Hidden'}
                      {item.section === 'gallery' ? (item.consentVerified ? ' · Consent OK' : ' · Consent Pending') : ''}
                      {item.r2Key ? ' · Media attached' : ''}
                    </p>
                    <p className="mt-0.5 truncate text-sm font-semibold text-[#0F2942]">
                      {item.title || (item.section === 'gallery' ? `Photo ${idx + 1}` : '')}
                    </p>
                    {item.subtitle && (
                      <p className="mt-0.5 truncate text-xs text-slate-600">{item.subtitle}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => reorder(item.id, -1)}
                    disabled={idx === 0}
                    className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                    aria-label={`Move ${item.title} up`}
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => reorder(item.id, 1)}
                    disabled={idx === filtered.length - 1}
                    className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                    aria-label={`Move ${item.title} down`}
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleVisibility(item)}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                      item.visible
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                    aria-label={`Toggle visibility for ${item.title}`}
                  >
                    {item.visible ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicateItem(item)}
                    className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                    aria-label={`Duplicate ${item.title}`}
                    title="Duplicate Item"
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditing(item)}
                    className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                    aria-label={`Edit ${item.title}`}
                  >
                    <Edit3 className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {confirmDeleteId === item.id ? (
                    <span className="inline-flex items-center gap-1 pl-1">
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void handleDeleteWithCleanup(item)}
                        className="rounded bg-rose-700 px-2 py-0.5 text-[11px] text-white disabled:opacity-50 cursor-pointer"
                      >
                        {deletingId === item.id ? '...' : 'Del'}
                      </button>
                      <button type="button" onClick={() => setConfirmDeleteId(null)} className="text-[11px] text-slate-500 cursor-pointer">
                        No
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      aria-label={`Delete ${item.title}`}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {filtered.length === 0 && (
              <div className="p-4">
                <EmptyStateCard
                  compact
                  icon={LayoutTemplate}
                  title={`No ${section} entries yet`}
                  subtitle={`Publish your first ${section} item using the form above and it will appear on your live site.`}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {cmsView === 'inventory' && (settings?.websiteConfig?.inventoryEnabled || draftConfig.inventoryEnabled) && (
        <div className="space-y-4">
          {inventoryNotice && (
            <p
              role="status"
              aria-live="polite"
              className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800"
            >
              {inventoryNotice}
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!onAddInventory || !invTitle.trim() || !invSku.trim()) return;
              const rec: InventoryItem = {
                id: newRecordId('inv'),
                schoolId,
                kind: invKind,
                sku: invSku.trim().toUpperCase(),
                title: invTitle.trim(),
                classTag: invClassTag.trim() || 'All Grades',
                price: Math.max(0, Number(invPrice || 0)),
                stock: Math.max(0, Math.floor(Number(invStock || 0))),
              };
              onAddInventory(rec);
              onAddAudit('ADD_INVENTORY', 'inventory', rec.sku, `Added ${rec.title} (qty: ${rec.stock})`);
              setInvSku('');
              setInvTitle('');
              setInvClassTag('All Grades');
              setInvPrice('');
              setInvStock('10');
            }}
            className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs"
          >
            <div>
              <h3 className="text-sm font-semibold text-[#0F2942]">Website Builder · Inventory Manager</h3>
              <p className="text-[11px] text-slate-500">
                Add only the items your school offers and control exact stock quantities. Nothing is pre-filled.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
              <select
                aria-label="Item category"
                value={invKind}
                onChange={(e) => setInvKind(e.target.value as InventoryItem['kind'])}
                className="rounded border border-slate-300 bg-white px-2.5 py-2"
              >
                <option value="book_set">Book Set</option>
                <option value="book">Book</option>
                <option value="stationery">Stationery</option>
                <option value="uniform">Uniform</option>
                <option value="library_book">Library Book</option>
                <option value="asset">Lab / Asset</option>
              </select>
              <input
                aria-label="Item SKU"
                required
                value={invSku}
                onChange={(e) => setInvSku(e.target.value)}
                placeholder="SKU (e.g. BK-01)"
                className="rounded border border-slate-300 px-2.5 py-2 font-mono"
              />
              <input
                aria-label="Item title"
                required
                value={invTitle}
                onChange={(e) => setInvTitle(e.target.value)}
                placeholder="Item title *"
                className="rounded border border-slate-300 px-2.5 py-2 lg:col-span-2"
              />
              <input
                aria-label="Class or grade tag"
                value={invClassTag}
                onChange={(e) => setInvClassTag(e.target.value)}
                placeholder="Class / Tag"
                className="rounded border border-slate-300 px-2.5 py-2"
              />
              <div className="flex gap-2">
                <PremiumNumberInput
                  aria-label="Item price in rupees"
                  min={0}
                  value={invPrice}
                  onChange={(e) => setInvPrice(e.target.value)}
                  placeholder="Price ₹"
                  className="w-full rounded border border-slate-300 px-2.5 py-2 font-mono"
                />
                <PremiumNumberInput
                  aria-label="Exact quantity"
                  min={0}
                  value={invStock}
                  onChange={(e) => setInvStock(e.target.value)}
                  placeholder="Qty"
                  className="w-20 rounded border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!onAddInventory}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#17395c] disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Inventory Item
              </button>
            </div>
          </form>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#0F2942]">Inventory Items ({inventory.length})</h3>
              </div>
            </div>
            {inventory.length === 0 ? (
              <div className="p-5">
                <EmptyStateCard
                  compact
                  icon={Package}
                  title="No inventory items added"
                  subtitle="Use the form above whenever you want to list books, uniforms, stationery, or assets with exact stock quantities."
                />
              </div>
            ) : (
              <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-medium">SKU</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Item</th>
                      <th scope="col" className="px-4 py-2.5 font-medium text-right">Quantity</th>
                      <th scope="col" className="px-4 py-2.5 font-medium text-right">Price</th>
                      <th scope="col" className="px-4 py-2.5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inventory.map((it) => (
                      <tr key={it.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono text-[11px]">{it.sku}</td>
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-slate-900">{it.title}</p>
                          <p className="text-[11px] capitalize text-slate-500">
                            {it.kind.replace('_', ' ')} · {it.classTag}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <button
                            type="button"
                            aria-label={`Decrease quantity for ${it.title}`}
                            disabled={!onUpdateInventory}
                            onClick={() => onUpdateInventory?.({ ...it, stock: Math.max(0, it.stock - 1) })}
                            className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded px-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                          >
                            −
                          </button>
                          <span className="px-1.5 font-semibold text-slate-900">{it.stock}</span>
                          <button
                            type="button"
                            aria-label={`Increase quantity for ${it.title}`}
                            disabled={!onUpdateInventory}
                            onClick={() => onUpdateInventory?.({ ...it, stock: it.stock + 1 })}
                            className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded px-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                          >
                            +
                          </button>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          ₹{it.price.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Edit ${it.title}`}
                              onClick={() => openEditingInv(it)}
                              className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            {confirmDeleteInvId === it.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteInventory?.(it.id);
                                    onAddAudit('DELETE_INVENTORY', 'inventory', it.sku, `Deleted ${it.title}`);
                                    setConfirmDeleteInvId(null);
                                  }}
                                  className="rounded bg-rose-700 px-2 py-1 text-[10px] font-semibold text-white cursor-pointer"
                                >
                                  Del
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteInvId(null)}
                                  className="text-[10px] text-slate-500 cursor-pointer"
                                >
                                  No
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                aria-label={`Delete ${it.title}`}
                                onClick={() => setConfirmDeleteInvId(it.id)}
                                className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Inventory Item Modal */}
      <ModalDialog
        open={Boolean(editingInv)}
        onClose={closeEditingInv}
        title="Edit Inventory Item"
        showCloseButton
        closeButtonLabel="Close edit inventory dialog"
        maxWidthClass="max-w-md"
        panelClassName="w-full rounded-xl bg-white p-5 shadow-xl space-y-3"
      >
        {editingInv && (
          <div className="space-y-3 text-xs">
            {editingInvStaleNotice && (
              <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 font-medium text-amber-800">
                {editingInvStaleNotice}
              </p>
            )}
            <div>
              <label className="block font-medium text-slate-600">Category</label>
              <select
                value={editingInv.kind}
                onChange={(e) => setEditingInv({ ...editingInv, kind: e.target.value as InventoryItem['kind'] })}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-2"
              >
                <option value="book_set">Book Set</option>
                <option value="book">Book</option>
                <option value="stationery">Stationery</option>
                <option value="uniform">Uniform</option>
                <option value="library_book">Library Book</option>
                <option value="asset">Lab / Asset</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-600">SKU</label>
                <input
                  value={editingInv.sku}
                  onChange={(e) => setEditingInv({ ...editingInv, sku: e.target.value.toUpperCase() })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600">Class / Tag</label>
                <input
                  value={editingInv.classTag}
                  onChange={(e) => setEditingInv({ ...editingInv, classTag: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-600">Title</label>
              <input
                value={editingInv.title}
                onChange={(e) => setEditingInv({ ...editingInv, title: e.target.value })}
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-600">Price (₹)</label>
                <PremiumNumberInput
                  min={0}
                  value={editingInv.price}
                  onChange={(e) => setEditingInv({ ...editingInv, price: Math.max(0, Number(e.target.value || 0)) })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600">Exact Quantity</label>
                <PremiumNumberInput
                  min={0}
                  value={editingInv.stock}
                  onChange={(e) => setEditingInv({ ...editingInv, stock: Math.max(0, Math.floor(Number(e.target.value || 0))) })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={closeEditingInv}
                className="rounded border border-slate-300 px-3 py-1.5 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!editingInv.title.trim() || !editingInv.sku.trim()) return;
                  if (!inventory.some((i) => i.id === editingInv.id)) {
                    closeEditingInv();
                    setInventoryNotice(
                      'This inventory item was removed in another session, so it was not saved again.'
                    );
                    return;
                  }
                  onUpdateInventory?.({
                    ...editingInv,
                    sku: editingInv.sku.trim().toUpperCase(),
                    title: editingInv.title.trim(),
                    classTag: editingInv.classTag.trim() || 'All Grades',
                  });
                  onAddAudit('UPDATE_INVENTORY', 'inventory', editingInv.sku, `Updated ${editingInv.title} (qty: ${editingInv.stock})`);
                  closeEditingInv();
                }}
                className="rounded bg-[#0F2942] px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Edit CMS Item Modal */}
      <ModalDialog
        open={Boolean(editing)}
        onClose={closeEditing}
        title={editing ? `Edit ${editing.section.charAt(0).toUpperCase() + editing.section.slice(1)} Entry` : undefined}
        showCloseButton
        closeButtonLabel="Close edit entry dialog"
        maxWidthClass="max-w-lg"
        panelClassName="max-h-[90vh] w-full overflow-y-auto rounded-xl bg-white p-6 shadow-xl space-y-4"
      >
        {editing && (
          <>
            {editingStaleNotice && (
              <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                {editingStaleNotice}
              </p>
            )}
            <div className="space-y-3 text-xs">
              {editing.section === 'gallery' && (
                <p className="text-xs text-slate-500">
                  Gallery photos need no title or description. Replace the image, check consent, or
                  reorder from the list.
                </p>
              )}
              {editing.section !== 'gallery' && (
              <>
              <div>
                <label htmlFor="cms-edit-title" className="block font-medium text-slate-600">Title</label>
                <input
                  id="cms-edit-title"
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="cms-edit-category" className="block font-medium text-slate-600">Category</label>
                <input
                  id="cms-edit-category"
                  value={editing.category}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="cms-edit-subtitle" className="block font-medium text-slate-600">Description / Body</label>
                <textarea
                  id="cms-edit-subtitle"
                  rows={3}
                  value={editing.subtitle}
                  onChange={(e) => setEditing({ ...editing, subtitle: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5"
                />
              </div>
              </>
              )}
              <UnifiedFileUploader
                folder={folderForContentSection(editing.section)}
                schoolId={schoolId}
                cropPreset={editing.section === 'banner' ? 'banner' : 'gallery'}
                allowCamera
                deleteRemoteOnRemove
                accept="image/jpeg,image/png,image/webp,image/gif,image/bmp,image/heic,image/heif,image/svg+xml,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.svg"
                schoolLogoUrl={settings?.schoolLogoUrl}
                schoolName={settings?.schoolName}
                label="Replace / Upload Media"
                value={
                  editing.mediaUrl || editing.r2Key
                    ? (() => {
                        const meta = assetMetadataFromUrl(editing.mediaUrl);
                        return {
                          key: editing.r2Key || meta.key,
                          url: editing.mediaUrl || '',
                          name: meta.name !== 'image' ? meta.name : editing.title || 'CMS Image',
                          contentType: meta.contentType,
                          size: meta.size,
                          mode: editing.r2Key || meta.key ? 'cloudflare-r2' : 'inline',
                        };
                      })()
                    : null
                }
                onUploaded={(asset) => {
                  const single = Array.isArray(asset) ? asset[0] : asset;
                  if (single) {
                    const sanitizedUrl = single.url.startsWith('blob:') ? '' : single.url;
                    setEditing((prev) =>
                      prev ? { ...prev, mediaUrl: sanitizedUrl, r2Key: single.key } : prev
                    );
                  }
                }}
                onRemove={() => {
                  setEditing((prev) =>
                    prev ? { ...prev, mediaUrl: '', r2Key: undefined } : prev
                  );
                }}
              />
              {editing.section !== 'gallery' && (
              <div>
                <label htmlFor="cms-edit-media-url" className="block font-medium text-slate-600">Media URL (Direct override)</label>
                <input
                  id="cms-edit-media-url"
                  value={editing.mediaUrl}
                  onChange={(e) => setEditing({ ...editing, mediaUrl: e.target.value })}
                  placeholder="https://..."
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              )}
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editing.consentVerified)}
                  onChange={(e) => setEditing({ ...editing, consentVerified: e.target.checked })}
                />
                Parental consent verified
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <button type="button" onClick={closeEditing} className="rounded border border-slate-300 px-3 py-1.5 text-xs cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => void handleSaveEdit()}
                className="inline-flex items-center gap-1.5 rounded bg-[#0F2942] px-4 py-1.5 text-xs font-medium text-white disabled:opacity-60 cursor-pointer"
              >
                {isSavingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {isSavingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </>
        )}
      </ModalDialog>

      {/* Live Website Draft Preview Modal */}
      <ModalDialog
        open={Boolean(previewOpen && settings)}
        onClose={() => setPreviewOpen(false)}
        titleId="cms-preview-title"
        maxWidthClass="max-w-[1260px]"
        overlayClassName="fixed inset-0 z-50 flex flex-col items-center bg-slate-900/75 p-4"
        panelClassName="flex flex-col flex-1 w-full overflow-hidden rounded-xl bg-[#F8F9FA] shadow-2xl"
      >
        {settings && (
          <>
            <div className="flex w-full items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
              <div>
                <p id="cms-preview-title" className="text-sm font-semibold text-[#0F2942]">Live Website Draft Preview</p>
                <p className="text-[11px] text-slate-500">
                  Previewing unsaved / draft configuration before publishing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                aria-label="Close website draft preview"
                className="inline-flex min-h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                Close Preview
              </button>
            </div>
            <div className="flex-1 overflow-y-auto bg-[#F8F9FA]">
              <PublicWebsite
                content={items}
                settings={settings}
                classes={classes}
                activeDbProvider={settings.dbProvider}
                toppers={toppers}
                studentCount={studentCount}
                classCount={classCount}
                websiteConfigOverride={draftConfig}
                onOpenPortal={() => setPreviewOpen(false)}
                onAdmissionCreated={() => {}}
              />
            </div>
          </>
        )}
      </ModalDialog>
    </div>
  );
};
