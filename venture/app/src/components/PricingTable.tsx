'use client';
import { useState } from 'react';
import Link from 'next/link';
import { PLANS, type PlanId } from '@/lib/plans';
import { BRAND } from '@/lib/brand';

const ORDER: PlanId[] = ['free', 'freelancer', 'agency', 'studio'];

function features(id: PlanId): string[] {
  const p = PLANS[id];
  const f = [
    `${p.sites} site${p.sites === 1 ? '' : 's'}`,
    `${p.pagesPerSite.toLocaleString('en-US')} pages per site`,
    p.frequency === 'weekly' ? 'Weekly scheduled crawl' : 'Daily scheduled crawl',
    p.deployCrawlsPerDay === 1 ? '1 deploy-webhook crawl per day' : 'Deploy-webhook crawls',
    'Email alerts (one digest per crawl)',
  ];
  if (p.slack) f.push('Slack alerts');
  if (p.clientReports) f.push(p.unbrandedReports ? 'Unbranded client report pages' : `Client report pages (${BRAND.name}-branded)`);
  if (p.multiClientDashboard) f.push('Multi-client dashboard');
  if (p.priorityCrawl) f.push('Priority crawl queue');
  return f;
}

export function PricingTable({ ctaHref = '/login' }: { ctaHref?: string }) {
  const [annual, setAnnual] = useState(false);
  return (
    <div>
      <div className="mb-8 flex items-center justify-center gap-3 text-sm">
        <button
          type="button"
          onClick={() => setAnnual(false)}
          className={`rounded-full px-3 py-1 ${!annual ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          Monthly
        </button>
        <button
          type="button"
          onClick={() => setAnnual(true)}
          className={`rounded-full px-3 py-1 ${annual ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          Annual <span className={annual ? 'text-orange-300' : 'text-orange-800'}>· 2 months free</span>
        </button>
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {ORDER.map((id) => {
          const p = PLANS[id];
          const highlight = id === 'agency';
          const price = annual ? Math.round((p.priceAnnual / 12) * 100) / 100 : p.priceMonthly;
          return (
            <div key={id} className={`card flex flex-col p-6 ${highlight ? 'ring-2 ring-slate-900' : ''}`} data-plan={id}>
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">{p.name}</h3>
                {highlight ? (
                  <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-white">14-day free trial</span>
                ) : null}
              </div>
              <div className="mt-4">
                <span className="text-3xl font-semibold tracking-tight">${price % 1 ? price.toFixed(2) : price}</span>
                <span className="text-sm text-slate-500">{p.priceMonthly ? '/mo' : ''}</span>
              </div>
              <div className="h-5 text-xs text-slate-500">{annual && p.priceAnnual ? `$${p.priceAnnual} billed yearly` : ''}</div>
              <ul className="mt-4 flex-1 space-y-2 text-sm text-slate-700">
                {features(id).map((f) => (
                  <li key={f} className="flex gap-2">
                    <span className="text-emerald-700" aria-hidden="true">✓</span>
                    {f}
                  </li>
                ))}
              </ul>
              <Link href={ctaHref} className={`btn mt-6 ${highlight ? 'btn-primary' : 'btn-secondary'}`}>
                {id === 'free' ? 'Start free' : id === 'agency' ? 'Start 14-day trial' : `Choose ${p.name}`}
              </Link>
            </div>
          );
        })}
      </div>
      <p className="mt-6 text-center text-sm text-slate-500">
        Every new account starts with a 14-day Agency trial. No card required. When it ends you drop to Free unless you pick a plan.
      </p>
    </div>
  );
}
