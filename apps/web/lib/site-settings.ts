/**
 * SNAD — Site settings: single source of truth for branding, contact info,
 * SEO defaults and email display config. Stored in SiteSetting, every change
 * snapshotted into EntityVersion (restore creates a NEW version, never wipes).
 */
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { createVersion } from '@/lib/versions';

export type SettingsGroup = 'branding' | 'contact' | 'seo' | 'email' | 'general';

export const SETTING_GROUPS: Record<SettingsGroup, { key: string; type: 'text' | 'media'; labelAr: string; labelEn: string }[]> = {
  branding: [
    { key: 'branding.logo.main', type: 'media', labelAr: 'الشعار الرئيسي', labelEn: 'Main logo' },
    { key: 'branding.logo.ar', type: 'media', labelAr: 'الشعار العربي', labelEn: 'Arabic logo' },
    { key: 'branding.logo.en', type: 'media', labelAr: 'الشعار الإنجليزي', labelEn: 'English logo' },
    { key: 'branding.logo.light', type: 'media', labelAr: 'شعار الخلفية الفاتحة', labelEn: 'Light background logo' },
    { key: 'branding.logo.dark', type: 'media', labelAr: 'شعار الخلفية الداكنة', labelEn: 'Dark background logo' },
    { key: 'branding.logo.compact', type: 'media', labelAr: 'الشعار المختصر', labelEn: 'Compact logo' },
    { key: 'branding.favicon', type: 'media', labelAr: 'أيقونة المتصفح', labelEn: 'Favicon' },
    { key: 'branding.appIcon', type: 'media', labelAr: 'أيقونة التطبيق', labelEn: 'App icon' },
    { key: 'branding.ogImage', type: 'media', labelAr: 'صورة المشاركة الافتراضية', labelEn: 'Default OG image' },
  ],
  contact: [
    { key: 'contact.registration', type: 'text', labelAr: 'رقم السجل التجاري', labelEn: 'Commercial registration' },
    { key: 'contact.taxStatus', type: 'text', labelAr: 'التسجيل الضريبي', labelEn: 'VAT registration' },
    { key: 'contact.vatNumber', type: 'text', labelAr: 'الرقم الضريبي', labelEn: 'VAT number' },
    { key: 'contact.privacyEmail', type: 'text', labelAr: 'بريد الخصوصية', labelEn: 'Privacy email' },
    { key: 'contact.mailDays', type: 'text', labelAr: 'حفظ البريد بالأيام', labelEn: 'Email retention days' },
    { key: 'contact.rfqDays', type: 'text', labelAr: 'حفظ طلبات العروض بالأيام', labelEn: 'Quote retention days' },
    { key: 'contact.privacyDraft', type: 'text', labelAr: 'مسودة الخصوصية', labelEn: 'Privacy draft' },
    { key: 'contact.termsDraft', type: 'text', labelAr: 'مسودة شروط العرض', labelEn: 'Quote terms draft' },
    { key: 'contact.refundDraft', type: 'text', labelAr: 'مسودة الإلغاء والاسترجاع', labelEn: 'Cancellation and refund draft' },
    { key: 'contact.companyName', type: 'text', labelAr: 'اسم المؤسسة', labelEn: 'Company name' },
    { key: 'contact.email', type: 'text', labelAr: 'البريد الإداري', labelEn: 'Admin email' },
    { key: 'contact.phone', type: 'text', labelAr: 'الهاتف', labelEn: 'Phone' },
    { key: 'contact.whatsapp', type: 'text', labelAr: 'واتساب', labelEn: 'WhatsApp' },
    { key: 'contact.address', type: 'text', labelAr: 'العنوان', labelEn: 'Address' },
    { key: 'contact.city', type: 'text', labelAr: 'المدينة', labelEn: 'City' },
    { key: 'contact.country', type: 'text', labelAr: 'الدولة', labelEn: 'Country' },
    { key: 'contact.workingHours', type: 'text', labelAr: 'ساعات العمل', labelEn: 'Working hours' },
    { key: 'contact.mapUrl', type: 'text', labelAr: 'رابط الخريطة', labelEn: 'Map URL' },
  ],
  seo: [
    { key: 'seo.defaultTitle', type: 'text', labelAr: 'عنوان الصفحة الافتراضي', labelEn: 'Default SEO title' },
    { key: 'seo.defaultDescription', type: 'text', labelAr: 'الوصف الافتراضي', labelEn: 'Default description' },
    { key: 'seo.ogTitle', type: 'text', labelAr: 'عنوان OG', labelEn: 'OG title' },
    { key: 'seo.ogDescription', type: 'text', labelAr: 'وصف OG', labelEn: 'OG description' },
  ],
  email: [
    { key: 'email.senderName', type: 'text', labelAr: 'اسم المُرسل', labelEn: 'Sender name' },
    { key: 'email.replyTo', type: 'text', labelAr: 'الرد إلى', labelEn: 'Reply-To' },
  ],
  general: [
    { key: 'general.footerNote', type: 'text', labelAr: 'ملاحظة التذييل', labelEn: 'Footer note' },
  ],
};

/** Defaults are only a fallback until the admin overrides them in the Control Center. */
export const SETTING_DEFAULTS: Record<string, string> = {
  'contact.companyName': 'سند',
  'contact.whatsapp': '966531275990',
  'contact.privacyEmail': 'snad.ai.app@gmail.com',
  'contact.mailDays': '180',
  'contact.email': 'snad.ai.app@gmail.com',
  'email.senderName': 'SNAD Website',
  'email.replyTo': 'snad.ai.app@gmail.com',
  'seo.defaultTitle': 'SNAD — سند | منصة التجارة الذكية',
  'general.footerNote': '',
};

export async function getSiteSettings(): Promise<Record<string, string>> {
  const rows = await prisma.siteSetting.findMany();
  const out: Record<string, string> = { ...SETTING_DEFAULTS };
  for (const r of rows) if (r.value !== '') out[r.key] = r.value;
  return out;
}

export async function getSettingsGroup(group: SettingsGroup): Promise<Record<string, string>> {
  const all = await getSiteSettings();
  const out: Record<string, string> = {};
  for (const def of SETTING_GROUPS[group]) out[def.key] = all[def.key] ?? '';
  return out;
}

export async function saveSettingsGroup(
  group: SettingsGroup,
  values: Record<string, string>,
  actor?: { id: string; name: string } | null,
): Promise<void> {
  if (group === 'contact') {
    await requirePermission('admin.platform');
    const checks: Record<string, RegExp> = {
      registration: /^[0-9]{10}$/, taxStatus: /^(registered|unregistered)$/,
      vatNumber: /^3[0-9]{13}3$/, whatsapp: /^\+?[1-9][0-9]{7,14}$/,
      mailDays: /^[1-9][0-9]{0,4}$/, rfqDays: /^[1-9][0-9]{0,4}$/,
      email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, privacyEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    };
    for (const [field, pattern] of Object.entries(checks)) {
      const value = values['contact.' + field];
      if (value && !pattern.test(value)) throw new Error('INVALID_CONTACT_FIELD');
    }
    const merged = { ...await getSettingsGroup(group), ...values };
    if ((merged['contact.taxStatus'] === 'registered' && !merged['contact.vatNumber']) ||
        (merged['contact.taxStatus'] === 'unregistered' && merged['contact.vatNumber'])) throw new Error('INVALID_TAX_STATUS');
  }
  const defs = SETTING_GROUPS[group];
  const allowed = new Set(defs.map((d) => d.key));
  const before = await getSettingsGroup(group);

  for (const [key, value] of Object.entries(values)) {
    if (!allowed.has(key)) continue;
    const def = defs.find((d) => d.key === key)!;
    await prisma.siteSetting.upsert({
      where: { key },
      create: { key, value: value.slice(0, 5000), type: def.type, updatedBy: actor?.id ?? null },
      update: { value: value.slice(0, 5000), type: def.type, updatedBy: actor?.id ?? null },
    });
  }

  // Snapshot the group after the change (append-only version history).
  const after = await getSettingsGroup(group);
  await createVersion('SiteSetting', group, after, 'settings-update', actor);
  void before;
}

/** Resolve a branding media key to a servable URL (empty → null → default asset). */
export function mediaUrl(value: string | undefined | null): string | null {
  if (!value || !value.trim()) return null;
  return `/api/v1/media/${value.trim()}/raw`;
}

export async function getBrandingAssets(): Promise<Record<string, string | null>> {
  const s = await getSettingsGroup('branding');
  const out: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(s)) out[k] = mediaUrl(v);
  return out;
}
