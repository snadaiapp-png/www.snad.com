/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  eslint: { ignoreDuringBuilds: true },
  output: 'standalone',
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          // The staging project also uses Vercel's production deployment target.
          ...(process.env.VERCEL_ENV === 'preview' ||
              process.env.VERCEL_PROJECT_PRODUCTION_URL === 'sanad-website-staging.vercel.app' ||
              /^https?:\/\/sanad-website-staging\.vercel\.app\/?$/i.test(process.env.NEXT_PUBLIC_SITE_URL || '')
            ? [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] : []),
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' }
        ]
      }
    ];
  }
};
export default nextConfig;
