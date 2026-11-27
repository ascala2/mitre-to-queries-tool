import { MarketingShell } from '@/components/marketing';
import { PricingTable } from '@/components/PricingTable';
import { BRAND } from '@/lib/brand';

export const metadata = { title: 'Pricing', alternates: { canonical: '/pricing' } };

export default function PricingPage() {
  return (
    <MarketingShell>
      <section className="mx-auto max-w-6xl px-5 py-16">
        <h1 className="text-center text-3xl font-semibold tracking-tight">Pricing</h1>
        <p className="mx-auto mt-3 max-w-xl text-center text-slate-600">
          Priced by number of client sites. Every plan includes deploy-webhook crawls and severity-ranked alerts. Cancel any time from the
          billing portal.
        </p>
        <div className="mt-12">
          <PricingTable />
        </div>
        <div className="mx-auto mt-16 max-w-3xl space-y-4 text-sm text-slate-600">
          <h2 className="text-base font-semibold text-slate-900">Details</h2>
          <p>
            <strong>Pages per site</strong> is the crawl cap for each check. {BRAND.name} starts from the homepage, the pages it saw last
            time, and your sitemap, then follows internal links until it hits the cap.
          </p>
          <p>
            <strong>Deploy webhooks</strong>: every site gets a secret URL. Free plans can trigger one deploy crawl per day; paid plans can
            trigger crawls on each deploy (fair-use limits of 24–96 per site per day).
          </p>
          <p>
            <strong>Client report pages</strong> are private, unguessable links you can send to a client showing the last 7 and 30 days of
            monitoring. Freelancer reports carry a small “{BRAND.reportFooter}” footer; Agency and Studio reports are unbranded.
          </p>
          <p>Prices in USD, excluding any applicable taxes.</p>
        </div>
      </section>
    </MarketingShell>
  );
}
