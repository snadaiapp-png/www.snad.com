'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { TableSkeleton } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';

type Settings = { paymentsMode: string; customerNotesMax: number; defaultCurrency: string; whatsappNumber: string; quoteFallbackCheckout: boolean; rfqEnabled: boolean; termsVersion: number };

export default function StoreSettingsClient({ rtl, canManage }: { rtl: boolean; canManage: boolean }) {
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setS(await apiFetch<Settings>('/api/v1/admin/store/settings')); }
    catch (e) { toast(errCode(e), 'err'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save() {
    if (!s) return;
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/store/settings', {
        method: 'PUT',
        body: JSON.stringify({
          customerNotesMax: s.customerNotesMax, defaultCurrency: s.defaultCurrency,
          whatsappNumber: s.whatsappNumber, quoteFallbackCheckout: s.quoteFallbackCheckout,
          rfqEnabled: s.rfqEnabled,
          termsVersion: s.termsVersion,
        }),
      });
      toast(rtl ? 'حُفظت الإعدادات (PAYMENTS=OFF محفوظ بالحوكمة)' : 'Settings saved (PAYMENTS=OFF governance-locked)');
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  const t = (ar: string, en: string) => (rtl ? ar : en);

  return (
    <div>
      <ToastHost />
      <h1 className="text-xl font-black text-ink-900">{t('إعدادات المتجر', 'Store settings')}</h1>
      <p className="tiny-note mt-0.5">{t('تشغيل المتجر كاملًا من اللوحة دون تعديل الكود.', 'Run the whole store from the panel — no source-code edits.')}</p>
      {!s ? <div className="card mt-4"><TableSkeleton rows={3} cols={3} /></div> : (
        <div className="card mt-4 grid max-w-xl gap-3 p-4">
          <label><span className="label">{t('الحد الأقصى لملاحظات العميل (حرفًا)', 'Customer notes max length')}</span>
            <input type="number" className="input" value={s.customerNotesMax} onChange={(e) => setS({ ...s, customerNotesMax: Number(e.target.value) })} disabled={!canManage} />
          </label>
          <label><span className="label">{t('رقم واتساب (استفسارات المنتج)', 'WhatsApp number (product inquiries)')}</span>
            <input className="input" dir="ltr" value={s.whatsappNumber} onChange={(e) => setS({ ...s, whatsappNumber: e.target.value })} disabled={!canManage} />
          </label>
          <label><span className="label">{t('العملة الافتراضية للعرض', 'Default display currency')}</span>
            <select className="select" value={s.defaultCurrency} onChange={(e) => setS({ ...s, defaultCurrency: e.target.value })} disabled={!canManage}>
              {['SAR', 'USD', 'AED', 'EUR', 'GBP'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label><span className="label">{t('نسخة الشروط المعتمدة', 'Accepted terms version')}</span>
            <input type="number" className="input" value={s.termsVersion} onChange={(e) => setS({ ...s, termsVersion: Number(e.target.value) })} disabled={!canManage} />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={s.quoteFallbackCheckout} onChange={(e) => setS({ ...s, quoteFallbackCheckout: e.target.checked })} disabled={!canManage} />
            <span className="text-sm font-bold">{t('استخدام مسار عرض السعر عند تعذر الدفع (موصى به مع PAYMENTS=OFF)', 'Quote fallback when payment unavailable (recommended with PAYMENTS=OFF)')}</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={s.rfqEnabled} onChange={(e) => setS({ ...s, rfqEnabled: e.target.checked })} disabled={!canManage} />
            <span className="text-sm font-bold">{t('تمكين طلبات عروض الأسعار (RFQ) — زر "اطلب عرض سعر" والطلبات الذكية للعروض', 'Enable quote requests (RFQ) — "Request quote" button and RFQ submissions')}</span>
          </label>
          <p className="rounded-lg bg-amber-50 p-2 text-xs font-bold text-amber-800">{t('paymentsMode محفوظ حاكميًا على OFF — لا يمكن تغييره من هذه اللوحة.', 'paymentsMode is governance-locked to OFF — not changeable from this panel.')}</p>
          <button className="btn-primary" onClick={save} disabled={busy || !canManage}>{busy ? t('جارٍ الحفظ…', 'Saving…') : t('حفظ', 'Save')}</button>
        </div>
      )}
    </div>
  );
}
