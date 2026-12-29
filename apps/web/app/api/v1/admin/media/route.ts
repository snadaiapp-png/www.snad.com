import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, handleApiError, paginationParams } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { saveUpload, MediaError, MAX_UPLOAD_BYTES } from '@/lib/media';

async function GET_impl(req: NextRequest) {
  try {
    await requirePermission('media.view');
    const url = new URL(req.url);
    const { page, pageSize, skip, take } = paginationParams(url, 24);
    const q = (url.searchParams.get('q') ?? '').trim();
    const where = {
      archived: false,
      ...(q ? { filename: { contains: q, mode: 'insensitive' as const } } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.mediaAsset.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      prisma.mediaAsset.count({ where }),
    ]);
    return ok({ items: rows, page, pageSize, total });
  } catch (e) {
    return handleApiError(e);
  }
}

// Multipart upload — validated by sniffing, size limits and SVG sanitization.
async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('media.manage');
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return fail(400, 'INVALID_FORM');
    }
    const file = form.get('file');
    if (!(file instanceof File)) return fail(422, 'NO_FILE');
    if (file.size > MAX_UPLOAD_BYTES) return fail(413, 'TOO_LARGE');
    try {
      const asset = await saveUpload(file, user.id);
      await audit({ userId: user.id, action: 'CREATE', entity: 'MediaAsset', entityId: asset.id, meta: { filename: asset.filename, mime: asset.mime, size: asset.size }, ip: clientIp(req) });
      return ok(asset, 201);
    } catch (err) {
      if (err instanceof MediaError) {
        const map: Record<string, number> = { TOO_LARGE: 413, UNSUPPORTED_TYPE: 415, INVALID_SVG: 415, INVALID_FILE: 422, EMPTY_FILE: 422 };
        return fail(map[err.code] ?? 400, err.code);
      }
      throw err;
    }
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
