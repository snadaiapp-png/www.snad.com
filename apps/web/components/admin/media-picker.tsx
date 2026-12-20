'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { Dialog, EmptyState, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

export type MediaAsset = {
  id: string; filename: string; mime: string; size: number; alt: string; caption: string;
  archived: boolean; createdAt: string;
};

type ListResponse = { items: MediaAsset[]; page: number; pageSize: number; total: number };

/** Media library modal: upload / preview / select. Used across branding & CMS. */
export default function MediaPicker({
  open, onClose, onSelect, d, canUpload = true,
}: {
  open: boolean; onClose: () => void; onSelect: (asset: MediaAsset | null) => void;
  d: Dict; canUpload?: boolean;
}) {
  const ac = d.ac;
  const [data, setData] = useState<ListResponse | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (query = '') => {
    setError(null);
    try {
      setData(await apiFetch<ListResponse>(`/api/v1/admin/media?page=1&pageSize=24${query ? `&q=${encodeURIComponent(query)}` : ''}`));
    } catch (e) {
      setError(errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network);
    }
  }, [d]);

  useEffect(() => { if (open) load(q); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);

  async function upload(file: File) {
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/v1/admin/media', { method: 'POST', body: form, credentials: 'same-origin' });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(body?.error?.code ?? 'HTTP_' + res.status);
      toast(d.common.saved);
      await load(q);
    } catch (e) {
      toast(`${d.common.savedFailed}: ${e instanceof Error ? e.message : ''}`, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title={ac.mediaTitle} onClose={onClose} wide>
      <div className="ac-toolbar mb-4">
        <div className="flex items-center gap-2">
          <input className="input w-48" placeholder={ac.searchMedia} value={q} onChange={(e) => { setQ(e.target.value); load(e.target.value); }} />
        </div>
        {canUpload ? (
          <div>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
            <button className="btn-primary btn-sm" disabled={busy} onClick={() => fileRef.current?.click()}>{ac.uploadMedia}</button>
          </div>
        ) : null}
      </div>
      <p className="tiny-note mb-3">{ac.mediaDrop}</p>

      {error ? <p className="field-error">{error}</p>
        : !data ? <TableSkeleton rows={4} cols={4} />
        : data.items.length === 0 ? <EmptyState title={d.states.empty} hint={ac.mediaDrop} />
        : (
          <div className="grid max-h-[50vh] grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-4">
            {data.items.map((m) => (
              <button
                key={m.id}
                type="button"
                className="group rounded-xl border border-ink-100 bg-white p-2 text-start transition hover:border-sanad-400"
                onClick={() => { onSelect(m); onClose(); }}
              >
                <span className="block h-24 w-full overflow-hidden rounded-lg bg-ink-50">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/v1/media/${m.id}/raw`} alt={m.alt || m.filename} className="h-full w-full object-cover" loading="lazy" />
                </span>
                <span className="mt-1.5 block truncate text-xs font-bold text-ink-800">{m.filename}</span>
                <span className="num text-[10px] text-ink-700/50">{Math.round(m.size / 1024)} KB</span>
              </button>
            ))}
          </div>
        )}
    </Dialog>
  );
}
