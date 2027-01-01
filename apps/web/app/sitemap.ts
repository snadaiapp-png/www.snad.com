import type { MetadataRoute } from 'next';

/**
 * ORDER 17-R §9 — sitemap for the PUBLIC storefront surface.
 *
 * Static core routes only: dynamic entities (products, storefronts, quotes)
 * are enumerated at request time by the platform SEO surfaces (JSON-LD) and
 * can be appended to this route once the production origin is fixed by the
 * owner (NEXT_PUBLIC_SITE_URL). Generation here stays DB-free so the sitemap
 * can be statically rendered without widening the prerender identity.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  const now = new Date();
  const routes = ['', '/store', '/pricing', '/faq', '/contact', '/solutions', '/ai-employees', '/max-deals', '/cart', '/login', '/register', '/quote'];
  return routes.map((r) => ({
    url: `${base}${r || '/'}`,
    lastModified: now,
    changeFrequency: r === '' || r === '/store' ? 'daily' : 'weekly',
    priority: r === '' ? 1 : r === '/store' ? 0.9 : 0.5,
  }));
}
