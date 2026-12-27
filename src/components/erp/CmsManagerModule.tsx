'use client';

import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Edit3, Eye, EyeOff, Loader2, Plus, Trash2, Upload, X } from 'lucide-react';
import { uploadAssetToR2 } from '../../lib/storage/r2';
import type { ContentSection, PublicContentItem } from '../../types/erp';

interface Props {
  items: PublicContentItem[];
  schoolId: string;
  onAddItem: (item: PublicContentItem) => void;
  onUpdateItem: (item: PublicContentItem) => void;
  onUpdateItems: (next: PublicContentItem[]) => void;
  onDeleteItem: (id: string) => void;
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
}

export const CmsManagerModule: React.FC<Props> = ({
  items,
  schoolId,
  onAddItem,
  onUpdateItem,
  onUpdateItems,
  onDeleteItem,
  onAddAudit,
}) => {
  const [section, setSection] = useState<ContentSection>('notice');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [category, setCategory] = useState('Academics');
  const [file, setFile] = useState<File | null>(null);
  const [consentVerified, setConsentVerified] = useState(true);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [editing, setEditing] = useState<PublicContentItem | null>(null);
  const [editFile, setEditFile] = useState<File | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = items
    .filter((i) => i.section === section)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || isSubmitting) return;
    setIsSubmitting(true);
    setMsg(null);
    try {
      let mediaUrl = '';
      let r2Key: string | undefined;

      if (file) {
        const folder = section === 'banner' ? 'banners' : section === 'catalog' ? 'catalog' : 'gallery';
        const uploaded = await uploadAssetToR2(file, folder, schoolId);
        mediaUrl = uploaded.url;
        r2Key = uploaded.key;
        setMsg({
          tone: 'ok',
          text:
            uploaded.mode === 'cloudflare-r2'
              ? `Uploaded image to Cloudflare R2 (${uploaded.key}).`
              : `Added with preview image. Set R2 credentials to persist remotely (${uploaded.key}).`,
        });
      } else {
        setMsg({ tone: 'ok', text: `Published "${title.trim()}" to ${section}.` });
      }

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
      setTitle('');
      setSubtitle('');
      setFile(null);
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
      let next = { ...editing, updatedAt: new Date().toISOString().slice(0, 10) };
      if (editFile) {
        const folder = editing.section === 'banner' ? 'banners' : editing.section === 'catalog' ? 'catalog' : 'gallery';
        const uploaded = await uploadAssetToR2(editFile, folder, schoolId);
        next = { ...next, mediaUrl: uploaded.url, r2Key: uploaded.key };
        setMsg({ tone: 'ok', text: `Updated image (${uploaded.key}).` });
      }
      onUpdateItem(next);
      onAddAudit('CMS_UPDATE_CONTENT', 'public_content', next.id, `Updated ${next.section}: ${next.title}`);
      setEditing(null);
      setEditFile(null);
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

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h2 className="font-display text-2xl font-semibold text-[#0F2942]">Public Website CMS</h2>
        <p className="mt-1 text-sm text-slate-600">
          Add, edit, delete, hide, and reorder banners, catalog items, gallery photos (with parental consent check), and public notices.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 w-fit">
        {(['banner', 'catalog', 'gallery', 'notice'] as ContentSection[]).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setSection(tab)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
              section === tab ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      <form onSubmit={handleAdd} className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 hover:border-[#0F2942]">
              <Upload className="h-3.5 w-3.5" />
              {file ? file.name : 'Upload image to Cloudflare R2'}
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </label>
            {section === 'gallery' && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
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
          <div key={item.id} className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">
                #{idx + 1} · {item.category} · {item.visible ? 'Visible' : 'Hidden'}
                {item.section === 'gallery' ? (item.consentVerified ? ' · Consent OK' : ' · Consent Pending') : ''}
                {item.r2Key ? ` · R2: ${item.r2Key}` : ''}
              </p>
              <p className="mt-0.5 truncate text-sm font-semibold text-[#0F2942]">{item.title}</p>
              <p className="mt-0.5 truncate text-xs text-slate-600">{item.subtitle}</p>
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
                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Toggle visibility"
              >
                {item.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4 text-slate-400" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing({ ...item });
                  setEditFile(null);
                }}
                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Edit entry"
              >
                <Edit3 className="h-4 w-4" />
              </button>
              {confirmDeleteId === item.id ? (
                <span className="inline-flex items-center gap-1 pl-1">
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteItem(item.id);
                      onAddAudit('CMS_DELETE_CONTENT', 'public_content', item.id, `Deleted ${item.section}: ${item.title}`);
                      setConfirmDeleteId(null);
                    }}
                    className="rounded bg-rose-700 px-2 py-0.5 text-[11px] text-white cursor-pointer"
                  >
                    Del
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

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-lg font-semibold text-[#0F2942] capitalize">Edit {editing.section} Entry</h3>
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
              <div>
                <label className="block font-medium text-slate-600">Media URL (or replace via R2 upload)</label>
                <input
                  value={editing.mediaUrl}
                  onChange={(e) => setEditing({ ...editing, mediaUrl: e.target.value })}
                  placeholder="https://..."
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-slate-50 px-3 py-1.5">
                  <Upload className="h-3.5 w-3.5" />
                  {editFile ? editFile.name : 'Replace image'}
                  <input type="file" accept="image/*" className="sr-only" onChange={(e) => setEditFile(e.target.files?.[0] || null)} />
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editing.consentVerified)}
                    onChange={(e) => setEditing({ ...editing, consentVerified: e.target.checked })}
                  />
                  Parental consent verified
                </label>
              </div>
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
    </div>
  );
};
