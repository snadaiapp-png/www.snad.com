/**
 * SNAD — Store settings & appearance (§2). Published vs draft copies with
 * EntityVersion history: Draft → Preview → Publish → Restore. Contrast checker
 * emits WCAG warnings (warn — not block — per requirement).
 */
import { prisma } from '@/lib/db';

export type StoreSettings = {
  paymentsMode: 'OFF' | 'ON';
  customerNotesMax: number;
  defaultCurrency: string;
  whatsappNumber: string;
  quoteFallbackCheckout: boolean;
  /** V4.1 §3 — RFQ feature flag: gates quote-request + smart-request (UI + API). */
  rfqEnabled: boolean;
  termsVersion: number;
  paymentMethods: { id: string; nameAr: string; nameEn: string; status: string; kind: string; blocker?: string }[] | null;
};

export const DEFAULTS: StoreSettings = {
  paymentsMode: 'OFF', customerNotesMax: 500, defaultCurrency: 'SAR',
  whatsappNumber: '', quoteFallbackCheckout: true, rfqEnabled: true, termsVersion: 1, paymentMethods: null,
};

export async function getStoreSettings(_tenantId: string): Promise<StoreSettings> {
  const rows = await prisma.siteSetting.findMany({ where: { key: { in: ['store.settings', 'store.paymentMethods'] } } });
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  let s: Partial<StoreSettings> = {};
  try { s = JSON.parse(map['store.settings'] ?? '{}'); } catch { /* defaults */ }
  let pm: StoreSettings['paymentMethods'] = null;
  try { pm = JSON.parse(map['store.paymentMethods'] ?? 'null'); } catch { pm = null; }
  return { ...DEFAULTS, ...s, paymentMethods: pm };
}

export type Appearance = {
  tokens: Record<string, string>;
  hero: { titleAr: string; titleEn: string; bodyAr: string; bodyEn: string; image: string | null; visible: boolean };
  banners: { id: string; titleAr: string; titleEn: string; href: string; visible: boolean; position: number }[];
  sections: { id: string; label: string; visible: boolean; position: number }[];
  version: number;
};

const APPEARANCE_KEY = 'store.appearance';
const DRAFT_KEY = 'store.appearance.draft';

export async function getPublishedAppearance(): Promise<Appearance | null> {
  const row = await prisma.siteSetting.findUnique({ where: { key: APPEARANCE_KEY } });
  if (!row) return null;
  try { return JSON.parse(row.value) as Appearance; } catch { return null; }
}

export async function getDraftAppearance(): Promise<Appearance | null> {
  const row = await prisma.siteSetting.findUnique({ where: { key: DRAFT_KEY } });
  if (!row) return getPublishedAppearance();
  try { return JSON.parse(row.value) as Appearance; } catch { return null; }
}

async function currentPublishedVersion(): Promise<number> {
  const last = await prisma.entityVersion.findFirst({
    where: { entity: 'StoreAppearance', entityId: 'store' },
    orderBy: { versionNo: 'desc' },
    select: { versionNo: true },
  });
  return last?.versionNo ?? 0;
}

export async function saveDraft(next: Appearance, actor: string): Promise<Appearance> {
  const value = JSON.stringify(next);
  await prisma.siteSetting.upsert({
    where: { key: DRAFT_KEY },
    create: { key: DRAFT_KEY, value, type: 'json', updatedBy: actor },
    update: { value, updatedBy: actor },
  });
  return next;
}

export async function publishDraft(actor: string): Promise<Appearance | null> {
  const draft = await getDraftAppearance();
  if (!draft) return null;
  const value = JSON.stringify(draft);
  const published = await prisma.siteSetting.upsert({
    where: { key: APPEARANCE_KEY },
    create: { key: APPEARANCE_KEY, value, type: 'json', updatedBy: actor },
    update: { value, updatedBy: actor },
  });
  const versionNo = (await currentPublishedVersion()) + 1;
  await prisma.entityVersion.create({
    data: { entity: 'StoreAppearance', entityId: 'store', versionNo, snapshot: value, note: `publish by ${actor}`, actorName: actor },
  });
  await prisma.siteSetting.upsert({
    where: { key: DRAFT_KEY },
    create: { key: DRAFT_KEY, value, type: 'json', updatedBy: actor },
    update: { value, updatedBy: actor },
  });
  return JSON.parse(published.value) as Appearance;
}

export async function restoreVersion(versionNo: number, actor: string): Promise<Appearance | null> {
  const v = await prisma.entityVersion.findFirst({ where: { entity: 'StoreAppearance', entityId: 'store', versionNo } });
  if (!v) return null;
  const restored = JSON.parse(v.snapshot) as Appearance;
  // Restore writes to DRAFT — the admin previews then publishes (audit-safe)
  await saveDraft(restored, actor);
  return restored;
}

export async function listAppearanceVersions() {
  return prisma.entityVersion.findMany({
    where: { entity: 'StoreAppearance', entityId: 'store' },
    orderBy: { versionNo: 'desc' },
    select: { id: true, versionNo: true, note: true, createdAt: true, actorName: true },
    take: 20,
  });
}

// ---------- WCAG contrast (warning system) ----------

function luminance(hex: string): number {
  const m = hex.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return 0.5;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fg: string, bg: string): number {
  const l1 = luminance(fg); const l2 = luminance(bg);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

const PAIRS: [string, string, string][] = [
  ['button', 'buttonText', 'button label'],
  ['text', 'background', 'body text'],
  ['text', 'surface', 'text on cards'],
  ['heroText', 'heroBackground', 'hero text'],
  ['textMuted', 'background', 'muted text'],
  ['textMuted', 'surface', 'muted text on cards'],
];

export function contrastWarnings(tokens: Record<string, string>): { pair: string; ratio: number; level: 'AA_FAIL' | 'AA_LARGE_ONLY' }[] {
  const out: { pair: string; ratio: number; level: 'AA_FAIL' | 'AA_LARGE_ONLY' }[] = [];
  for (const [fg, bg, label] of PAIRS) {
    if (!tokens[fg] || !tokens[bg]) continue;
    const ratio = contrastRatio(tokens[fg], tokens[bg]);
    if (ratio < 3) out.push({ pair: label, ratio, level: 'AA_FAIL' });
    else if (ratio < 4.5) out.push({ pair: label, ratio, level: 'AA_LARGE_ONLY' });
  }
  return out;
}
