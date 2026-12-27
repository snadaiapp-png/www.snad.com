/**
 * V4.1 §3 — SEO JSON-LD structured data injector.
 * Emits one <script type="application/ld+json"> per schema.org graph.
 */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  const items = Array.isArray(data) ? data : [data];
  return (
    <>
      {items.map((item, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(item) }}
        />
      ))}
    </>
  );
}

/** Builders keep shapes consistent and unit-testable. */
export function organizationLd(names: { ar: string; en: string }, url: string, logo?: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: names.ar,
    alternateName: names.en,
    url,
    ...(logo ? { logo } : {}),
  };
}

export function webSiteLd(name: string, url: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name,
    url,
  };
}

export function productListLd(name: string, url: string, items: { name: string; url: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    url,
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      url: it.url,
    })),
  };
}

export function productLd(input: {
  name: string;
  description?: string;
  url: string;
  image?: string;
  price?: number | null;
  currency?: string;
  inStock?: boolean;
  sku?: string;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    ...(input.image ? { image: input.image } : {}),
    ...(input.sku ? { sku: input.sku } : {}),
    url: input.url,
    ...(input.price != null && input.currency
      ? {
          offers: {
            '@type': 'Offer',
            price: input.price,
            priceCurrency: input.currency,
            availability: input.inStock === false
              ? 'https://schema.org/OutOfStock'
              : 'https://schema.org/InStock',
          },
        }
      : {}),
  };
}

export function articleLd(input: { headline: string; url: string; datePublished?: Date; dateModified?: Date }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: input.headline,
    url: input.url,
    ...(input.datePublished ? { datePublished: input.datePublished.toISOString() } : {}),
    ...(input.dateModified ? { dateModified: input.dateModified.toISOString() } : {}),
  };
}
