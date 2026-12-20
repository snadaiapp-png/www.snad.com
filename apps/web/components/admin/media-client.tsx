'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { dateTimeStr } from '@/lib/format';
import { Badge, Dialog, EmptyState, ErrorState, Field, Pagination, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';
import type { MediaAsset } from '@/components/admin/media-picker';

type MediaRow = MediaAsset & { usages?: { place: string; ref: string }[] };
type ListResponse = { items: MediaRow[]; page: number; pageSize: number; total: number };

export default function MediaClient({ d, locale }: { d: Dict; locale: string }) {
  const ac = d.ac;
  const [data, setData] = useState<ListResponse | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<MediaAsset | null>(null);
  const [usages, setUsages] = useState<{ place: string; ref: string }[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (p = page, query = q) => {
    setError(null);
    try {
      setData(await apiFetch<ListResponse>(`/api/v1/admin/media?page=${p}&pageSize=24${query ? `&q=${encodeURIComponent(query)}` : ''}`));
    } catch (e) { setError(errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
  }, [d, page, q]);

  useEffect(() => { load(page, q); }, [load, page, q]);

  async function upload(file: File) {
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/v1/admin/media', { method: 'POST', body: form, credentials: 'same-origin' });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(body?.error?.code ?? 'HTTP_' + res.status);
      toast(d.common.saved);
      await load(1, q);
    } catch (e) { toast(`${d.common.savedFailed}: ${e instanceof Error ? e.message : ''}`, 'err'); }
    finally { setBusy(false); }
  }

  async function openEdit(m: MediaAsset) {
    setEditing(m);
    try {
      const full = await apiFetch<MediaAsset & { usages: { place: string; ref: string }[] }>(`/api/v1/admin/media/${m.id}`);
      setUsages(full.usages ?? []);
    } catch { setUsages([]); }
  }

  async function saveEdit() {
    if (!editing) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/media/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ alt: editing.alt, caption: editing.caption, filename: editing.filename }),
      });
      toast(d.common.saved);
      setEditing(null);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function remove(m: MediaAsset) {
    if (!window.confirm(ac.confirmDeleteMedia)) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/media/${m.id}`, { method: 'DELETE' });
      toast(d.common.deleted);
      await load();
    } catch (e) {
      const code = errCode(e);
      toast(code === 'MEDIA_IN_USE' ? ac.mediaInUse : `${d.common.savedFailed}: ${code}`, 'err');
    }
    finally { setBusy(false); }
  }

  async function archive(m: MediaAsset) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/media/${m.id}`, { method: 'PATCH', body: JSON.stringify({ archived: true }) });
      toast(d.common.saved);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <div className="ac-toolbar">
        <div>
          <h1 className="page-title">{ac.mediaTitle}</h1>
          <p className="page-sub">{ac.mediaDrop}</p>
        </div>
        <div className="flex items-center gap-2">
          <input className="input w-52" placeholder={ac.searchMedia} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
          <button className="btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}>+ {ac.uploadMedia}</button>
        </div>
      </div>

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
        : !data ? <div className="card"><TableSkeleton rows={6} cols={4} /></div>
        : data.items.length === 0 ? <div className="card"><EmptyState title={d.states.empty} hint={ac.mediaDrop} /></div>
        : (
          <>
            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {data.items.map((m) => (
                <div key={m.id} className="card overflow-hidden">
                  <div className="h-32 w-full bg-ink-50">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/v1/media/${m.id}/raw`} alt={m.alt || m.filename} className="h-full w-full object-cover" loading="lazy" />
                  </div>
                  <div className="p-3">
                    <p className="truncate text-xs font-bold text-ink-800">{m.filename}</p>
                    <p className="num text-[10px] text-ink-700/50" dir="ltr">{m.mime} · {Math.round(m.size / 1024)} KB</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <button className="btn-ghost btn-sm" onClick={() => openEdit(m)}>{d.common.edit}</button>
                      <button className="btn-ghost btn-sm" disabled={busy} onClick={() => archive(m)}>{ac.archiveMedia}</button>
                      <button className="btn-danger btn-sm" disabled={busy} onClick={() => remove(m)}>{d.common.delete}</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="card">
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage}
                labels={{ prev: d.common.prev, next: d.common.next, showing: d.common.showing, of: d.common.of, results: d.common.results }} />
            </div>
          </>
        )}

      <Dialog open={editing !== null} title={editing?.filename ?? ''} onClose={() => setEditing(null)}>
        {editing ? (
          <div className="space-y-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/v1/media/${editing.id}/raw`} alt={editing.alt} className="max-h-56 w-full rounded-xl object-contain bg-ink-50" />
            <Field label={ac.altText}><input className="input" value={editing.alt} onChange={(e) => setEditing({ ...editing, alt: e.target.value })} /></Field>
            <Field label={ac.caption}><input className="input" value={editing.caption} onChange={(e) => setEditing({ ...editing, caption: e.target.value })} /></Field>
            <div>
              <p className="label">{ac.usageRefs}</p>
              {usages.length === 0 ? <Badge tone="gray">{ac.notUsed}</Badge> : (
                <ul className="space-y-1">
                  {usages.map((u, i) => (
                    <li key={i} className="text-xs font-bold text-ink-700">{u.place} · <span className="num">{u.ref}</span></li>
                  ))}
                </ul>
              )}
            </div>
            <p className="tiny-note">{dateTimeStr(editing.createdAt, locale)}</p>
            <button className="btn-primary w-full" disabled={busy} onClick={saveEdit}>{d.common.save}</button>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
