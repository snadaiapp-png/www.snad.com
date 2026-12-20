'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/client/api';

export type SessionMeta = {
  user: { id: string; name: string; role: string; email: string; tenantId: string | null };
  tenant: { id: string; name: string; currency: string; taxRate: number; slug: string; storeNameAr: string; storeNameEn: string; storefrontEnabled: boolean } | null;
  permissions: string[];
};

let cached: SessionMeta | null = null;
let pending: Promise<SessionMeta> | null = null;

async function loadMeta(): Promise<SessionMeta> {
  if (cached) return cached;
  if (!pending) {
    pending = apiFetch<SessionMeta>('/api/v1/auth/me').then((m) => { cached = m; return m; });
  }
  return pending;
}

/** Synchronous access after hydration (used for non-hook contexts). */
export function getSessionMetaSync(): SessionMeta | null {
  return cached;
}

export function useSessionMeta(): SessionMeta {
  const fallback: SessionMeta = {
    user: { id: '', name: '', role: '', email: '', tenantId: null },
    tenant: null,
    permissions: [],
  };
  const [meta, setMeta] = useState<SessionMeta>(cached ?? fallback);
  useEffect(() => {
    let alive = true;
    loadMeta().then((m) => { if (alive) setMeta(m); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  return meta;
}

export function invalidateSessionMeta() {
  cached = null;
  pending = null;
}

export function hasPerm(meta: SessionMeta, perm: string): boolean {
  return meta.permissions.includes(perm);
}
