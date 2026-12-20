'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { dateTimeStr } from '@/lib/format';
import { Badge, Dialog, EmptyState, ErrorState, Field, Pagination, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';
import RichTextEditor from '@/components/admin/rich-text-editor';
import MediaPicker, { type MediaAsset } from '@/components/admin/media-picker';

type Section = {
  id: string; pageId: string; type: string; titleAr: string | null; titleEn: string | null;
  bodyAr: string | null; bodyEn: string | null; data: string | null; position: number; hidden: boolean;
};
type Page = {
  id: string; slug: string; titleAr: string; titleEn: string; status: string; publishedAt: string | null;
  seoTitle: string | null; seoDescription: string | null; ogTitle: string | null; ogDescription: string | null;
  ogImageId: string | null; updatedAt: string;
  sections: Section[];
};
type PagesResponse = { items: Page[]; page: number; pageSize: number; total: number };
type VersionRow = { id: string; versionNo: number; note: string | null; actorName: string | null; createdAt: string };

const SECTION_TYPES = ['hero', 'text', 'features', 'faq', 'cta', 'cards'] as const;

export default function ContentClient({ d, locale }: { d: Dict; locale: string }) {
  const ac = d.ac;
  const rtl = locale === 'ar';
  const [pages, setPages] = useState<PagesResponse | null>(null);
  const [pageParam, setPageParam] = useState(1);
  const [selected, setSelected] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [newPage, setNewPage] = useState({ slug: '', titleAr: '', titleEn: '' });
  const [pickerFor, setPickerFor] = useState<string | null>(null); // ogImage | sectionId
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async (p = pageParam) => {
    setError(null);
    try { setPages(await apiFetch<PagesResponse>(`/api/v1/admin/cms/pages?page=${p}&pageSize=10`)); }
    catch (e) { setError(errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
  }, [d, pageParam]);

  const openPage = useCallback(async (id: string) => {
    try { setSelected(await apiFetch<Page>(`/api/v1/admin/cms/pages/${id}`)); setExpanded(null); }
    catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
  }, [d]);

  useEffect(() => { load(pageParam); }, [load, pageParam]);

  async function createPage() {
    setBusy(true);
    try {
      const created = await apiFetch<{ id: string }>('/api/v1/admin/cms/pages', { method: 'POST', body: JSON.stringify(newPage) });
      toast(d.common.saved);
      setShowCreate(false);
      setNewPage({ slug: '', titleAr: '', titleEn: '' });
      await load(1);
      await openPage(created.id);
    } catch (e) {
      toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err');
    } finally { setBusy(false); }
  }

  async function patchPage(id: string, data: Record<string, unknown>, msg?: string) {
    setBusy(true);
    try {
      const updated = await apiFetch<Page>(`/api/v1/admin/cms/pages/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
      setSelected(updated);
      toast(msg ?? d.common.saved);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function publishAction(id: string, action: 'publish' | 'unpublish') {
    setBusy(true);
    try {
      const res = await apiFetch<{ status: string }>(`/api/v1/admin/cms/pages/${id}/publish`, { method: 'POST', body: JSON.stringify({ action }) });
      setSelected((s) => (s && s.id === id ? { ...s, status: res.status } : s));
      toast(action === 'publish' ? ac.pagePublished : d.common.saved);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function deletePage(id: string) {
    if (!window.confirm(ac.confirmDelete)) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/cms/pages/${id}`, { method: 'DELETE' });
      setSelected(null);
      toast(d.common.deleted);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function addSection(pageId: string, type: string) {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/cms/sections', { method: 'POST', body: JSON.stringify({ pageId, type }) });
      await openPage(pageId);
      toast(d.common.saved);
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function patchSection(sec: Section, data: Record<string, unknown>) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/cms/sections/${sec.id}`, { method: 'PATCH', body: JSON.stringify(data) });
      if (selected) await openPage(selected.id);
      toast(d.common.saved);
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function deleteSection(sec: Section) {
    if (!window.confirm(ac.confirmDelete)) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/cms/sections/${sec.id}`, { method: 'DELETE' });
      if (selected) await openPage(selected.id);
      toast(d.common.deleted);
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function openVersions(pageId: string) {
    try {
      const res = await apiFetch<{ versions: VersionRow[] }>(`/api/v1/admin/settings/versions?entity=CmsPage&entityId=${pageId}`);
      setVersions(res.versions); setShowVersions(true);
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
  }

  // NOTE: page version restore is done via the page PATCH endpoint with snapshot values.
  async function restoreVersion(pageId: string, versionNo: number) {
    if (!window.confirm(ac.restoreConfirm)) return;
    try {
      // Fetch snapshot content from the versions endpoint (append-only history).
      const res = await apiFetch<{ versions: { versionNo: number; snapshot: string }[] }>(`/api/v1/admin/settings/versions?entity=CmsPage&entityId=${pageId}`);
      const target = res.versions.find((x) => x.versionNo === versionNo);
      if (!target) return;
      const data = JSON.parse(target.snapshot) as Partial<Page>;
      await apiFetch(`/api/v1/admin/cms/pages/${pageId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          titleAr: data.titleAr, titleEn: data.titleEn, slug: data.slug,
          seoTitle: data.seoTitle ?? '', seoDescription: data.seoDescription ?? '',
          ogTitle: data.ogTitle ?? '', ogDescription: data.ogDescription ?? '',
        }),
      });
      toast(d.common.saved);
      await openPage(pageId);
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
  }

  function parseData(sec: Section): Record<string, unknown> {
    try { return sec.data ? (JSON.parse(sec.data) as Record<string, unknown>) : {}; } catch { return {}; }
  }


  // ---------- Editor view ----------
  if (selected) {
    return (
      <div className="space-y-6">
        <div className="ac-toolbar">
          <div>
            <button className="btn-ghost btn-sm mb-2" onClick={() => { setSelected(null); load(); }}>← {d.common.back}</button>
            <h1 className="page-title">{selected.titleAr}</h1>
            <p className="page-sub" dir="ltr">/p/{selected.slug}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={selected.status === 'PUBLISHED' ? 'green' : 'amber'}>{selected.status === 'PUBLISHED' ? ac.published : ac.draft}</Badge>
            <button className="btn-ghost btn-sm" onClick={() => openVersions(selected.id)}>{ac.versions}</button>
            {selected.status === 'PUBLISHED' ? (
              <>
                <Link href={`/p/${selected.slug}`} target="_blank" className="btn-ghost btn-sm">{ac.publicUrl} ↗</Link>
                <button className="btn-ghost btn-sm" disabled={busy} onClick={() => publishAction(selected.id, 'unpublish')}>{ac.unpublish}</button>
              </>
            ) : (
              <button className="btn-primary btn-sm" disabled={busy || selected.sections.length === 0} onClick={() => publishAction(selected.id, 'publish')}>{ac.publish}</button>
            )}
            <button className="btn-danger btn-sm" disabled={busy} onClick={() => deletePage(selected.id)}>{d.common.delete}</button>
          </div>
        </div>

        {/* Page meta + SEO */}
        <section className="card">
          <div className="ac-section-title"><h2 className="font-extrabold text-ink-900">{ac.seoPerPage} · {d.common.details}</h2></div>
          <div className="grid gap-4 px-5 py-4 md:grid-cols-2">
            <Field label={ac.titleAr}>
              <input className="input" value={selected.titleAr} onChange={(e) => setSelected({ ...selected, titleAr: e.target.value })} />
            </Field>
            <Field label={ac.titleEn}>
              <input className="input" value={selected.titleEn} onChange={(e) => setSelected({ ...selected, titleEn: e.target.value })} />
            </Field>
            <Field label={ac.slug}>
              <input className="input" dir="ltr" value={selected.slug} onChange={(e) => setSelected({ ...selected, slug: e.target.value })} />
            </Field>
            <Field label={ac.seoMetaTitle}>
              <input className="input" value={selected.seoTitle ?? ''} onChange={(e) => setSelected({ ...selected, seoTitle: e.target.value })} />
            </Field>
            <Field label={ac.seoMetaDesc}>
              <textarea className="textarea" value={selected.seoDescription ?? ''} onChange={(e) => setSelected({ ...selected, seoDescription: e.target.value })} />
            </Field>
            <Field label={ac.ogTitle}>
              <input className="input" value={selected.ogTitle ?? ''} onChange={(e) => setSelected({ ...selected, ogTitle: e.target.value })} />
            </Field>
            <Field label={ac.ogDesc}>
              <textarea className="textarea" value={selected.ogDescription ?? ''} onChange={(e) => setSelected({ ...selected, ogDescription: e.target.value })} />
            </Field>
            <Field label={ac.ogImage}>
              <div className="flex items-center gap-2">
                {selected.ogImageId ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/v1/media/${selected.ogImageId}/raw`} alt="" className="h-10 w-16 rounded object-cover" />
                    <button className="btn-ghost btn-sm" onClick={() => setSelected({ ...selected, ogImageId: null })}>{ac.removeSelection}</button>
                  </>
                ) : (
                  <button className="btn-ghost btn-sm" onClick={() => setPickerFor('ogImage')}>{ac.selectImage}</button>
                )}
              </div>
            </Field>
          </div>
          <div className="border-t border-ink-100 px-5 py-3">
            <button className="btn-primary btn-sm" disabled={busy} onClick={() => patchPage(selected.id, {
              titleAr: selected.titleAr, titleEn: selected.titleEn, slug: selected.slug,
              seoTitle: selected.seoTitle ?? '', seoDescription: selected.seoDescription ?? '',
              ogTitle: selected.ogTitle ?? '', ogDescription: selected.ogDescription ?? '',
              ogImageId: selected.ogImageId ?? '',
            })}>{d.common.save}</button>
          </div>
        </section>

        {/* Sections */}
        <section className="card">
          <div className="ac-section-title">
            <h2 className="font-extrabold text-ink-900">{ac.sections}</h2>
            <div className="flex flex-wrap gap-1.5">
              {SECTION_TYPES.map((t) => (
                <button key={t} className="btn-ghost btn-sm" disabled={busy} onClick={() => addSection(selected.id, t)}>+ {sectionLabel(t)}</button>
              ))}
            </div>
          </div>
          {selected.sections.length === 0 ? <EmptyState title={ac.emptyPage} /> : (
            <div className="divide-y divide-ink-100">
              {selected.sections.map((sec, i) => (
                <div key={sec.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="num flex h-7 w-7 items-center justify-center rounded-full bg-ink-100 text-xs font-black">{i + 1}</span>
                      <Badge tone="gray">{sectionLabel(sec.type)}</Badge>
                      {sec.hidden ? <Badge tone="amber">{ac.hide}</Badge> : null}
                      <span className="text-sm font-bold text-ink-800">{sec.titleAr || sec.titleEn || ''}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <button className="btn-ghost btn-sm" disabled={busy || i === 0} onClick={() => patchSection(sec, { move: 'up' })}>{rtl ? '↑' : '↑'}</button>
                      <button className="btn-ghost btn-sm" disabled={busy || i === selected.sections.length - 1} onClick={() => patchSection(sec, { move: 'down' })}>↓</button>
                      <button className="btn-ghost btn-sm" onClick={() => setExpanded(expanded === sec.id ? null : sec.id)}>{expanded === sec.id ? '▲' : '▼'}</button>
                      <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patchSection(sec, { duplicate: true })}>{ac.duplicateSection}</button>
                      <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patchSection(sec, { hidden: !sec.hidden })}>{sec.hidden ? ac.show : ac.hide}</button>
                      <button className="btn-danger btn-sm" disabled={busy} onClick={() => deleteSection(sec)}>{d.common.delete}</button>
                    </div>
                  </div>

                  {expanded === sec.id ? (
                    <div className="mt-4 space-y-4 rounded-xl bg-ink-50 p-4">
                      <div className="grid gap-3 md:grid-cols-2">
                        <Field label={ac.titleAr}>
                          <input className="input" value={sec.titleAr ?? ''} onChange={(e) => setSelected({ ...selected, sections: selected.sections.map((x) => (x.id === sec.id ? { ...x, titleAr: e.target.value } : x)) })} />
                        </Field>
                        <Field label={ac.titleEn}>
                          <input className="input" value={sec.titleEn ?? ''} onChange={(e) => setSelected({ ...selected, sections: selected.sections.map((x) => (x.id === sec.id ? { ...x, titleEn: e.target.value } : x)) })} />
                        </Field>
                      </div>
                      <Field label={ac.bodyAr}>
                        <RichTextEditor rtl value={sec.bodyAr ?? ''} d={d} onChange={(html) => setSelected({ ...selected, sections: selected.sections.map((x) => (x.id === sec.id ? { ...x, bodyAr: html } : x)) })} />
                      </Field>
                      <Field label={ac.bodyEn}>
                        <RichTextEditor rtl={false} value={sec.bodyEn ?? ''} d={d} onChange={(html) => setSelected({ ...selected, sections: selected.sections.map((x) => (x.id === sec.id ? { ...x, bodyEn: html } : x)) })} />
                      </Field>
                      {['hero', 'cta'].includes(sec.type) ? (
                        <div className="grid gap-3 md:grid-cols-3">
                          <Field label="CTA">
                            <input className="input" value={String(parseData(sec).ctaLabel ?? '')}
                              onChange={(e) => setSelected({ ...selected, sections: selected.sections.map((x) => (x.id === sec.id ? { ...x, data: JSON.stringify({ ...parseData(x), ctaLabel: e.target.value }) } : x)) })} />
                          </Field>
                          <Field label="CTA Link">
                            <input className="input" dir="ltr" value={String(parseData(sec).ctaHref ?? '')}
                              onChange={(e) => setSelected({ ...selected, sections: selected.sections.map((x) => (x.id === sec.id ? { ...x, data: JSON.stringify({ ...parseData(x), ctaHref: e.target.value }) } : x)) })} />
                          </Field>
                          <Field label={ac.ogImage}>
                            {parseData(sec).imageId ? (
                              <button className="btn-ghost btn-sm" onClick={() => patchSection(sec, { data: { ...parseData(sec), imageId: '' } })}>{ac.removeSelection}</button>
                            ) : (
                              <button className="btn-ghost btn-sm" onClick={() => setPickerFor(sec.id)}>{ac.selectImage}</button>
                            )}
                          </Field>
                        </div>
                      ) : null}
                      {['features', 'faq', 'cards'].includes(sec.type) ? <ItemsEditor sec={sec} onLocal={(items) => setSelected({ ...selected, sections: selected.sections.map((x) => (x.id === sec.id ? { ...x, data: JSON.stringify({ ...parseData(x), items }) } : x)) })} d={d} rtl={rtl} /> : null}
                      <div className="flex justify-end">
                        <button className="btn-primary btn-sm" disabled={busy} onClick={() => patchSection(sec, {
                          titleAr: sec.titleAr, titleEn: sec.titleEn, bodyAr: sec.bodyAr ?? '', bodyEn: sec.bodyEn ?? '', data: parseData(sec),
                        })}>{d.common.save}</button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>

        <MediaPicker
          open={pickerFor !== null}
          onClose={() => setPickerFor(null)}
          d={d}
          onSelect={(asset: MediaAsset | null) => {
            if (!asset) return;
            if (pickerFor === 'ogImage') { setSelected({ ...selected, ogImageId: asset.id }); patchPage(selected.id, { ogImageId: asset.id }); }
            else if (pickerFor) {
              const sec = selected.sections.find((x) => x.id === pickerFor);
              if (sec) patchSection(sec, { data: { ...parseData(sec), imageId: asset.id } });
            }
          }}
        />

        {/* Versions */}
        <Dialog open={showVersions} title={ac.versions} onClose={() => setShowVersions(false)}>
          {versions.length === 0 ? <EmptyState title={d.states.empty} /> : (
            <table className="tbl">
              <thead><tr><th>{ac.version}</th><th>{ac.versionBy}</th><th className="text-end">{ac.auditTime}</th><th /></tr></thead>
              <tbody>
                {versions.map((v) => (
                  <tr key={v.id}>
                    <td className="num font-bold">#{v.versionNo} <span className="tiny-note">{v.note}</span></td>
                    <td className="text-xs">{v.actorName ?? '—'}</td>
                    <td className="text-end text-xs text-ink-700/60">{dateTimeStr(v.createdAt, locale)}</td>
                    <td className="text-end"><button className="btn-ghost btn-sm" onClick={() => restoreVersion(selected.id, v.versionNo)}>{ac.restore}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Dialog>
      </div>
    );
  }

  // ---------- List view ----------
  return (
    <div className="space-y-6">
      <div className="ac-toolbar">
        <div>
          <h1 className="page-title">{ac.navContent}</h1>
          <p className="page-sub">{ac.centerSub}</p>
        </div>
        <button className="btn-primary" onClick={() => setShowCreate(true)}>+ {ac.newPage}</button>
      </div>

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
        : !pages ? <div className="card"><TableSkeleton rows={6} cols={5} /></div>
        : pages.items.length === 0 ? <div className="card"><EmptyState title={d.states.empty} hint={ac.newPage} /></div>
        : (
          <div className="card overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{ac.titleAr}</th><th>{ac.slug}</th><th>{d.common.status}</th>
                  <th className="text-end">{ac.sections}</th><th className="text-end">{d.common.date}</th><th className="text-end">{d.common.actions}</th>
                </tr>
              </thead>
              <tbody>
                {pages.items.map((p) => (
                  <tr key={p.id}>
                    <td className="font-bold">{p.titleAr}</td>
                    <td className="num text-xs" dir="ltr">{p.slug}</td>
                    <td><Badge tone={p.status === 'PUBLISHED' ? 'green' : 'amber'}>{p.status === 'PUBLISHED' ? ac.published : ac.draft}</Badge></td>
                    <td className="num text-end">{p.sections.length}</td>
                    <td className="text-end text-xs text-ink-700/60">{dateTimeStr(p.updatedAt, locale)}</td>
                    <td className="text-end">
                      <button className="btn-ghost btn-sm" onClick={() => openPage(p.id)}>{d.common.edit}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={pages.page} pageSize={pages.pageSize} total={pages.total}
              onPage={setPageParam}
              labels={{ prev: d.common.prev, next: d.common.next, showing: d.common.showing, of: d.common.of, results: d.common.results }} />
          </div>
        )}

      <Dialog open={showCreate} title={ac.newPage} onClose={() => setShowCreate(false)}>
        <div className="space-y-4">
          <Field label={ac.slug}><input className="input" dir="ltr" placeholder="about-us" value={newPage.slug} onChange={(e) => setNewPage({ ...newPage, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} /></Field>
          <Field label={ac.titleAr}><input className="input" value={newPage.titleAr} onChange={(e) => setNewPage({ ...newPage, titleAr: e.target.value })} /></Field>
          <Field label={ac.titleEn}><input className="input" value={newPage.titleEn} onChange={(e) => setNewPage({ ...newPage, titleEn: e.target.value })} /></Field>
          <button className="btn-primary w-full" disabled={busy || !newPage.slug || newPage.titleAr.length < 2 || newPage.titleEn.length < 2} onClick={createPage}>{d.common.save}</button>
        </div>
      </Dialog>
    </div>
  );

  function sectionLabel(t: string): string {
    const map: Record<string, string> = { hero: ac.sectionHero, text: ac.sectionText, features: ac.sectionFeatures, faq: ac.sectionFaq, cta: ac.sectionCta, cards: ac.sectionCards };
    return map[t] ?? t;
  }
}

/** Items editor for features/faq/cards sections. */
function ItemsEditor({ sec, onLocal, d, rtl: _rtl }: { sec: Section; onLocal: (items: Record<string, string>[]) => void; d: Dict; rtl: boolean }) {
  const ac = d.ac;
  const parsed = (() => { try { return sec.data ? (JSON.parse(sec.data) as Record<string, unknown>) : {}; } catch { return {}; } })();
  const items = (Array.isArray(parsed.items) ? parsed.items : []) as Record<string, string>[];
  const isFaq = sec.type === 'faq';

  function update(i: number, key: string, value: string) {
    const next = items.map((it, idx) => (idx === i ? { ...it, [key]: value } : it));
    onLocal(next);
  }

  return (
    <div className="space-y-3">
      <p className="text-xs font-bold text-ink-700">{ac.features} ({items.length})</p>
      {items.map((it, i) => (
        <div key={i} className="grid gap-2 rounded-xl border border-ink-100 bg-white p-3 md:grid-cols-2">
          {isFaq ? (
            <>
              <input className="input" placeholder="سؤال (AR)" value={it.qAr ?? ''} onChange={(e) => update(i, 'qAr', e.target.value)} />
              <input className="input" placeholder="Question (EN)" value={it.qEn ?? ''} onChange={(e) => update(i, 'qEn', e.target.value)} />
              <textarea className="textarea" placeholder="جواب (AR)" value={it.aAr ?? ''} onChange={(e) => update(i, 'aAr', e.target.value)} />
              <textarea className="textarea" placeholder="Answer (EN)" value={it.aEn ?? ''} onChange={(e) => update(i, 'aEn', e.target.value)} />
            </>
          ) : (
            <>
              <input className="input" placeholder="عنوان (AR)" value={it.titleAr ?? ''} onChange={(e) => update(i, 'titleAr', e.target.value)} />
              <input className="input" placeholder="Title (EN)" value={it.titleEn ?? ''} onChange={(e) => update(i, 'titleEn', e.target.value)} />
              <textarea className="textarea" placeholder="وصف (AR)" value={it.descAr ?? ''} onChange={(e) => update(i, 'descAr', e.target.value)} />
              <textarea className="textarea" placeholder="Description (EN)" value={it.descEn ?? ''} onChange={(e) => update(i, 'descEn', e.target.value)} />
              {sec.type === 'features' ? (
                <input className="input" placeholder="icon path (SVG d)" value={it.icon ?? ''} onChange={(e) => update(i, 'icon', e.target.value)} />
              ) : null}
            </>
          )}
          <div className="flex items-end justify-end gap-1 md:col-span-2">
            <button className="btn-ghost btn-sm" onClick={() => onLocal(items.filter((_, idx) => idx !== i))}>{d.common.delete}</button>
          </div>
        </div>
      ))}
      <button className="btn-ghost btn-sm" onClick={() => onLocal([...items, isFaq ? { qAr: '', qEn: '', aAr: '', aEn: '' } : { titleAr: '', titleEn: '', descAr: '', descEn: '' }])}>
        + {d.common.add}
      </button>
    </div>
  );
}
