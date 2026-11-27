import { MarketingShell } from '@/components/marketing';
import { BRAND } from '@/lib/brand';

export const metadata = { title: 'Terms of service (draft)', robots: { index: false }, alternates: { canonical: '/terms' } };

export default function TermsPage() {
  return (
    <MarketingShell>
      <article className="prose-legal mx-auto max-w-3xl px-5 py-16">
        <div className="mb-8 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>DRAFT, needs owner and legal review.</strong> These placeholder terms are not binding until reviewed and completed.
        </div>
        <h1 className="text-3xl font-semibold tracking-tight">Terms of service</h1>
        <h2>The service</h2>
        <p>
          {BRAND.name} monitors public web pages for SEO-relevant changes and alerts you. It is a monitoring aid: it does not guarantee that
          every problem will be detected or that search rankings will be preserved.
        </p>
        <h2>Acceptable use</h2>
        <ul>
          <li>Only add sites you own or are authorised to monitor (for example, on behalf of a client).</li>
          <li>Do not use the service to load-test, attack or scrape third-party sites.</li>
        </ul>
        <h2>Plans and billing</h2>
        <p>
          Paid plans renew monthly or annually until cancelled in the billing portal. The 14-day trial needs no card and moves to the Free
          plan when it ends. [TODO owner: refund policy.]
        </p>
        <h2>Liability</h2>
        <p>[TODO owner/legal: limitation of liability, governing law, entity details.]</p>
      </article>
    </MarketingShell>
  );
}
