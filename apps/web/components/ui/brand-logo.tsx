import Image from 'next/image';

/**
 * SNAD brand logo — the official 3D wordmark render on the platform's
 * ink-900 canvas. Used in every header/sidebar so the brand is identical
 * everywhere (landing, storefront, auth pages, dashboard, admin console).
 */
export default function BrandLogo({ height = 40, className = '', priority = false }: { height?: number; className?: string; priority?: boolean }) {
  const width = Math.round(height * 1.88); // logo.png banner aspect ≈ 1.88
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-ink-900 ring-1 ring-white/15 ${className}`}
      style={{ height, width }}
      aria-hidden
    >
      <Image src="/logo.png" alt="SNAD" width={1285} height={683} priority={priority} className="h-full w-full object-cover" />
    </span>
  );
}
