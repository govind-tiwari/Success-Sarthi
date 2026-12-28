import { getFirebaseAuthHeaders } from '@/lib/backend/providers/firebase/auth';

export interface R2UploadResult {
  key: string;
  url: string;
  mode: 'cloudflare-r2' | 'prototype-local';
  message?: string;
}

export async function uploadAssetToR2(
  file: File,
  folder: 'banners' | 'gallery' | 'catalog' | 'admissions' | 'students' | 'receipts' | 'certificates' | 'svg-studio',
  schoolId = 'success-sarthi'
): Promise<R2UploadResult> {
  const headers = await getFirebaseAuthHeaders();
  const res = await fetch('/api/storage/r2/presign-upload', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      schoolId,
      folder,
      fileName: file.name,
      contentType: file.type || 'application/octet-stream',
      fileSize: file.size,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    configured?: boolean;
    uploadUrl?: string;
    key?: string;
    publicUrl?: string;
    message?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to prepare Cloudflare R2 upload.');
  }

  if (data.configured && data.uploadUrl) {
    const putRes = await fetch(data.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
    if (!putRes.ok) {
      throw new Error(`Cloudflare R2 upload failed (${putRes.status}). Check bucket CORS policy.`);
    }
    return {
      key: data.key,
      url: data.publicUrl || URL.createObjectURL(file),
      mode: 'cloudflare-r2',
    };
  }

  return {
    key: data.key,
    url: URL.createObjectURL(file),
    mode: 'prototype-local',
    message: data.message,
  };
}
