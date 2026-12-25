import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, Upload } from 'lucide-react';
import { uploadAssetToR2 } from '../../lib/storage/r2';
import type { ContentSection, PublicContentItem } from '../../types/erp';

interface Props {
  items: PublicContentItem[];
  schoolId: string;
  onUpdateItems: (next: PublicContentItem[]) => void;
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
}

export const CmsManagerModule: React.FC<Props> = ({ items, schoolId, onUpdateItems, onAddAudit }) => {
  const [section, setSection] = useState<ContentSection>('notice');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [category, setCategory] = useState('Academics');
  const [file, setFile] = useState<File | null>(null);
  const [consentVerified, setConsentVerified] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const filtered = items
    .filter((i) => i.section === section)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    let mediaUrl = '';
    let r2Key: string | undefined;

    if (file) {
      const folder = section === 'banner' ? 'banners' : section === 'catalog' ? 'catalog' : 'gallery';
      const uploaded = await uploadAssetToR2(file, folder, schoolId);
      mediaUrl = uploaded.url;
      r2Key = uploaded.key;
      setMsg(
        uploaded.mode === 'cloudflare-r2'
          ? `Uploaded image to Cloudflare R2 (${uploaded.key}).`
          : `Added with preview image. Set R2 credentials on AWS Amplify to persist remotely (${uploaded.key}).`
      );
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

    onUpdateItems([...items, newItem]);
    onAddAudit('CMS_ADD_CONTENT', 'public_content', newItem.id, `Added ${section}: ${newItem.title}`);
    setTitle('');
    setSubtitle('');
    setFile(null);
  };

  const toggleVisibility = (id: string) => {
    onUpdateItems(items.map((item) => (item.id === id ? { ...item, visible: !item.visible } : item)));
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
          Add, hide, and reorder banners, catalog items, gallery photos (with parental consent check), and public notices. Changes appear immediately on the public website.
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
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Publish Entry
          </button>
        </div>
        {msg && <p className="text-xs text-emerald-800">{msg}</p>}
      </form>

      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {filtered.map((item, idx) => (
          <div key={item.id} className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">
                #{idx + 1} · {item.category} · {item.visible ? 'Visible' : 'Hidden'}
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
                onClick={() => toggleVisibility(item.id)}
                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Toggle visibility"
              >
                {item.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4 text-slate-400" />}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
