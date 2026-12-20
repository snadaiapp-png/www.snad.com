/**
 * SNAD — Customer Journey Tracking (§27). Minimal, consent-respecting:
 * only anonymous session keys + event types + product references. No PII is
 * collected beyond what the customer explicitly submits in forms.
 */
import { cookies } from 'next/headers';
import { prisma } from '@/lib/db';

const TRACK_COOKIE = 'sanad_track';

export const EVENT_TYPES = [
  'product_viewed', 'search', 'search_zero', 'add_to_cart', 'remove_from_cart',
  'wishlist_added', 'quote_requested', 'checkout_started', 'order_created',
  'offer_viewed', 'coupon_applied', 'assistant_used', 'smart_request', 'training_selected',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Anonymous tracking session key (random UUID cookie, not a PII identifier). */
export async function getTrackKey(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(TRACK_COOKIE)?.value;
  if (existing) return existing;
  const fresh = crypto.randomUUID();
  try {
    jar.set(TRACK_COOKIE, fresh, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 180 * 86400 });
  } catch { /* server component read-only context */ }
  return fresh;
}

/** Persist one journey event. Never throws; never stores free PII. */
export async function track(tenantId: string, type: EventType, data: { sessionKey: string; productId?: string | null; meta?: Record<string, unknown> }): Promise<void> {
  if (!EVENT_TYPES.includes(type)) return;
  try {
    await prisma.storeEvent.create({
      data: {
        tenantId,
        type,
        sessionKey: data.sessionKey.slice(0, 64),
        productId: data.productId ?? null,
        meta: data.meta ? JSON.stringify(data.meta).slice(0, 500) : null,
      },
    });
  } catch (e) {
    console.error('[tracking] failed to persist event', e);
  }
}
