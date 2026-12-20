'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';

type Method = { id: string; nameAr: string; nameEn: string; status: string; kind: string; blocker?: string | null };
type Settings = { paymentsMode: string; customerNotesMax: number; defaultCurrency: string; whatsappNumber: string; quoteFallbackCheckout: boolean; termsVersion: number; paymentMethods: Method[] | null };

export default function PaymentsClient({ rtl, canManage }: { rtl: boolean; canManage: boolean }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setSettings(await apiFetch<Settings>('/api/v1/admin/store/settings')); }
    catch (e) { toast(errCode(e), 'err'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function toggleOffline(m: Method) {
    if (!settings?.paymentMethods || !canManage) return;
    setBusy(true);
    try {
      const next = settings.paymentMethods.map((x) => x.id === m.id ? { ...x, status: x.status === 'ENABLED' ? 'DISABLED' : 'ENABLED' } : x);
      await apiFetch('/api/v1/admin/store/settings', { method: 'PUT', body: JSON.stringify({ paymentMethods: next }) });
      toast(rtl ? 'تم التحديث (مسجل بالتدقيق)' : 'Updated (audited)');
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  const t = (ar: string, en: string) => (rtl ? ar : en);

  return (
    <div>
      <ToastHost />
      <h1 className="text-xl font-black text-ink-900">{t('تنسيق المدفوعات', 'Payment orchestration')}</h1>
      <div className="mt-3 rounded-xl bg-amber-50 p-4">
        <p className="text-sm font-black text-amber-800">{t('المفتاح الحاكم: PAYMENTS = OFF', 'Governance switch: PAYMENTS = OFF')}</p>
        <p className="tiny-note mt-1 text-amber-700">{t('لا تُنفَّذ أي معاملة إلكترونية حقيقية. تفعيل أي بوابة يتطلب: اجتياز فحوص الحوكمة والأمان + بيانات اعتماد بوابة معتمدة + تفويض مستقل صريح. لا يظهر أي "نجاح دفع" وهمي أبدًا.', 'No real online transaction runs. Enabling any gateway requires governance/security clearance + gateway credentials + explicit separate authorization. Fake payment success is never shown.')}</p>
      </div>
      {!settings ? <div className="card mt-4"><TableSkeleton rows={3} cols={3} /></div> : (
        <>
          <div className="card mt-4 overflow-x-auto p-0">
            <table className="table">
              <thead><tr><th>{t('الطريقة', 'Method')}</th><th>{t('النوع', 'Kind')}</th><th>{t('الحالة', 'Status')}</th><th>{t('الملاحظات', 'Notes')}</th><th>{t('إجراء', 'Action')}</th></tr></thead>
              <tbody>
                {(settings.paymentMethods ?? []).map((m) => (
                  <tr key={m.id}>
                    <td className="font-bold">{rtl ? m.nameAr : m.nameEn}</td>
                    <td>{m.kind === 'OFFLINE' ? t('يدوي', 'Offline') : 'GATEWAY'}</td>
                    <td><Badge tone={m.status === 'ENABLED' ? 'green' : m.status === 'NOT_CONNECTED' ? 'red' : 'gray'}>{m.status}</Badge></td>
                    <td className="tiny-note">{m.blocker ?? (m.kind === 'OFFLINE' ? t('لا معالجة إلكترونية — تسوية يدوية', 'No electronic processing — manual settlement') : '')}</td>
                    <td>
                      {m.kind === 'OFFLINE' && canManage ? (
                        <button className="btn-ghost btn-sm" disabled={busy} onClick={() => toggleOffline(m)}>{m.status === 'ENABLED' ? t('تعطيل', 'Disable') : t('تفعيل', 'Enable')}</button>
                      ) : (
                        <span className="tiny-note">{t('مقفل بالحوكمة', 'Governance-locked')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tiny-note mt-2">{t('البوابات غير المتصلة (CARD/Apple Pay/Mada) تبقى NOT CONNECTED — لا يمكن تغيير حالتها من هذه اللوحة حتى وجود التفويض المستقل.', 'Gateways (CARD/Apple Pay/Mada) remain NOT CONNECTED and cannot be flipped from this panel without separate authorization.')}</p>
        </>
      )}
    </div>
  );
}
