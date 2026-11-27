import Link from 'next/link';
import type { Metadata } from 'next';
import { MarketingShell } from '@/components/marketing';
import { visibleGuides } from '@/lib/content';
import { appUrl } from '@/lib/env';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const anyPublished = visibleGuides().some((g) => g.published);
  return {
    title: 'Guides: technical SEO for deploys',
    description: 'Practical guides on keeping sites indexed through releases: staging noindex, preview deployments, canonicals, robots.txt and more.',
    alternates: { canonical: `${appUrl()}/guides` },
    robots: anyPublished ? undefined : { index: false, follow: true },
  };
}

export default function GuidesIndex() {
  const guides = visibleGuides();
  return (
    <MarketingShell>
      <section className="mx-auto max-w-3xl px-5 py-16">
        <h1 className="text-3xl font-semibold tracking-tight">Guides</h1>
        <p className="mt-2 text-slate-600">Short, practical write-ups on keeping sites in Google through releases.</p>
        <div className="mt-6 rounded-lg border border-slate-200 bg-white p-5">
          <Link href="/deploy-mistakes" className="font-medium underline underline-offset-2">
            The 9 deploy mistakes that quietly de-index sites (checklist)
          </Link>
        </div>
        <ul className="mt-6 space-y-4">
          {guides.map((g) => (
            <li key={g.slug} className="card p-5">
              <Link href={`/guides/${g.slug}`} className="font-medium text-slate-900 hover:underline">
                {g.title}
              </Link>
              {!g.published ? <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">draft</span> : null}
              <p className="mt-1 text-sm text-slate-600">{g.description}</p>
            </li>
          ))}
          {guides.length === 0 ? <li className="text-sm text-slate-500">No guides published yet.</li> : null}
        </ul>
      </section>
    </MarketingShell>
  );
}
