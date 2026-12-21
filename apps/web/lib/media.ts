/**
 * SNAD — Media library storage. Upload bytes are persisted in the database
 * (MediaAsset.data — PostgreSQL BYTEA) so they survive restart/redeploy.
 * Metadata in MediaAsset, bytes served through /api/v1/media/[id]/raw.
 * MIME sniffing + size limits + SVG sanitization — no client trust.
 * Legacy disk-backed assets (data === null) are still readable from disk.
 */
import { unlink, readFile } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/db';
import { sanitizeSvg } from '@/lib/rich-text';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_MIME = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml',
]);

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
  'image/gif': 'gif', 'image/svg+xml': 'svg',
};

export function storageDir(): string {
  return path.join(process.cwd(), 'storage', 'uploads');
}

/** Magic-byte sniffing — the declared MIME is never trusted alone. */
export function sniffMime(buf: Buffer, declared: string): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
  const riff = buf.subarray(0, 4).toString('latin1');
  const webp = buf.subarray(8, 12).toString('latin1');
  if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
  const head = buf.subarray(0, 300).toString('utf8').trim().toLowerCase();
  if (head.startsWith('<?xml') || head.startsWith('<svg')) return 'image/svg+xml';
  return declared === 'image/svg+xml' ? 'image/svg+xml' : null;
}

export function safeFilename(name: string): string {
  const base = path.basename(name).replace(/[^\w.\-\u0600-\u06FF ]+/g, '_').slice(0, 120);
  return base || 'file';
}

export class MediaError extends Error {
  constructor(public code: string) { super(code); }
}

export async function saveUpload(file: File, uploadedBy?: string): Promise<{ id: string; filename: string; mime: string; size: number }> {
  if (!file || typeof file === 'string') throw new MediaError('INVALID_FILE');
  if (file.size <= 0) throw new MediaError('EMPTY_FILE');
  if (file.size > MAX_UPLOAD_BYTES) throw new MediaError('TOO_LARGE');

  const buf = Buffer.from(await file.arrayBuffer());
  const sniffed = sniffMime(buf, file.type || '');
  if (!sniffed || !ALLOWED_MIME.has(sniffed)) throw new MediaError('UNSUPPORTED_TYPE');

  let bytes = buf;
  if (sniffed === 'image/svg+xml') {
    const clean = sanitizeSvg(buf.toString('utf8'));
    if (!/<svg[\s>]/i.test(clean)) throw new MediaError('INVALID_SVG');
    bytes = Buffer.from(clean, 'utf8');
  }

  const id = cryptoRandomId();
  const ext = EXT_BY_MIME[sniffed];
  const filename = safeFilename(file.name || `upload.${ext}`);
  const storagePath = path.join('storage', 'uploads', `${id}.${ext}`); // virtual reference

  const asset = await prisma.mediaAsset.create({
    data: { id, filename, mime: sniffed, size: bytes.length, storagePath, data: bytes, uploadedBy: uploadedBy ?? null },
  });
  return { id: asset.id, filename: asset.filename, mime: asset.mime, size: asset.size };
}

export async function readAssetBytes(id: string): Promise<{ bytes: Buffer; mime: string; filename: string } | null> {
  const asset = await prisma.mediaAsset.findUnique({ where: { id } });
  if (!asset || asset.archived) return null;
  if (asset.data) return { bytes: Buffer.from(asset.data), mime: asset.mime, filename: asset.filename };
  // legacy disk-backed asset (created before PostgreSQL persistence)
  const full = path.join(process.cwd(), asset.storagePath);
  try {
    const bytes = await readFile(full);
    return { bytes, mime: asset.mime, filename: asset.filename };
  } catch {
    return null;
  }
}

/** Where is this media used? (settings, page SEO/OG, sections data, social posts) */
export async function findMediaUsages(id: string): Promise<{ place: string; ref: string }[]> {
  const usages: { place: string; ref: string }[] = [];
  const [settings, pages, sections, posts] = await Promise.all([
    prisma.siteSetting.findMany({ where: { value: id } }),
    prisma.cmsPage.findMany({ where: { ogImageId: id } }),
    prisma.cmsSection.findMany({ where: { data: { contains: id } } }),
    prisma.socialPost.findMany({ where: { mediaAssetId: id, status: { in: ['DRAFT', 'SCHEDULED', 'PUBLISHED'] } } }),
  ]);
  for (const s of settings) usages.push({ place: 'SiteSetting', ref: s.key });
  for (const p of pages) usages.push({ place: 'CmsPage.ogImage', ref: p.slug });
  for (const sec of sections) usages.push({ place: 'CmsSection', ref: sec.id });
  for (const p of posts) usages.push({ place: 'SocialPost', ref: p.id });
  return usages;
}

export async function deleteAsset(id: string): Promise<{ ok: true } | { ok: false; code: string; usages?: { place: string; ref: string }[] }> {
  const asset = await prisma.mediaAsset.findUnique({ where: { id } });
  if (!asset) return { ok: false, code: 'NOT_FOUND' };
  const usages = await findMediaUsages(id);
  if (usages.length > 0) return { ok: false, code: 'IN_USE', usages };
  if (!asset.data) {
    try {
      await unlink(path.join(process.cwd(), asset.storagePath));
    } catch { /* legacy file may already be gone — metadata removal still proceeds */ }
  }
  await prisma.mediaAsset.delete({ where: { id } });
  return { ok: true };
}

function cryptoRandomId(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  const bytes = require('node:crypto').randomBytes(16) as Buffer;
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}
