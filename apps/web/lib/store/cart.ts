import { cookies, headers } from 'next/headers';
import { randomUUID } from 'node:crypto';

const COOKIE_PREFIX = 'sanad_cart_';

async function isHttps(): Promise<boolean> {
  const h = await headers();
  const proto = (h.get('x-forwarded-proto') ?? '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || h.get('x-forwarded-ssl') === 'on';
}

/** Anonymous per-store cart key stored in a cookie (customer browser). */
export async function getCartKey(slug: string): Promise<string> {
  const store = await cookies();
  const name = COOKIE_PREFIX + slug;
  const existing = store.get(name)?.value;
  if (existing) return existing;
  const fresh = randomUUID();
  await setCartKey(slug, fresh);
  return fresh;
}

export async function setCartKey(slug: string, key: string): Promise<void> {
  const [store, https] = await Promise.all([cookies(), isHttps()]);
  store.set(COOKIE_PREFIX + slug, key, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: 30 * 86400,
    secure: https,
  });
}
