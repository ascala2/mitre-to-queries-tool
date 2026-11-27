import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { MarketingShell } from '@/components/marketing';
import { JsonLd } from '@/components/JsonLd';
import { getGuide, renderMarkdown, showDrafts } from '@/lib/content';
import { appUrl } from '@/lib/env';
import { BRAND } from '@/lib/brand';

export const dynamic = 'force-dynamic';

function load(slug: string) {
  const g = getGuide(slug);
  if (!g || g.slug === 'deploy-mistakes') return null;
  if (!g.published && !showDrafts()) return null;
  return g;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const g = load(slug);
  if (!g) return { title: 'Not found' };
  const url = `${appUrl()}/guides/${g.slug}`;
  return {
    title: { absolute: g.title },
    description: g.description,
    alternates: { canonical: url },
    robots: g.published ? undefined : { index: false, follow: true },
    openGraph: { type: 'article', title: g.title, description: g.description, url },
    twitter: { card: 'summary_large_image', title: g.title, description: g.description },
  };
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const g = load(slug);
  if (!g) notFound();
  const html = renderMarkdown(g.body);
  return (
    <MarketingShell>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: g.title,
          description: g.description,
          ...(g.date ? { datePublished: g.date } : {}),
          author: { '@type': 'Organization', name: BRAND.name },
          publisher: { '@type': 'Organization', name: BRAND.name },
          mainEntityOfPage: `${appUrl()}/guides/${g.slug}`,
        }}
      />
      <article className="mx-auto max-w-3xl px-5 py-12">
        <Link href="/guides" className="text-sm text-slate-500 hover:text-slate-800">
          ← Guides
        </Link>
        {!g.published ? (
          <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="draft-banner">
            Draft: not published yet (noindex). Pending owner approval.
          </p>
        ) : null}
        <h1 className="mt-4 text-3xl font-semibold leading-tight tracking-tight">{g.title}</h1>
        <div className="prose-guide mt-6" dangerouslySetInnerHTML={{ __html: html }} />
        <div className="mt-12 rounded-lg bg-slate-900 p-6 text-white">
          <p className="text-lg font-semibold">Check a site for these problems now</p>
          <p className="mt-1 text-slate-300">Free, no signup: up to 25 pages, results in about a minute.</p>
          <Link href="/#check" className="btn mt-4 bg-white text-slate-900 hover:bg-slate-100">
            Run a free check
          </Link>
        </div>
      </article>
    </MarketingShell>
  );
}
