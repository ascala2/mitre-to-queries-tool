import type { Metadata } from 'next';
import Script from 'next/script';
import './globals.css';
import { BRAND } from '@/lib/brand';

const DESCRIPTION =
  'IndexSiren crawls your clients’ sites after every deploy and alerts you when something breaks SEO: noindex, robots.txt blocks, canonical mistakes, 404s, missing titles.';

// APP_URL is read at build time for statically rendered pages (set it as a build variable too).
export const metadata: Metadata = {
  title: { default: `${BRAND.name} — SEO regression monitoring for agencies`, template: `%s · ${BRAND.name}` },
  description: DESCRIPTION,
  metadataBase: new URL(process.env.APP_URL ?? BRAND.url),
  applicationName: BRAND.name,
  openGraph: {
    type: 'website',
    siteName: BRAND.name,
    title: `${BRAND.name}: catch the deploy that breaks your client’s SEO`,
    description: DESCRIPTION,
    images: [{ url: '/og', width: 1200, height: 630, alt: `${BRAND.name}: SEO regression monitoring` }],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${BRAND.name}: catch the deploy that breaks your client’s SEO`,
    description: DESCRIPTION,
    images: ['/og'],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const umamiUrl = process.env.NEXT_PUBLIC_UMAMI_URL;
  const umamiId = process.env.NEXT_PUBLIC_UMAMI_SITE_ID;
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">
        {children}
        {umamiUrl && umamiId ? <Script src={`${umamiUrl.replace(/\/$/, '')}/script.js`} data-website-id={umamiId} strategy="afterInteractive" /> : null}
      </body>
    </html>
  );
}
