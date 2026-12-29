import { NextRequest } from 'next/server';
import { withRequestScope } from '@/lib/db';
import { z } from 'zod';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { getPublishedAppearance, getDraftAppearance, saveDraft, publishDraft, restoreVersion, listAppearanceVersions, contrastWarnings, type Appearance } from '@/lib/commerce/appearance';

// Store Appearance Editor (§2): Draft → Preview → Publish → Restore + WCAG warnings.
async function GET_impl() {
  try {
    await requirePermission('store.read');
    const [published, draft, versions] = await Promise.all([
      getPublishedAppearance(), getDraftAppearance(), listAppearanceVersions(),
    ]);
    return ok({
      published, draft, versions,
      draftWarnings: draft ? contrastWarnings(draft.tokens) : [],
      publishedWarnings: published ? contrastWarnings(published.tokens) : [],
      dirty: JSON.stringify(published) !== JSON.stringify(draft),
    });
  } catch (e) { return handleApiError(e); }
}

const appearanceSchema = z.object({
  tokens: z.record(z.string(), z.string().regex(/^#[0-9a-fA-F]{6}$/, 'HEX_COLOR')),
  hero: z.object({ titleAr: z.string().max(150), titleEn: z.string().max(150), bodyAr: z.string().max(300), bodyEn: z.string().max(300), image: z.string().max(300).nullable(), visible: z.boolean() }),
  banners: z.array(z.object({ id: z.string().max(60), titleAr: z.string().max(150), titleEn: z.string().max(150), href: z.string().max(200), visible: z.boolean(), position: z.number().int() })).max(6),
  sections: z.array(z.object({ id: z.string().max(40), label: z.string().max(60), visible: z.boolean(), position: z.number().int() })).max(12),
});

async function PUT_impl(req: NextRequest) {
  try {
    const user = await requirePermission('store.appearance.update');
    const parsed = await parseBody(req, appearanceSchema);
    if ('response' in parsed) return parsed.response;
    const current = await getDraftAppearance();
    const next = { ...parsed.data, version: current?.version ?? 1 } as Appearance;
    const saved = await saveDraft(next, user.email);
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'UPDATE', entity: 'StoreAppearanceDraft', entityId: 'store', meta: { warnings: contrastWarnings(saved.tokens) }, ip: clientIp(req) });
    return ok({ draft: saved, warnings: contrastWarnings(saved.tokens) });
  } catch (e) { return handleApiError(e); }
}

const actionSchema = z.object({
  action: z.enum(['publish', 'restore']),
  versionNo: z.number().int().min(1).optional(),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('store.appearance.update');
    const parsed = await parseBody(req, actionSchema);
    if ('response' in parsed) return parsed.response;
    const { action, versionNo } = parsed.data;
    if (action === 'publish') {
      const published = await publishDraft(user.email);
      if (!published) return fail(422, 'NO_DRAFT');
      await audit({ tenantId: user.tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'StoreAppearance', entityId: 'store', meta: { publishedVersion: published.version }, ip: clientIp(req) });
      return ok({ published, warnings: contrastWarnings(published.tokens) });
    }
    if (versionNo == null) return fail(422, 'VERSION_REQUIRED');
    const restored = await restoreVersion(versionNo, user.email);
    if (!restored) return fail(404, 'VERSION_NOT_FOUND');
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'UPDATE', entity: 'StoreAppearanceDraft', entityId: 'store', meta: { restoredFrom: versionNo }, ip: clientIp(req) });
    return ok({ draft: restored, warnings: contrastWarnings(restored.tokens) });
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PUT(...args: Parameters<typeof PUT_impl>) {
  return withRequestScope(() => PUT_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
