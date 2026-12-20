import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword } from '@/lib/security/passwords';
import { hasPermission, permissionsFor, PERMISSIONS } from '@/lib/security/permissions';
import { scoreLead, scoreExplanation } from '@/lib/ai/scoring';
import { calcTotals } from '@/lib/format';
import { t, dict, getDict, dirOf } from '@/lib/i18n';

describe('passwords', () => {
  it('hashes and verifies correctly', () => {
    const h = hashPassword('Owner#1234');
    expect(h.startsWith('scrypt:')).toBe(true);
    expect(verifyPassword('Owner#1234', h)).toBe(true);
    expect(verifyPassword('wrong', h)).toBe(false);
  });
  it('rejects malformed stored hashes safely', () => {
    expect(verifyPassword('x', 'garbage')).toBe(false);
    expect(verifyPassword('x', 'md5:a:b')).toBe(false);
  });
});

describe('permissions matrix', () => {
  it('owner has everything except platform admin', () => {
    const owner = permissionsFor('OWNER');
    expect(owner).toContain('settings.manage');
    expect(owner).not.toContain('admin.platform');
  });
  it('sales cannot manage users', () => {
    expect(hasPermission('SALES', 'users.manage')).toBe(false);
    expect(hasPermission('SALES', 'leads.manage')).toBe(true);
  });
  it('support limited to tickets/customers', () => {
    expect(hasPermission('SUPPORT', 'tickets.manage')).toBe(true);
    expect(hasPermission('SUPPORT', 'orders.manage')).toBe(false);
    expect(hasPermission('SUPPORT', 'quotations.manage')).toBe(false);
  });
  it('platform admin (super admin) holds every site permission except storefront.buy', () => {
    expect(hasPermission('PLATFORM_ADMIN', 'admin.platform')).toBe(true);
    expect(hasPermission('PLATFORM_ADMIN', 'content.manage')).toBe(true);
    expect(hasPermission('PLATFORM_ADMIN', 'pricing.manage')).toBe(true);
    expect(hasPermission('PLATFORM_ADMIN', 'orders.view')).toBe(true);
    expect(hasPermission('PLATFORM_ADMIN', 'storefront.buy')).toBe(false);
  });
  it('site editor manages content/media/seo but NOT pricing/users/platform', () => {
    expect(hasPermission('SITE_EDITOR', 'content.manage')).toBe(true);
    expect(hasPermission('SITE_EDITOR', 'media.manage')).toBe(true);
    expect(hasPermission('SITE_EDITOR', 'seo.manage')).toBe(true);
    expect(hasPermission('SITE_EDITOR', 'pricing.view')).toBe(false);
    expect(hasPermission('SITE_EDITOR', 'pricing.manage')).toBe(false);
    expect(hasPermission('SITE_EDITOR', 'users.manage')).toBe(false);
    expect(hasPermission('SITE_EDITOR', 'admin.platform')).toBe(false);
    expect(hasPermission('SITE_EDITOR', 'settings.manage')).toBe(false);
  });
  it('unknown role gets nothing', () => {
    expect(permissionsFor('HACKER')).toHaveLength(0);
  });
  it('all permissions unique', () => {
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
  });
});

describe('lead scoring', () => {
  const now = new Date('2026-01-10T00:00:00Z');
  it('referral with full data and fresh touch scores high', () => {
    const score = scoreLead({
      name: 'A', email: 'a@x.sa', phone: '0555', source: 'REFERRAL', status: 'QUALIFIED',
      lastTouch: new Date('2026-01-09T00:00:00Z'), createdAt: new Date('2026-01-01T00:00:00Z'),
    }, now);
    expect(score).toBeGreaterThanOrEqual(85);
    expect(score).toBeLessThanOrEqual(100);
  });
  it('old walk-in lead without contact scores low', () => {
    const score = scoreLead({
      name: 'B', source: 'WALK_IN', status: 'NEW',
      lastTouch: new Date('2025-11-01T00:00:00Z'), createdAt: new Date('2025-11-01T00:00:00Z'),
    }, now);
    expect(score).toBeLessThanOrEqual(30);
  });
  it('explanation parts sum to score', () => {
    const lead = { name: 'C', email: 'c@x.sa', source: 'CAMPAIGN', status: 'CONTACTED', lastTouch: new Date('2026-01-05T00:00:00Z'), createdAt: new Date('2026-01-02T00:00:00Z') };
    const score = scoreLead(lead, now);
    const parts = scoreExplanation(lead, now).map((s) => Number(s.split(':').pop()));
    expect(parts.reduce((a, b) => a + b, 0)).toBe(score);
  });
});

describe('totals math (VAT 15%)', () => {
  it('computes subtotal, tax and total with rounding', () => {
    const r = calcTotals(3450 * 2 + 95, 0.15);
    expect(r.subtotal).toBe(6995);
    expect(r.tax).toBe(Math.round(6995 * 0.15 * 100) / 100);
    expect(r.total).toBeCloseTo(r.subtotal + r.tax, 2);
  });
  it('zero subtotal yields zero tax', () => {
    const r = calcTotals(0, 0.15);
    expect(r.total).toBe(0);
  });
});

describe('i18n', () => {
  it('ar and en dicts have identical top-level namespaces', () => {
    expect(Object.keys(dict.ar).sort()).toEqual(Object.keys(dict.en).sort());
  });
  it('dirOf returns rtl for ar, ltr for en', () => {
    expect(dirOf('ar')).toBe('rtl');
    expect(dirOf('en')).toBe('ltr');
    expect(dirOf(undefined)).toBe('rtl');
  });
  it('dot-path lookup resolves and falls back', () => {
    const d = getDict('en');
    expect(t(d, 'common.save')).toBe('Save');
    expect(t(d, 'nope.missing')).toBe('nope.missing');
  });
  it('every status label exists for both languages', () => {
    const keys = ['orders.statusNEW', 'orders.statusDELIVERED', 'quotations.statusSENT', 'invoices.statusOVERDUE', 'leads.statusQUALIFIED', 'opportunities.stageWON', 'tickets.statusRESOLVED'];
    for (const k of keys) {
      expect(t(dict.ar, k)).not.toBe(k);
      expect(t(dict.en, k)).not.toBe(k);
    }
  });
});
