'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { TableSkeleton } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';

type Appearance = {
  tokens: Record<string, string>;
  hero: { titleAr: string; titleEn: string; bodyAr: string; bodyEn: string; image: string | null; visible: boolean };
  banners: { id: string; titleAr: string; titleEn: string; href: string; visible: boolean; position: number }[];
  sections: { id: string; label: string; visible: boolean; position: number }[];
  version: number;
};
type Warnings = { pair: string; ratio: number; level: string }[];
type VersionRow = { id: string; versionNo: number; note: string | null; createdAt: string; actorName: string | null };

const TOKEN_GROUPS: { labelAr: string; keys: [string, string][] }[] = [
  { labelAr: 'الألوان الأساسية', keys: [['primary', 'الأساسي'], ['secondary', 'الثانوي'], ['accent', 'التمييز'], ['offerBadge', 'شارة العرض']] },
  { labelAr: 'الخلفيات والبطاقات', keys: [['background', 'الخلفية'], ['surface', 'السطح'], ['cardBackground', 'خلفية البطاقة'], ['cardBorder', 'حدود البطاقة'], ['border', 'الحدود']] },
  { labelAr: 'النصوص', keys: [['text', 'نص أساسي'], ['textMuted', 'نص ثانوي'], ['heroText', 'نص الهيرو']] },
  { labelAr: 'الأزرار والهيرو', keys: [['button', 'زر'], ['buttonText', 'نص الزر'], ['heroBackground', 'خلفية الهيرو']] },
];

export default function AppearanceClient({ rtl }: { rtl: boolean }) {
  const [draft, setDraft] = useState<Appearance | null>(null);
  const [published, setPublished] = useState<Appearance | null>(null);
  const [warnings, setWarnings] = useState<Warnings>([]);
  const [dirty, setDirty] = useState(false);
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ published: Appearance | null; draft: Appearance | null; draftWarnings: Warnings; dirty: boolean; versions: VersionRow[] }>('/api/v1/admin/store/appearance');
      setDraft(res.draft); setPublished(res.published); setWarnings(res.draftWarnings); setDirty(res.dirty); setVersions(res.versions);
    } catch (e) { toast(errCode(e), 'err'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function saveDraft() {
    if (!draft) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ warnings: Warnings }>('/api/v1/admin/store/appearance', { method: 'PUT', body: JSON.stringify({ tokens: draft.tokens, hero: draft.hero, banners: draft.banners, sections: draft.sections }) });
      setWarnings(res.warnings);
      toast(rtl ? 'حُفظت المسودة' : 'Draft saved');
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }
  async function publish() {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/store/appearance', { method: 'POST', body: JSON.stringify({ action: 'publish' }) });
      toast(rtl ? 'تم النشر — يظهر للمتجر فورًا' : 'Published — live on the store');
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }
  async function restore(v: number) {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/store/appearance', { method: 'POST', body: JSON.stringify({ action: 'restore', versionNo: v }) });
      toast(rtl ? `استُعيدت النسخة ${v} إلى المسودة — راجع ثم انشر` : `Version ${v} restored to draft — review then publish`);
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  const t = (ar: string, en: string) => (rtl ? ar : en);
  const setToken = (k: string, v: string) => { if (draft) setDraft({ ...draft, tokens: { ...draft.tokens, [k]: v } }); };

  return (
    <div>
      <ToastHost />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-ink-900">{t('مظهر المتجر', 'Store appearance')}</h1>
          <p className="tiny-note mt-0.5">{t('مسار: مسودة → معاينة → نشر → استعادة نسخة. تحذيرات التباين (WCAG) تظهر قبل النشر.', 'Draft → Preview → Publish → Restore. WCAG contrast warnings shown before publish.')}</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-outline btn-sm" onClick={saveDraft} disabled={busy}>{t('حفظ المسودة', 'Save draft')}</button>
          <button className="btn-primary btn-sm" onClick={publish} disabled={busy || !dirty}>{t('نشر', 'Publish')}</button>
        </div>
      </div>

      {dirty && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">{t('توجد مسودة غير منشورة — استخدم المعاينة عبر صفحة المتجر ثم انشر.', 'Unpublished draft exists — preview via the store page, then publish.')}</p>}

      {warnings.length > 0 && (
        <div className="mt-3 rounded-lg bg-red-50 p-3">
          <p className="text-sm font-black text-red-700">{t('تحذيرات تباين الوصولية (WCAG):', 'Accessibility contrast warnings (WCAG):')}</p>
          <ul className="mt-1 space-y-0.5">
            {warnings.map((w) => (
              <li key={w.pair} className="text-xs font-bold text-red-600">{w.pair} — {w.ratio}:1 {w.level === 'AA_FAIL' ? t('(أقل من الحد المطلوب 3:1)', '(below 3:1)') : t('(يصلح للنص الكبير فقط — أقل من 4.5:1)', '(large text only — below 4.5:1)')}</li>
            ))}
          </ul>
        </div>
      )}

      {!draft ? <div className="card mt-4"><TableSkeleton rows={4} cols={4} /></div> : (
        <>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {TOKEN_GROUPS.map((g) => (
              <div key={g.labelAr} className="card p-4">
                <p className="text-sm font-black">{t(g.labelAr, g.labelAr)}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {g.keys.map(([k, label]) => (
                    <label key={k} className="flex items-center gap-2">
                      <input type="color" value={draft.tokens[k] ?? '#000000'} onChange={(e) => setToken(k, e.target.value)} className="h-8 w-10 cursor-pointer rounded" aria-label={label} />
                      <span className="text-xs font-bold">{label} <span className="num tiny-note" dir="ltr">{draft.tokens[k]}</span></span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="card mt-4 p-4">
            <p className="text-sm font-black">{t('الهيرو', 'Hero')}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <input className="input" value={draft.hero.titleAr} onChange={(e) => setDraft({ ...draft, hero: { ...draft.hero, titleAr: e.target.value } })} placeholder={t('عنوان الهيرو (عربي)', 'Hero title (AR)')} />
              <input className="input" dir="ltr" value={draft.hero.titleEn} onChange={(e) => setDraft({ ...draft, hero: { ...draft.hero, titleEn: e.target.value } })} placeholder="Hero title (EN)" />
              <textarea className="input" rows={2} value={draft.hero.bodyAr} onChange={(e) => setDraft({ ...draft, hero: { ...draft.hero, bodyAr: e.target.value } })} placeholder={t('النص (عربي)', 'Body (AR)')} />
              <textarea className="input" dir="ltr" rows={2} value={draft.hero.bodyEn} onChange={(e) => setDraft({ ...draft, hero: { ...draft.hero, bodyEn: e.target.value } })} placeholder="Body (EN)" />
              <label className="flex items-center gap-2"><input type="checkbox" checked={draft.hero.visible} onChange={(e) => setDraft({ ...draft, hero: { ...draft.hero, visible: e.target.checked } })} /><span className="text-sm font-bold">{t('إظهار الهيرو', 'Show hero')}</span></label>
            </div>
          </div>

          <div className="card mt-4 p-4">
            <p className="text-sm font-black">{t('ترتيب وإظهار الأقسام', 'Section visibility & ordering')}</p>
            <ul className="mt-2 space-y-2">
              {draft.sections.sort((a, b) => a.position - b.position).map((s, i) => (
                <li key={s.id} className="flex items-center justify-between rounded-lg border border-ink-100 p-2">
                  <span className="text-sm font-bold">{s.label}</span>
                  <span className="flex items-center gap-2">
                    <button className="chip" onClick={() => {
                      const arr = [...draft.sections];
                      if (i > 0) { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; setDraft({ ...draft, sections: arr.map((x, idx) => ({ ...x, position: idx })) }); }
                    }}>↑</button>
                    <button className="chip" onClick={() => {
                      const arr = [...draft.sections];
                      if (i < arr.length - 1) { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; setDraft({ ...draft, sections: arr.map((x, idx) => ({ ...x, position: idx })) }); }
                    }}>↓</button>
                    <label className="flex items-center gap-1 text-xs font-bold">
                      <input type="checkbox" checked={s.visible} onChange={(e) => setDraft({ ...draft, sections: draft.sections.map((x) => x.id === s.id ? { ...x, visible: e.target.checked } : x) })} />
                      {t('مرئي', 'Visible')}
                    </label>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="card mt-4 p-4">
            <p className="text-sm font-black">{t('نسخ المنشور (استعادة)', 'Published versions (restore)')}</p>
            <ul className="mt-2 space-y-1">
              {versions.map((v) => (
                <li key={v.id} className="flex items-center justify-between rounded-lg border border-ink-100 p-2 text-sm">
                  <span>V{v.versionNo} · {new Date(v.createdAt).toLocaleString('ar-SA-u-nu-latn')} · {v.actorName ?? ''}</span>
                  <button className="btn-ghost btn-sm" onClick={() => restore(v.versionNo)} disabled={busy}>{t('استعادة إلى المسودة', 'Restore to draft')}</button>
                </li>
              ))}
              {versions.length === 0 && <p className="tiny-note">{t('لا نسخ منشورة بعد', 'No published versions yet')}</p>}
            </ul>
          </div>

          {/* Live preview */}
          <div className="card mt-4 p-4">
            <p className="text-sm font-black">{t('معاينة سريعة (بألوان المسودة)', 'Quick preview (draft colors)')}</p>
            <div className="mt-2 rounded-xl p-4" style={{ background: draft.tokens.heroBackground, color: draft.tokens.heroText }}>
              <p className="text-lg font-black">{draft.hero.titleAr}</p>
              <p className="text-xs opacity-80">{draft.hero.bodyAr}</p>
              <button className="mt-2 rounded-lg px-3 py-1.5 text-xs font-black" style={{ background: draft.tokens.button, color: draft.tokens.buttonText }}>{t('زر تجريبي', 'Sample button')}</button>
            </div>
            <div className="mt-2 rounded-xl border p-3" style={{ background: draft.tokens.cardBackground, borderColor: draft.tokens.cardBorder, color: draft.tokens.text }}>
              <p className="text-sm font-black">بطاقة منتج</p>
              <p className="text-xs" style={{ color: draft.tokens.textMuted }}>{t('وصف مختصر للمنتج', 'Short product description')}</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
