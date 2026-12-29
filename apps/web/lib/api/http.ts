import { NextResponse } from 'next/server';
import { ZodType, z } from 'zod';
import { AuthError } from '@/lib/auth/session';
import { NumberScopeUnverifiedError } from '@/lib/numbering';
import { RestoreGateError } from '@/lib/dr/restore-gate';

export function ok(data: unknown, init?: number) {
  return NextResponse.json({ ok: true, data }, { status: init ?? 200 });
}

export function fail(status: number, code: string, details?: unknown) {
  return NextResponse.json({ ok: false, error: { code, details: details ?? null } }, { status });
}

export async function parseBody<T>(req: Request, schema: ZodType<T, unknown>): Promise<{ data: T } | { response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { response: fail(400, 'INVALID_JSON') };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    // zod 4: .flatten() is superseded by z.flattenError; the parseBody generic
    // moves to the zod 4 ZodType<Output, Input> shape.
    return { response: fail(422, 'VALIDATION_ERROR', z.flattenError(parsed.error)) };
  }
  return { data: parsed.data };
}

export function handleApiError(e: unknown) {
  if (e instanceof AuthError) {
    return fail(e.status, e.message);
  }
  // §9 (audit A4): the fail-closed numbering refusals are SAFE, well-defined
  // states — they map to 503 (Retry-After) instead of a generic 500 so that
  // monitoring distinguishes "loud, protected, wait-and-retry" from a real
  // internal error. The refusal itself is never softened: no number is
  // issued, the scope state is untouched, and reconciliation stays an
  // administration-only operation.
  if (e instanceof NumberScopeUnverifiedError) {
    const res = fail(503, 'NUMBER_SCOPE_UNVERIFIED', { kind: e.kind, scope: e.scope, reason: e.reason });
    res.headers.set('Retry-After', '2');
    return res;
  }
  if (e instanceof RestoreGateError) {
    const res = fail(503, 'RESTORE_GATE_REFUSED', { kind: e.kind, scope: e.scope, reason: e.reason });
    res.headers.set('Retry-After', '30');
    return res;
  }
  console.error('[api] unhandled error:', e);
  return fail(500, 'INTERNAL_ERROR');
}

export function paginationParams(url: URL, defaultSize = 10) {
  const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1);
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') ?? defaultSize) || defaultSize));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}
