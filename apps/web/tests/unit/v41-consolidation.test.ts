/**
 * V4.1 §3/§5 — unit tests for the V3.1-continuity completions:
 * atomic numbering format, SLA policy + escalation, rate limiter,
 * session idle/retention decision helpers, JSON-LD builders, RFQ flag default.
 */
import { describe, it, expect } from 'vitest';
import { formatDocNumber, DOC_PREFIX, DOC_OFFSET } from '@/lib/numbering';
import { slaDueDates, slaState, SLA_FIRST_RESPONSE_HOURS, SLA_RESOLUTION_HOURS } from '@/lib/commerce/sla';
import { rateLimit, isBlocked, resetRateLimiter } from '@/lib/security/rate-limit';
import { isSessionExpired, isSessionIdle, SESSION_IDLE_MS, SESSION_RETENTION_MS } from '@/lib/auth/session-policy';
import { organizationLd, webSiteLd, productListLd, productLd, articleLd } from '@/components/seo/json-ld';
import { DEFAULTS } from '@/lib/commerce/appearance';

describe('V4.1 atomic document numbering', () => {
  it('preserves the established number formats', () => {
    expect(formatDocNumber('order', 12)).toBe('SO-1052');
    expect(formatDocNumber('quote', 4)).toBe('QT-2084');
    expect(formatDocNumber('invoice', 7)).toBe('INV-3097');
    expect(formatDocNumber('ticket', 4)).toBe('TK-5014');
  });
  it('prefix and offset tables cover all four counters', () => {
    for (const c of ['order', 'quote', 'invoice', 'ticket'] as const) {
      expect(DOC_PREFIX[c]).toMatch(/^(SO|QT|INV|TK)$/);
      expect(DOC_OFFSET[c]).toBeGreaterThan(0);
    }
  });
});

describe('V4.1 ticket SLA policy', () => {
  it('computes deadlines per priority', () => {
    const t0 = new Date('2026-12-24T09:00:00Z');
    const urgent = slaDueDates('URGENT', t0);
    expect(urgent.firstResponseDueAt.toISOString()).toBe('2026-12-24T11:00:00.000Z');
    expect(urgent.resolveDueAt.toISOString()).toBe('2026-12-24T17:00:00.000Z');
    const low = slaDueDates('LOW', t0);
    expect(low.resolveDueAt.getTime() - t0.getTime()).toBe(SLA_RESOLUTION_HOURS.LOW * 3600_000);
    expect(SLA_FIRST_RESPONSE_HOURS.MEDIUM).toBe(24);
  });
  it('escalates overdue unresolved tickets exactly once', () => {
    const base = {
      priority: 'URGENT' as const,
      createdAt: new Date(Date.now() - 10 * 3600_000),
      firstResponseDueAt: new Date(Date.now() - 8 * 3600_000),
      resolveDueAt: new Date(Date.now() - 2 * 3600_000),
    };
    const open = slaState({ ...base, status: 'OPEN', escalatedAt: null });
    expect(open.overdueResolution).toBe(true);
    expect(open.escalated).toBe(true);
    const alreadyEscalated = slaState({ ...base, status: 'OPEN', escalatedAt: new Date() });
    expect(alreadyEscalated.escalated).toBe(false);
    const resolved = slaState({ ...base, status: 'RESOLVED', escalatedAt: null });
    expect(resolved.overdueResolution).toBe(false);
    expect(resolved.escalated).toBe(false);
    const inWindow = slaState({
      status: 'OPEN', priority: 'MEDIUM', createdAt: new Date(),
      firstResponseDueAt: new Date(Date.now() + 3600_000),
      resolveDueAt: new Date(Date.now() + 72 * 3600_000),
      escalatedAt: null,
    });
    expect(inWindow.overdueResolution).toBe(false);
    expect(inWindow.escalated).toBe(false);
  });
});

describe('V4.1 rate limiting (login/register/messages)', () => {
  it('allows under the limit and blocks at the limit with retry hint', () => {
    resetRateLimiter();
    const now = 1_000_000;
    for (let i = 0; i < 5; i++) {
      expect(rateLimit('k1', 5, 60_000, now).allowed).toBe(true);
    }
    const blocked = rateLimit('k1', 5, 60_000, now + 1000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });
  it('slides the window — old hits no longer count', () => {
    resetRateLimiter();
    const now = 2_000_000;
    for (let i = 0; i < 5; i++) rateLimit('k2', 5, 60_000, now);
    expect(rateLimit('k2', 5, 60_000, now + 30_000).allowed).toBe(false);
    expect(rateLimit('k2', 5, 60_000, now + 61_000).allowed).toBe(true);
  });
  it('keys are isolated (per-IP vs per-email buckets)', () => {
    resetRateLimiter();
    const now = 3_000_000;
    for (let i = 0; i < 5; i++) rateLimit('ip:1', 5, 60_000, now);
    expect(rateLimit('ip:1', 5, 60_000, now).allowed).toBe(false);
    expect(rateLimit('ip:2', 5, 60_000, now).allowed).toBe(true);
  });
  it('isBlocked peeks without consuming (failure-only lockout)', () => {
    resetRateLimiter();
    const now = 4_000_000;
    for (let i = 0; i < 5; i++) rateLimit('fail:em:x', 5, 60_000, now);
    expect(isBlocked('fail:em:x', 5, 60_000, now)).toBe(true);
    expect(isBlocked('fail:em:y', 5, 60_000, now)).toBe(false);
    // repeated peeks do not grow the bucket
    expect(isBlocked('fail:em:y', 5, 60_000, now)).toBe(false);
    expect(isBlocked('fail:em:y', 5, 60_000, now)).toBe(false);
    // after the window slides, the lockout clears
    expect(isBlocked('fail:em:x', 5, 60_000, now + 61_000)).toBe(false);
  });
});

describe('V4.1 session idle timeout + retention decisions', () => {
  const now = Date.now();
  it('absolute expiry decision', () => {
    expect(isSessionExpired(new Date(now - 1000), now)).toBe(true);
    expect(isSessionExpired(new Date(now + 3600_000), now)).toBe(false);
  });
  it('idle decision uses lastSeenAt when present', () => {
    const createdAt = new Date(now - 5 * 3600_000);
    expect(isSessionIdle(new Date(now - 2 * 3600_000), createdAt, now)).toBe(true);
    expect(isSessionIdle(new Date(now - 30 * 60_000), createdAt, now)).toBe(false);
    expect(isSessionIdle(null, createdAt, now)).toBe(true);
    expect(isSessionIdle(null, new Date(now - 1000), now)).toBe(false);
  });
  it('policy constants are honest (1h idle, 30d retention, 7d TTL documented)', () => {
    expect(SESSION_IDLE_MS).toBe(3600_000);
    expect(SESSION_RETENTION_MS).toBe(30 * 24 * 3600_000);
  });
});

describe('V4.1 SEO JSON-LD builders', () => {
  it('emits schema.org shapes', () => {
    const org = organizationLd({ ar: 'سند', en: 'SNAD' }, 'https://www.snad.com');
    expect(org['@type']).toBe('Organization');
    expect(org.alternateName).toBe('SNAD');
    const site = webSiteLd('سند', 'https://www.snad.com');
    expect(site['@type']).toBe('WebSite');
    const list = productListLd('SNAD Store', 'https://www.snad.com/store', [{ name: 'P', url: 'https://www.snad.com/store/p' }]);
    expect(list['@type']).toBe('ItemList');
    expect(list.itemListElement[0].position).toBe(1);
    const prod = productLd({ name: 'POS PRO', url: 'https://www.snad.com/store/x', price: 1500, currency: 'SAR', inStock: true });
    expect(prod['@type']).toBe('Product');
    expect((prod.offers as { priceCurrency: string }).priceCurrency).toBe('SAR');
    expect((prod.offers as { availability: string }).availability).toContain('InStock');
    const out = productLd({ name: 'X', url: 'u', price: 10, currency: 'SAR', inStock: false });
    expect((out.offers as { availability: string }).availability).toContain('OutOfStock');
    const art = articleLd({ headline: 'H', url: 'https://www.snad.com/p/about', datePublished: new Date('2026-01-01T00:00:00Z') });
    expect(art['@type']).toBe('Article');
    expect(art.datePublished).toBe('2026-01-01T00:00:00.000Z');
  });
});

describe('V4.1 RFQ feature flag default', () => {
  it('defaults to ENABLED so existing stores keep quote requests', () => {
    expect(DEFAULTS.rfqEnabled).toBe(true);
  });
});
