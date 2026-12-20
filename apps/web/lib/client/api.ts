'use client';

// Shared API client with typed errors for all module pages.
export type ApiError = { code: string; details?: unknown; status: number };

export async function apiFetch<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      credentials: 'same-origin',
    });
  } catch {
    const e: ApiError = { code: 'NETWORK', status: 0 };
    throw e;
  }
  let body: { ok?: boolean; data?: T; error?: { code: string; details?: unknown } } | null = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON */
  }
  if (!res.ok || !body?.ok) {
    const e: ApiError = {
      code: body?.error?.code ?? `HTTP_${res.status}`,
      details: body?.error?.details,
      status: res.status,
    };
    throw e;
  }
  return body.data as T;
}

export function errCode(e: unknown): string {
  if (e && typeof e === 'object' && 'code' in e) return String((e as ApiError).code);
  return 'UNKNOWN';
}
