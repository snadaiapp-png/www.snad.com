'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { dateTimeStr } from '@/lib/format';
import { Badge, Dialog, EmptyState, ErrorState, Field, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Link = { id: string; platform: string; url: string; label: string | null; enabled: boolean; position: number };
type Connector = {
  platform: string; status: string; labelAr: string; labelEn: string;
  requiredEnv: string[]; missingEnv: string[]; accountRef: string | null; blocker: string | null; lastEventAt: string | null;
};
type Post = {
  id: string; platform: string; content: string; status: string; scheduledAt: string | null;
  publishedAt: string | null; externalUrl: string | null; errorClass: string | null; error: string | null; updatedAt: string;
};
type SocialData = { links: Link[]; connectors: Connector[]; posts: Post[] };

const LINK_PLATFORMS = ['instagram', 'x', 'tiktok', 'linkedin', 'youtube', 'whatsapp', 'snapchat'];
const POST_PLATFORMS = ['instagram', 'x', 'tiktok', 'linkedin', 'youtube'];
const POST_LIMITS: Record<string, number> = { instagram: 2200, x: 280, tiktok: 2200, linkedin: 3000, youtube: 5000 };

export default function SocialClient({ d, locale }: { d: Dict; locale: string }) {
  const ac = d.ac;
  const [data, setData] = useState<SocialData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newLink, setNewLink] = useState({ platform: 'instagram', url: '', label: '' });
  const [composing, setComposing] = useState(false);
  const [post, setPost] = useState({ platform: 'x', content: '', link: '', scheduledAt: '' });

  const load = useCallback(async () => {
    setError(null);
    try { setData(await apiFetch<SocialData>('/api/v1/admin/social')); }
    catch (e) { setError(errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
  }, [d]);

  useEffect(() => { load(); }, [load]);

  async function addLink() {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/social/links', { method: 'POST', body: JSON.stringify(newLink) });
      setNewLink({ platform: 'instagram', url: '', label: '' });
      toast(d.common.saved);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function patchLink(id: string, body: Record<string, unknown>) {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/social/links', { method: 'PATCH', body: JSON.stringify({ id, ...body }) });
      toast(d.common.saved);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function removeLink(id: string) {
    if (!window.confirm(ac.confirmDelete)) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/social/links?id=${id}`, { method: 'DELETE' });
      toast(d.common.deleted);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function submitPost(action: 'draft' | 'schedule' | 'publish_now') {
    setBusy(true);
    try {
      const res = await apiFetch<{ publish?: { ok: boolean; errorClass?: string; error?: string } }>('/api/v1/admin/social/posts', {
        method: 'POST',
        body: JSON.stringify({
          platform: post.platform, content: post.content, link: post.link || undefined,
          action, ...(action === 'schedule' ? { scheduledAt: new Date(post.scheduledAt).toISOString() } : {}),
        }),
      });
      if (action === 'publish_now' && res.publish && !res.publish.ok) {
        toast(`${ac.postFAILED}: ${res.publish.errorClass} — ${res.publish.error ?? ''}`, 'err');
      } else {
        toast(action === 'publish_now' ? ac.postPUBLISHED : d.common.saved);
      }
      setComposing(false);
      setPost({ platform: 'x', content: '', link: '', scheduledAt: '' });
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function retryPost(id: string) {
    setBusy(true);
    try {
      const res = await apiFetch<{ publish: { ok: boolean; errorClass?: string; error?: string } }>(`/api/v1/admin/social/posts/${id}`, {
        method: 'POST', body: JSON.stringify({ action: 'retry' }),
      });
      toast(res.publish.ok ? ac.postPUBLISHED : `${ac.postFAILED}: ${res.publish.error ?? ''}`, res.publish.ok ? 'ok' : 'err');
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  const statusTone = (s: string) => (s === 'CONNECTED' ? 'green' : s === 'BLOCKED' ? 'red' : s === 'UNVERIFIED' ? 'blue' : 'amber') as 'green' | 'red' | 'blue' | 'amber';
  const statusLabel = (s: string) => ({ CONNECTED: ac.linked, NOT_CONNECTED: ac.unlinked, BLOCKED: ac.blocked, UNVERIFIED: ac.unverified2 }[s] ?? s);
  const postTone = (s: string) => (s === 'PUBLISHED' ? 'green' : s === 'FAILED' ? 'red' : s === 'SCHEDULED' ? 'blue' : 'amber') as 'green' | 'red' | 'blue' | 'amber';
  const postLabel = (s: string) => ({ PUBLISHED: ac.postPUBLISHED, FAILED: ac.postFAILED, DRAFT: ac.postDRAFT, SCHEDULED: ac.postSCHEDULED, PUBLISHING: ac.postPUBLISHING }[s] ?? s);

  return (
    <div className="space-y-6">
      <div className="ac-toolbar">
        <div>
          <h1 className="page-title">{ac.socialTitle}</h1>
          <p className="page-sub">{ac.connectorsTitle}</p>
        </div>
        <button className="btn-primary" onClick={() => setComposing(true)}>+ {ac.composerTitle}</button>
      </div>

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
        : !data ? <div className="card"><TableSkeleton rows={6} cols={4} /></div>
        : (
          <>
            {/* A. Social links (shown on the public website) */}
            <section className="card">
              <div className="ac-section-title"><h2 className="font-extrabold text-ink-900">{ac.linksTitle}</h2></div>
              <div className="grid gap-3 px-5 py-4 md:grid-cols-3">
                {data.links.map((l) => (
                  <div key={l.id} className="rounded-xl border border-ink-100 p-3">
                    <div className="flex items-center justify-between">
                      <Badge tone="gray">{l.platform}</Badge>
                      <Badge tone={l.enabled ? 'green' : 'amber'}>{l.enabled ? ac.linkEnabled : ac.linkDisabled}</Badge>
                    </div>
                    <p className="mt-2 truncate text-xs" dir="ltr"><a className="link" href={l.url} target="_blank" rel="noopener noreferrer">{l.url}</a></p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patchLink(l.id, { enabled: !l.enabled })}>{l.enabled ? ac.hide : ac.show}</button>
                      <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patchLink(l.id, { move: 'up' })}>↑</button>
                      <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patchLink(l.id, { move: 'down' })}>↓</button>
                      <button className="btn-danger btn-sm" disabled={busy} onClick={() => removeLink(l.id)}>{d.common.delete}</button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid gap-3 border-t border-ink-100 px-5 py-4 md:grid-cols-4">
                <Field label={ac.socialTitle}>
                  <select className="select" value={newLink.platform} onChange={(e) => setNewLink({ ...newLink, platform: e.target.value })}>
                    {LINK_PLATFORMS.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </Field>
                <div className="md:col-span-2">
                  <Field label="URL (https://)"><input className="input" dir="ltr" value={newLink.url} onChange={(e) => setNewLink({ ...newLink, url: e.target.value })} placeholder="https://instagram.com/snad.ai.app" /></Field>
                </div>
                <div className="flex items-end">
                  <button className="btn-primary w-full" disabled={busy || !newLink.url.startsWith('https://')} onClick={addLink}>{ac.addLink}</button>
                </div>
              </div>
            </section>

            {/* B. Platform API connectors — honest status */}
            <section className="card">
              <div className="ac-section-title">
                <h2 className="font-extrabold text-ink-900">{ac.connectorsTitle}</h2>
                <span className="tiny-note">{ac.blockedNoCreds}</span>
              </div>
              <div className="grid gap-3 px-5 py-4 md:grid-cols-5">
                {data.connectors.map((c) => (
                  <div key={c.platform} className="rounded-xl border border-ink-100 p-3 text-center">
                    <p className="text-sm font-extrabold text-ink-900">{locale === 'ar' ? c.labelAr : c.labelEn}</p>
                    <p className="mt-2"><Badge tone={statusTone(c.status)}>{statusLabel(c.status)}</Badge></p>
                    <p className="mt-2 text-[10px] leading-relaxed text-ink-700/60" dir="ltr">{c.blocker}</p>
                  </div>
                ))}
              </div>
              <div className="border-t border-ink-100 px-5 py-3">
                <p className="tiny-note">{ac.secretNote}</p>
              </div>
            </section>

            {/* Publishing history */}
            <section className="card">
              <div className="ac-section-title"><h2 className="font-extrabold text-ink-900">{ac.publishingHistory}</h2></div>
              {data.posts.length === 0 ? <EmptyState title={d.states.empty} hint={ac.composerTitle} /> : (
                <div className="overflow-x-auto">
                  <table className="tbl">
                    <thead><tr><th>Platform</th><th>{ac.composeText}</th><th>{d.common.status}</th><th className="text-end">{ac.auditTime}</th><th className="text-end">{d.common.actions}</th></tr></thead>
                    <tbody>
                      {data.posts.map((p) => (
                        <tr key={p.id}>
                          <td><Badge tone="gray">{p.platform}</Badge></td>
                          <td className="max-w-[18rem]"><p className="line-clamp-2 text-xs">{p.content}</p>
                            {p.error ? <p className="num text-[10px] text-ink-700/50" dir="ltr">{p.errorClass}: {p.error}</p> : null}
                            {p.externalUrl ? <a className="link text-[10px]" href={p.externalUrl} target="_blank" rel="noopener noreferrer" dir="ltr">{p.externalUrl}</a> : null}
                          </td>
                          <td><Badge tone={postTone(p.status)}>{postLabel(p.status)}</Badge></td>
                          <td className="text-end text-xs text-ink-700/60">{dateTimeStr(p.updatedAt, locale)}</td>
                          <td className="text-end">
                            {p.status !== 'PUBLISHED' ? (
                              <div className="flex justify-end gap-1">
                                <button className="btn-ghost btn-sm" disabled={busy} onClick={() => retryPost(p.id)}>{ac.retryPost}</button>
                                <button className="btn-danger btn-sm" disabled={busy} onClick={async () => {
                                  if (!window.confirm(ac.confirmDelete)) return;
                                  try { await apiFetch(`/api/v1/admin/social/posts/${p.id}`, { method: 'DELETE' }); toast(d.common.deleted); await load(); }
                                  catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
                                }}>{d.common.delete}</button>
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}

      {/* Composer */}
      <Dialog open={composing} title={ac.composerTitle} onClose={() => setComposing(false)}>
        <div className="space-y-4">
          <Field label="Platform">
            <select className="select" value={post.platform} onChange={(e) => setPost({ ...post, platform: e.target.value })}>
              {POST_PLATFORMS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
          <Field label={`${ac.composeText} (max ${POST_LIMITS[post.platform]})`}>
            <textarea className="textarea" value={post.content} onChange={(e) => setPost({ ...post, content: e.target.value.slice(0, POST_LIMITS[post.platform]) })} />
          </Field>
          <Field label={ac.attachLink}><input className="input" dir="ltr" value={post.link} onChange={(e) => setPost({ ...post, link: e.target.value })} placeholder="https://" /></Field>
          <Field label={ac.scheduleAt}><input className="input" dir="ltr" type="datetime-local" value={post.scheduledAt} onChange={(e) => setPost({ ...post, scheduledAt: e.target.value })} /></Field>
          <p className="tiny-note">{ac.blockedNoCreds}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost flex-1" disabled={busy || !post.content.trim()} onClick={() => submitPost('draft')}>{ac.saveDraftPost}</button>
            <button className="btn-ghost flex-1" disabled={busy || !post.content.trim() || !post.scheduledAt} onClick={() => submitPost('schedule')}>{ac.schedule}</button>
            <button className="btn-primary flex-1" disabled={busy || !post.content.trim()} onClick={() => submitPost('publish_now')}>{ac.publishNow}</button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
