import { NextResponse } from 'next/server';
import { ZodType, ZodTypeDef } from 'zod';
import { AuthError } from '@/lib/auth/session';

export function ok(data: unknown, init?: number) {
  return NextResponse.json({ ok: true, data }, { status: init ?? 200 });
}

export function fail(status: number, code: string, details?: unknown) {
  return NextResponse.json({ ok: false, error: { code, details: details ?? null } }, { status });
}

export async function parseBody<T>(req: Request, schema: ZodType<T, ZodTypeDef, unknown>): Promise<{ data: T } | { response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { response: fail(400, 'INVALID_JSON') };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { response: fail(422, 'VALIDATION_ERROR', parsed.error.flatten()) };
  }
  return { data: parsed.data };
}

export function handleApiError(e: unknown) {
  if (e instanceof AuthError) {
    return fail(e.status, e.message);
  }
  console.error('[api] unhandled error:', e);
  return fail(500, 'INTERNAL_ERROR');
}

export function paginationParams(url: URL, defaultSize = 10) {
  const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1);
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') ?? defaultSize) || defaultSize));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}
