import Image from 'next/image';

/**
 * SNAD brand logo — single component used in every header/sidebar so the
 * brand is identical everywhere (landing, storefront, auth, dashboard, admin).
 * `src` comes from the DB (Admin → Branding); `/logo.png` is the default
 * fallback when no custom logo has been published.
 */
export default function BrandLogo({
  height = 40, className = '', priority = false, src,
}: {
  height?: number; className?: string; priority?: boolean; src?: string | null;
}) {
  const active = src && src.trim() ? src : '/logo.png';
  const width = Math.round(height * 1.88); // logo.png banner aspect ≈ 1.88
  if (active.startsWith('/api/')) {
    // DB-served media — plain img (next/image optimization is unnecessary for logo scale)
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-ink-900 ring-1 ring-white/15 ${className}`}
        style={{ height, width }}
        aria-hidden
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={active} alt="SNAD" className="h-full w-full object-cover" />
      </span>
    );
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-ink-900 ring-1 ring-white/15 ${className}`}
      style={{ height, width }}
      aria-hidden
    >
      <Image src={active} alt="SNAD" width={1285} height={683} priority={priority} className="h-full w-full object-cover" />
    </span>
  );
}
