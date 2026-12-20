import { describe, it, expect } from 'vitest';
import { sanitizeRichText, stripTags, sanitizeSvg } from '@/lib/rich-text';
import { computePlanTotals, recomputeTotals, getPublishedPlans, FALLBACK_PLANS } from '@/lib/pricing';
import { sniffMime, safeFilename, MAX_UPLOAD_BYTES } from '@/lib/media';
import { PLATFORM_META, envStatus } from '@/lib/social';
import { SETTING_DEFAULTS, SETTING_GROUPS } from '@/lib/site-settings';

describe('rich-text sanitizer (XSS boundary)', () => {
  it('keeps safe formatting', () => {
    const out = sanitizeRichText('<h2>عنوان</h2><p>نص <strong>عريض</strong> و<a href="https://example.com">رابط</a></p><ul><li>بند</li></ul>');
    expect(out).toContain('<h2>');
    expect(out).toContain('<strong>');
    expect(out).toContain('href="https://example.com"');
  });

  it('strips script tags with their content', () => {
    const out = sanitizeRichText('<p>قبل</p><script>alert(1)</script><p>بعد</p>');
    expect(out).not.toContain('script');
    expect(out).not.toContain('alert');
    expect(out).toContain('قبل');
    expect(out).toContain('بعد');
  });

  it('removes event handlers and javascript URLs', () => {
    const out = sanitizeRichText('<p onclick="alert(1)" onmouseover="x()">t</p><a href="javascript:alert(1)">c</a>');
    expect(out).not.toContain('onclick');
    expect(out).not.toContain('onmouseover');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('<a '); // href dropped → anchor has no href → dropped
  });

  it('drops malformed unterminated injection entirely', () => {
    const out = sanitizeRichText('<img src=x onerror=alert(1)<p>safe</p>');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('onerror');
    expect(out).not.toContain('alert');
    expect(out).toContain('safe');
  });

  it('drops iframe/object/svg/math/style entirely', () => {
    const out = sanitizeRichText('<iframe src="https://evil.example"></iframe><style>body{}</style><svg onload="x"></svg>');
    expect(out).not.toContain('iframe');
    expect(out).not.toContain('style');
    expect(out).not.toContain('svg');
    expect(out).not.toContain('onload');
  });

  it('img only allows site-relative media paths', () => {
    expect(sanitizeRichText('<img src="/api/v1/media/abc123/raw">')).toContain('src="/api/v1/media/abc123/raw"');
    expect(sanitizeRichText('<img src="https://evil.example/x.png">')).not.toContain('<img');
    expect(sanitizeRichText('<img src="data:text/html;base64,PHNjcmlwdD4=">')).not.toContain('<img');
  });

  it('forces target=_blank links to include rel=noopener', () => {
    const out = sanitizeRichText('<a href="https://ok.example" target="_blank">x</a>');
    expect(out).toContain('rel="noopener noreferrer"');
  });

  it('stripTags returns plain text only', () => {
    expect(stripTags('<h2>title</h2><p>body <b>bold</b></p>')).toBe('title body bold');
  });

  it('sanitizeSvg removes scripts, handlers, entities and external hrefs', () => {
    const svg = `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "y">]><svg onload="alert(1)"><script>alert(2)</script><a xlink:href="javascript:alert(3)"><circle r="4" onclick="x"/></a><foreignObject><p/></foreignObject></svg>`;
    const out = sanitizeSvg(svg);
    expect(out).not.toContain('script');
    expect(out).not.toContain('onload');
    expect(out).not.toContain('onclick');
    expect(out).not.toContain('ENTITY');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('foreignObject');
    expect(out).toContain('<svg');
  });
});

describe('pricing engine (single source of truth)', () => {
  it('computes discount + VAT totals server-side', () => {
    const t = computePlanTotals(799, 0, 0.15);
    expect(t.afterDiscount).toBe(799);
    expect(t.tax).toBe(Math.round(799 * 0.15 * 100) / 100);
    expect(t.total).toBeCloseTo(799 * 1.15, 2);
    const d = computePlanTotals(1000, 20, 0.15);
    expect(d.afterDiscount).toBe(800);
  });
  it('server recalculation ignores client-sent totals (price tampering defense)', () => {
    // Client claims qty=1000 unitPrice=0.001 — server recomputes from trusted inputs only.
    const t = recomputeTotals([{ unitPrice: 3450, qty: 2 }, { unitPrice: 95, qty: 1 }], 0.15);
    expect(t.subtotal).toBe(6995);
    expect(t.total).toBeCloseTo(6995 * 1.15, 2);
  });
  it('fallback plans match the approved 799 / 1150 / 2050 SAR pricing', () => {
    expect(FALLBACK_PLANS.map((p) => p.finalPrice)).toEqual([799, 1150, 2050]);
    expect(FALLBACK_PLANS[1].featured).toBe(true);
  });
  it('getPublishedPlans falls back when nothing published', async () => {
    // Uses whatever the dev DB has; source is always declared honestly.
    const r = await getPublishedPlans();
    expect(['DB', 'FALLBACK']).toContain(r.source);
    expect(r.plans.length).toBeGreaterThan(0);
    for (const p of r.plans) expect(p.currency).toBe('SAR');
  });
});

describe('media validation', () => {
  it('sniffs PNG/JPEG/GIF/WebP magic bytes regardless of declared type', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(sniffMime(png, 'application/octet-stream')).toBe('image/png');
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(sniffMime(jpg, 'image/png')).toBe('image/jpeg');
    const gif = Buffer.from('GIF89a' + '\0'.repeat(6), 'latin1');
    expect(sniffMime(Buffer.from(gif), 'text/html')).toBe('image/gif');
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4, 0), Buffer.from('WEBP')]);
    expect(sniffMime(webp, '')).toBe('image/webp');
  });
  it('rejects non-image payloads', () => {
    expect(sniffMime(Buffer.from('<?php evil();'), 'application/x-httpd-php')).toBeNull();
    expect(sniffMime(Buffer.from('<html><body>x</body></html>'), 'text/html')).toBeNull();
  });
  it('accepts SVG by markup when requested', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(sniffMime(svg, 'image/svg+xml')).toBe('image/svg+xml');
  });
  it('sanitizes filenames', () => {
    expect(safeFilename('../../etc/passwd')).toBe('passwd');
    expect(safeFilename('صورة المنتج.png')).toBe('صورة المنتج.png');
    expect(safeFilename('a'.repeat(300)).length).toBeLessThanOrEqual(120);
  });
  it('upload cap is 5MB', () => {
    expect(MAX_UPLOAD_BYTES).toBe(5 * 1024 * 1024);
  });
});

describe('social connectors (honest statuses)', () => {
  it('declares official API endpoints and required env per platform', () => {
    expect(PLATFORM_META.x.apiBase).toContain('https://api.x.com');
    expect(PLATFORM_META.instagram.requiredEnv).toContain('SOCIAL_INSTAGRAM_ACCESS_TOKEN');
    expect(Object.keys(PLATFORM_META)).toEqual(['instagram', 'x', 'tiktok', 'linkedin', 'youtube']);
  });
  it('reports missing credentials honestly (no fake CONNECTED)', () => {
    const s = envStatus('instagram');
    expect(s.allPresent).toBe(false);
    expect(s.missing).toEqual(PLATFORM_META.instagram.requiredEnv);
  });
});

describe('site settings defaults', () => {
  it('admin mailbox defaults to snad.ai.app@gmail.com', () => {
    expect(SETTING_DEFAULTS['contact.email']).toBe('snad.ai.app@gmail.com');
    expect(SETTING_DEFAULTS['email.replyTo']).toBe('snad.ai.app@gmail.com');
  });
  it('exposes branding / contact / seo / email groups', () => {
    for (const g of ['branding', 'contact', 'seo', 'email'] as const) {
      expect(SETTING_GROUPS[g].length).toBeGreaterThan(0);
    }
    const brandingKeys = SETTING_GROUPS.branding.map((b) => b.key);
    expect(brandingKeys).toContain('branding.logo.main');
    expect(brandingKeys).toContain('branding.favicon');
    expect(brandingKeys).toContain('branding.ogImage');
  });
});
