'use client';

import React, { useEffect, useMemo, useState } from 'react';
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
  Plus,
  Rocket,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { SafeImage } from '../SafeImage';
import { PublicWebsite } from '../PublicWebsite';
import { UnifiedFileUploader, type UploadedAsset } from '../ui/UnifiedFileUploader';
import { isOwnerRole, normalizeRole } from '../../lib/auth/permissions';
import { DEFAULT_WEBSITE_CONFIG } from '../../lib/seedData';
import { deleteAssetFromR2 } from '../../lib/storage/r2';
import type {
  ContentSection,
  PublicContentItem,
  PublicTopper,
  SchoolClass,
  SchoolSettings,
  UserRole,
  WebsiteConfig,
  WebsiteSectionConfig,
} from '../../types/erp';

interface Props {
  items: PublicContentItem[];
  schoolId: string;
  settings?: SchoolSettings;
  classes?: SchoolClass[];
  userRole?: UserRole;
  toppers?: { overall: PublicTopper | null; byClass: PublicTopper[] };
  studentCount?: number;
  classCount?: number;
  onAddItem: (item: PublicContentItem) => void;
  onUpdateItem: (item: PublicContentItem) => void;
  onUpdateItems: (next: PublicContentItem[]) => void;
  onDeleteItem: (id: string) => void;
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
  userRole = 'owner',
  toppers,
  studentCount,
  classCount,
  onAddItem,
  onUpdateItem,
  onUpdateItems,
  onDeleteItem,
  onSaveWebsiteDraft,
  onPublishWebsite,
  onRollbackWebsite,
  onAddAudit,
}) => {
  const canUseBuilder = isOwnerRole(userRole) || normalizeRole(userRole) === 'executive';
  const [cmsView, setCmsView] = useState<'builder' | 'items'>(canUseBuilder ? 'builder' : 'items');

  // Website Builder state
  const [draftConfig, setDraftConfig] = useState<WebsiteConfig>(() =>
    mergeWithDefaultSections(settings?.websiteDraft ?? settings?.websiteConfig)
  );
  const [expandedSectionId, setExpandedSectionId] = useState<string | null>('hero');
  const [draggedSectionId, setDraggedSectionId] = useState<string | null>(null);
  const [publishNote, setPublishNote] = useState('');
  const [builderAction, setBuilderAction] = useState<'draft' | 'publish' | 'rollback' | null>(null);
  const [builderMsg, setBuilderMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Sync draft when settings change remotely (publish/rollback/hydration)
  useEffect(() => {
    setDraftConfig(mergeWithDefaultSections(settings?.websiteDraft ?? settings?.websiteConfig));
  }, [settings?.websiteConfig, settings?.websiteDraft]);

  // CMS Content Items state
  const [section, setSection] = useState<ContentSection>('notice');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [category, setCategory] = useState('Academics');
  const [uploadedAsset, setUploadedAsset] = useState<UploadedAsset | null>(null);
  const [consentVerified, setConsentVerified] = useState(true);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [editing, setEditing] = useState<PublicContentItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(
    () =>
      items
        .filter((i) => i.section === section)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [items, section]
  );

  const sortedSections = useMemo(
    () => [...draftConfig.sections].sort((a, b) => a.order - b.order),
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
      setBuilderMsg({
        tone: 'ok',
        text: 'Draft saved. Use "Preview Live Website" to verify before publishing.',
      });
    } catch (err) {
      setBuilderMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save website draft.',
      });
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
      setBuilderMsg({
        tone: 'ok',
        text: 'Published changes to the live website and saved a rollback snapshot.',
      });
    } catch (err) {
      setBuilderMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to publish website changes.',
      });
    } finally {
      setBuilderAction(null);
    }
  };

  const handleRollback = async (version: number) => {
    if (!onRollbackWebsite || builderAction) return;
    setBuilderAction('rollback');
    setBuilderMsg(null);
    try {
      await onRollbackWebsite(version);
      setBuilderMsg({
        tone: 'ok',
        text: `Restored website layout to version v${version}.`,
      });
    } catch (err) {
      setBuilderMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : `Failed to restore version v${version}.`,
      });
    } finally {
      setBuilderAction(null);
    }
  };

  const folderForContentSection = (sec: ContentSection) =>
    sec === 'banner' ? 'banners' : sec === 'catalog' ? 'catalog' : 'gallery';

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || isSubmitting) return;
    setIsSubmitting(true);
    setMsg(null);
    try {
      const mediaUrl = uploadedAsset?.url || '';
      const r2Key = uploadedAsset?.key;

      const newItem: PublicContentItem = {
        id: `cnt-${Date.now()}`,
        schoolId,
        section,
        title: title.trim(),
        subtitle: subtitle.trim(),
        category: category.trim() || 'General',
        mediaUrl,
        r2Key,
        visible: true,
        sortOrder: filtered.length + 1,
        consentVerified: section === 'gallery' ? consentVerified : true,
        updatedAt: new Date().toISOString().slice(0, 10),
      };

      onAddItem(newItem);
      onAddAudit('CMS_ADD_CONTENT', 'public_content', newItem.id, `Added ${section}: ${newItem.title}`);
      setMsg({
        tone: 'ok',
        text: r2Key
          ? `Published "${newItem.title}" with Cloudflare R2 asset (${r2Key}).`
          : `Published "${newItem.title}" to ${section}.`,
      });
      setTitle('');
      setSubtitle('');
      setUploadedAsset(null);
    } catch (err) {
      setMsg({ tone: 'err', text: err instanceof Error ? err.message : 'Unable to publish entry.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editing || !editing.title.trim() || isSavingEdit) return;
    setIsSavingEdit(true);
    setMsg(null);
    try {
      const next = { ...editing, updatedAt: new Date().toISOString().slice(0, 10) };
      onUpdateItem(next);
      onAddAudit('CMS_UPDATE_CONTENT', 'public_content', next.id, `Updated ${next.section}: ${next.title}`);
      setMsg({ tone: 'ok', text: `Saved changes to "${next.title}".` });
      setEditing(null);
    } catch (err) {
      setMsg({ tone: 'err', text: err instanceof Error ? err.message : 'Failed to save changes.' });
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
      id: `cnt-${Date.now()}-${Math.floor(Math.random() * 100)}`,
      title: `${item.title} (Copy)`,
      sortOrder: filtered.length + 1,
      r2Key: undefined,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    onAddItem(copy);
    onAddAudit('CMS_DUPLICATE_CONTENT', 'public_content', copy.id, `Duplicated ${item.section}: ${item.title}`);
    setMsg({ tone: 'ok', text: `Duplicated "${item.title}".` });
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
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#0F2942]">Public Website Builder &amp; CMS</h2>
          <p className="mt-1 text-sm text-slate-600">
            Reorder and style website sections, preview drafts, publish versioned snapshots, and manage banners, catalog, gallery, and notices.
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-medium">
          {canUseBuilder && (
            <button
              type="button"
              onClick={() => setCmsView('builder')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 cursor-pointer ${
                cmsView === 'builder' ? 'bg-[#0F2942] text-white shadow-sm' : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <LayoutTemplate className="h-3.5 w-3.5" />
              Website Builder
            </button>
          )}
          <button
            type="button"
            onClick={() => setCmsView('items')}
            className={`rounded-md px-3.5 py-1.5 cursor-pointer ${
              cmsView === 'items' ? 'bg-[#0F2942] text-white shadow-sm' : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            CMS Content Items ({items.length})
          </button>
        </div>
      </div>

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
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#0F2942] hover:bg-slate-50 cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Preview Live Website
                </button>
                <button
                  type="button"
                  disabled={!onSaveWebsiteDraft || builderAction !== null}
                  onClick={() => void handleSaveDraft()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#0F2942] bg-white px-3 py-2 text-xs font-medium text-[#0F2942] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  {builderAction === 'draft' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Save Draft
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              <input
                type="text"
                value={publishNote}
                onChange={(e) => setPublishNote(e.target.value)}
                placeholder="Optional release note (e.g., Added admissions CTA & updated notice order)..."
                className="flex-1 min-w-[220px] rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={!onPublishWebsite || builderAction !== null}
                onClick={() => void handlePublish()}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
              >
                {builderAction === 'publish' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
                Publish Changes
              </button>
            </div>

            {builderMsg && (
              <p className={`text-xs font-medium ${builderMsg.tone === 'err' ? 'text-rose-700' : 'text-emerald-700'}`}>
                {builderMsg.text}
              </p>
            )}
          </div>

          {/* Site-Wide NFC Strip & Footer Copy */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#0F2942]">Site-Wide Highlights, Theme Colors &amp; Footer</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <div>
                <label className="block font-medium text-slate-600">NFC Highlight Label</label>
                <input
                  value={draftConfig.nfcLabel || ''}
                  onChange={(e) => setDraftConfig((prev) => ({ ...prev, nfcLabel: e.target.value }))}
                  placeholder="Attendance System"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600">NFC Highlight Value</label>
                <input
                  value={draftConfig.nfcTitle || ''}
                  onChange={(e) => setDraftConfig((prev) => ({ ...prev, nfcTitle: e.target.value }))}
                  placeholder="13.56 MHz"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600">NFC Highlight Subtitle</label>
                <input
                  value={draftConfig.nfcSubtitle || ''}
                  onChange={(e) => setDraftConfig((prev) => ({ ...prev, nfcSubtitle: e.target.value }))}
                  placeholder="NTAG213 tap confirmation < 2s"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-600">Footer Tagline / Attribution</label>
                <input
                  value={draftConfig.footerText || ''}
                  onChange={(e) => setDraftConfig((prev) => ({ ...prev, footerText: e.target.value }))}
                  placeholder="Multi-school ready · AWS Amplify & Cloudflare R2 compatible codebase"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-600">Primary Color</label>
                  <input
                    type="color"
                    value={draftConfig.primaryColor || '#0F2942'}
                    onChange={(e) => setDraftConfig((prev) => ({ ...prev, primaryColor: e.target.value }))}
                    className="mt-1 h-8 w-full cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600">Accent Color</label>
                  <input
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
                        <span className="font-mono text-[10px] text-slate-400">({sec.id})</span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveSectionByStep(sec.id, -1)}
                          disabled={idx === 0}
                          aria-label={`Move ${sec.label} up`}
                          className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSectionByStep(sec.id, 1)}
                          disabled={idx === sortedSections.length - 1}
                          aria-label={`Move ${sec.label} down`}
                          className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSectionField(sec.id, { enabled: !sec.enabled })}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                            sec.enabled
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-slate-300 bg-white text-slate-500'
                          }`}
                        >
                          {sec.enabled ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                          {sec.enabled ? 'Enabled' : 'Hidden'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedSectionId(isExpanded ? null : sec.id)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          {isExpanded ? 'Close' : 'Customize'}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="grid grid-cols-1 gap-3 border-t border-slate-200 bg-white p-4 sm:grid-cols-2 text-xs">
                        <div>
                          <label className="block font-medium text-slate-600">Heading</label>
                          <input
                            value={sec.heading || ''}
                            onChange={(e) => updateSectionField(sec.id, { heading: e.target.value })}
                            className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-slate-600">Badge Text</label>
                          <input
                            value={sec.badgeText || ''}
                            onChange={(e) => updateSectionField(sec.id, { badgeText: e.target.value })}
                            placeholder="Optional top badge"
                            className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block font-medium text-slate-600">Subheading / Description</label>
                          <textarea
                            rows={2}
                            value={sec.subheading || ''}
                            onChange={(e) => updateSectionField(sec.id, { subheading: e.target.value })}
                            className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-slate-600">Primary CTA Label</label>
                          <input
                            value={sec.primaryCtaLabel || ''}
                            onChange={(e) => updateSectionField(sec.id, { primaryCtaLabel: e.target.value })}
                            placeholder="e.g., Apply for Admission"
                            className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-slate-600">Secondary CTA Label</label>
                          <input
                            value={sec.secondaryCtaLabel || ''}
                            onChange={(e) => updateSectionField(sec.id, { secondaryCtaLabel: e.target.value })}
                            placeholder="e.g., Open ERP Portal"
                            className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-slate-600">Background Tone</label>
                          <select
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
                          <label className="block font-medium text-slate-600">Section Accent Color</label>
                          <div className="mt-1 flex items-center gap-2">
                            <input
                              type="color"
                              value={sec.accentColor || '#C99A32'}
                              onChange={(e) => updateSectionField(sec.id, { accentColor: e.target.value })}
                              className="h-8 w-12 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                            />
                            <input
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
              <p className="text-xs text-slate-500">
                No published snapshots yet. Click &ldquo;Publish Changes&rdquo; above to create your first versioned snapshot.
              </p>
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
                        Published {entry.publishedAt.slice(0, 16).replace('T', ' ')} by {entry.publishedBy}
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
            <h3 className="text-sm font-semibold text-[#0F2942]">Add new {section} entry</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Headline / title"
                className="sm:col-span-2 rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Category (e.g., Facilities)"
                className="rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <textarea
              rows={2}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Description or notice text..."
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
            <UnifiedFileUploader
              folder={folderForContentSection(section)}
              schoolId={schoolId}
              cropPreset={section === 'banner' ? 'banner' : 'gallery'}
              allowCamera
              deleteRemoteOnRemove
              accept="image/jpeg,image/png,image/webp,image/svg+xml"
              schoolLogoUrl={settings?.schoolLogoUrl}
              schoolName={settings?.schoolName}
              label={`Upload ${section} image (Optional)`}
              hint={
                section === 'banner'
                  ? '16:9 widescreen crop recommended'
                  : '4:3 gallery crop recommended'
              }
              value={uploadedAsset}
              onUploaded={(asset) => {
                const single = Array.isArray(asset) ? asset[0] : asset;
                setUploadedAsset(single ?? null);
              }}
              onRemove={() => setUploadedAsset(null)}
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
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
              >
                {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                {isSubmitting ? 'Publishing...' : 'Publish Entry'}
              </button>
            </div>
            {msg && (
              <p className={`text-xs ${msg.tone === 'err' ? 'text-rose-700 font-medium' : 'text-emerald-800'}`}>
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
                      {item.r2Key ? ` · R2: ${item.r2Key}` : ''}
                    </p>
                    <p className="mt-0.5 truncate text-sm font-semibold text-[#0F2942]">{item.title}</p>
                    <p className="mt-0.5 truncate text-xs text-slate-600">{item.subtitle}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => reorder(item.id, -1)}
                    disabled={idx === 0}
                    className="rounded p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                    aria-label="Move up"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => reorder(item.id, 1)}
                    disabled={idx === filtered.length - 1}
                    className="rounded p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                    aria-label="Move down"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleVisibility(item)}
                    className={`rounded px-2 py-1 text-[11px] font-medium cursor-pointer ${
                      item.visible
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                    aria-label="Toggle visibility"
                  >
                    {item.visible ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicateItem(item)}
                    className="rounded p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                    aria-label="Duplicate entry"
                    title="Duplicate Item"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing({ ...item })}
                    className="rounded p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                    aria-label="Edit entry"
                  >
                    <Edit3 className="h-4 w-4" />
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
                      className="rounded p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      aria-label="Delete entry"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {filtered.length === 0 && (
              <p className="p-6 text-center text-xs text-slate-500">No entries in {section} yet.</p>
            )}
          </div>
        </div>
      )}

      {/* Edit CMS Item Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-lg font-semibold text-[#0F2942] capitalize">
                Edit {editing.section} Entry
              </h3>
              <button type="button" onClick={() => setEditing(null)} className="rounded p-1 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-600">Title</label>
                <input
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600">Category</label>
                <input
                  value={editing.category}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600">Description / Body</label>
                <textarea
                  rows={3}
                  value={editing.subtitle}
                  onChange={(e) => setEditing({ ...editing, subtitle: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5"
                />
              </div>
              <UnifiedFileUploader
                folder={folderForContentSection(editing.section)}
                schoolId={schoolId}
                cropPreset={editing.section === 'banner' ? 'banner' : 'gallery'}
                allowCamera
                deleteRemoteOnRemove
                accept="image/jpeg,image/png,image/webp,image/svg+xml"
                schoolLogoUrl={settings?.schoolLogoUrl}
                schoolName={settings?.schoolName}
                label="Replace / Upload Media"
                value={
                  editing.mediaUrl || editing.r2Key
                    ? {
                        key: editing.r2Key || `cms-${editing.id}`,
                        url: editing.mediaUrl || '',
                        name: editing.title || 'CMS Image',
                        contentType: 'image/webp',
                        size: 1,
                        mode:
                          editing.r2Key && editing.mediaUrl && !editing.mediaUrl.startsWith('blob:')
                            ? 'cloudflare-r2'
                            : 'prototype-local',
                      }
                    : null
                }
                onUploaded={(asset) => {
                  const single = Array.isArray(asset) ? asset[0] : asset;
                  if (single) {
                    setEditing((prev) =>
                      prev ? { ...prev, mediaUrl: single.url, r2Key: single.key } : prev
                    );
                  }
                }}
                onRemove={() => {
                  setEditing((prev) =>
                    prev ? { ...prev, mediaUrl: '', r2Key: undefined } : prev
                  );
                }}
              />
              <div>
                <label className="block font-medium text-slate-600">Media URL (Direct override)</label>
                <input
                  value={editing.mediaUrl}
                  onChange={(e) => setEditing({ ...editing, mediaUrl: e.target.value })}
                  placeholder="https://..."
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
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
              <button type="button" onClick={() => setEditing(null)} className="rounded border border-slate-300 px-3 py-1.5 text-xs cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => void handleSaveEdit()}
                className="inline-flex items-center gap-1.5 rounded bg-[#0F2942] px-4 py-1.5 text-xs font-medium text-white disabled:opacity-60 cursor-pointer"
              >
                {isSavingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {isSavingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Website Draft Preview Modal */}
      {previewOpen && settings && (
        <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/75 p-4">
          <div className="mx-auto flex w-full max-w-[1260px] items-center justify-between rounded-t-xl border-b border-slate-200 bg-white px-5 py-3">
            <div>
              <p className="text-sm font-semibold text-[#0F2942]">Live Website Draft Preview</p>
              <p className="text-[11px] text-slate-500">
                Previewing unsaved / draft configuration before publishing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <X className="h-4 w-4" />
              Close Preview
            </button>
          </div>
          <div className="mx-auto flex-1 w-full max-w-[1260px] overflow-y-auto rounded-b-xl bg-[#F8F9FA] shadow-2xl">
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
        </div>
      )}
    </div>
  );
};
