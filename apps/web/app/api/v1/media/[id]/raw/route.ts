import { NextRequest, NextResponse } from 'next/server';
import { withRequestScope } from '@/lib/db';
import { readAssetBytes } from '@/lib/media';

type Ctx = { params: Promise<{ id: string }> };

// Public media serving — only non-archived assets, immutable cache.
// Uploaded SVGs are already sanitized at upload time (no script/event handlers).
async function GET_impl(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!/^[a-z0-9]{8,32}$/.test(id)) {
    return NextResponse.json({ ok: false, error: { code: 'NOT_FOUND' } }, { status: 404 });
  }
  const asset = await readAssetBytes(id);
  if (!asset) return new NextResponse('Not found', { status: 404 });
  return new NextResponse(new Uint8Array(asset.bytes), {
    headers: {
      'Content-Type': asset.mime,
      'Content-Length': String(asset.bytes.length),
      'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(asset.filename)}`,
    },
  });
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}
