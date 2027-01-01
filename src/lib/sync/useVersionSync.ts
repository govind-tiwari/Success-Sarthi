'use client';

import { useEffect, useRef } from 'react';
import { fetchSyncVersion } from '@/lib/db/provider';
import { STAFF_VERSION_POLL_MS, syncVersionChanged } from './realtime';

/**
 * Version-checked refresh for module-level data that lives outside the ERP
 * snapshot (fee invoices/submissions/offers/settings, etc.). Probes the
 * cheap version endpoint while visible and calls `refresh` only when the
 * version changed; focus/visibility/online probe immediately.
 * Latency: <= ~10s in a visible tab, on wake in a hidden tab. Not push.
 */
export function useVersionSyncRefresh(
  schoolId: string,
  refresh: () => void,
  enabled = true,
  intervalMs = STAFF_VERSION_POLL_MS
): void {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const versionRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || !schoolId) return;
    let cancelled = false;
    let lastCheck = 0;
    const check = async () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastCheck < 2000) return;
      lastCheck = now;
      const version = await fetchSyncVersion(schoolId);
      if (cancelled || !version) return;
      const changed = syncVersionChanged(versionRef.current, version);
      const first = versionRef.current === null;
      versionRef.current = version;
      if (changed && !first) refreshRef.current();
    };
    const interval = window.setInterval(() => void check(), intervalMs);
    const onWake = () => void check();
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    void check();
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
    };
  }, [enabled, intervalMs, schoolId]);
}
