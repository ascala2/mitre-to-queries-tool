import Link from 'next/link';
import type { Metadata } from 'next';
import { MarketingShell } from '@/components/marketing';
import { SubscribeForm } from '@/components/SubscribeForm';
import { JsonLd } from '@/components/JsonLd';
import { getGuide, renderMarkdown, showDrafts } from '@/lib/content';
import { appUrl } from '@/lib/env';
import { SUBSCRIBE_ERRORS, type SubscribeErrorCode } from '@/lib/services/subscribers';

/** Only known codes map to (fixed) messages; anything else in the URL is ignored. */
function subscribeErrorMessage(code: string | undefined): string | undefined {
  if (!code) return undefined;
  return Object.hasOwn(SUBSCRIBE_ERRORS, code) ? SUBSCRIBE_ERRORS[code as SubscribeErrorCode] : SUBSCRIBE_ERRORS.error;
}

export const dynamic = 'force-dynamic';

const FALLBACK = {
  title: '9 deploy mistakes that quietly de-index your site',
  description: 'A checklist of the release mistakes that take pages out of Google, how to check each in 30 seconds, and how to catch them automatically.',
};

function source() {
  const g = getGuide('deploy-mistakes');
  return g && (g.published || showDrafts()) ? g : null;
}

export async function generateMetadata(): Promise<Metadata> {
  const g = source();
  const title = g?.title ?? FALLBACK.title;
  const description = g?.description || FALLBACK.description;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: `${appUrl()}/deploy-mistakes` },
    // Indexable only once the content is approved (status: published).
    robots: g?.published ? undefined : { index: false, follow: true },
    openGraph: { title, description, url: `${appUrl()}/deploy-mistakes`, type: 'article' },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function DeployMistakes({ searchParams }: { searchParams: Promise<{ subscribed?: string; subscribeError?: string }> }) {
  const sp = await searchParams;
  const g = source();
  const title = g?.title ?? FALLBACK.title;
  return (
    <MarketingShell>
      <JsonLd data={{ '@context': 'https://schema.org', '@type': 'Article', headline: title, mainEntityOfPage: `${appUrl()}/deploy-mistakes` }} />
      <article className="mx-auto max-w-3xl px-5 py-12">
        {g && !g.published ? (
          <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="draft-banner">
            Draft: not published yet (noindex). Pending owner approval.
          </p>
        ) : null}
        <p className="text-sm font-medium text-orange-800">Checklist</p>
        <h1 className="mt-1 text-3xl font-semibold leading-tight tracking-tight">{title}</h1>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <SubscribeForm status={sp.subscribed === 'check-email' ? 'check-email' : undefined} error={subscribeErrorMessage(sp.subscribeError)} />
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <p className="font-medium">Or check a site right now</p>
            <p className="mt-1 text-sm text-slate-600">The free instant check tests most of these mistakes on up to 25 pages. No signup.</p>
            <Link href="/#check" className="btn btn-accent mt-3">
              Run a free check
            </Link>
          </div>
        </div>
        {g ? (
          <div className="prose-guide mt-10" dangerouslySetInnerHTML={{ __html: renderMarkdown(g.body) }} />
        ) : (
          <p className="mt-10 text-slate-600">{FALLBACK.description}</p>
        )}
        <div className="mt-12">
          <SubscribeForm status={sp.subscribed === 'check-email' ? 'check-email' : undefined} />
        </div>
      </article>
    </MarketingShell>
  );
}
