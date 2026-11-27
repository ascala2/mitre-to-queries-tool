import type { NextConfig } from 'next';

const isProdBuild = process.env.NODE_ENV === 'production';
const umami = process.env.NEXT_PUBLIC_UMAMI_URL ? new URL(process.env.NEXT_PUBLIC_UMAMI_URL).origin : '';

// Next.js injects inline bootstrap scripts, so script-src needs 'unsafe-inline' without a nonce
// setup; everything else is locked to same-origin. Stripe origins are allowed as form/redirect
// targets for Checkout and the Billing Portal.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProdBuild ? '' : " 'unsafe-eval'"}${umami ? ' ' + umami : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  `connect-src 'self'${umami ? ' ' + umami : ''}${isProdBuild ? '' : ' ws:'}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
].join('; ');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Self-contained server bundle (.next/standalone) for the slim Docker image.
  output: 'standalone',
  outputFileTracingRoot: import.meta.dirname,
  serverExternalPackages: ['pg', 'pg-boss', 'undici', 'cheerio'],
  async redirects() {
    return [
      { source: '/blog', destination: '/guides', permanent: true },
      { source: '/blog/:slug', destination: '/guides/:slug', permanent: true },
      { source: '/guides/deploy-mistakes', destination: '/deploy-mistakes', permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: csp },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          // Browsers ignore HSTS over plain http, so this is harmless in local dev.
          ...(isProdBuild ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
        ],
      },
      { source: '/r/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/app/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
    ];
  },
};

export default nextConfig;
