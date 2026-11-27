import { MarketingShell } from '@/components/marketing';
import { BRAND } from '@/lib/brand';

export const metadata = { title: 'Privacy policy (draft)', robots: { index: false }, alternates: { canonical: '/privacy' } };

export default function PrivacyPage() {
  return (
    <MarketingShell>
      <article className="prose-legal mx-auto max-w-3xl px-5 py-16">
        <div className="mb-8 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>DRAFT, needs owner and legal review.</strong> This placeholder is not a binding policy. The legal entity, contact address,
          sub-processors and jurisdiction still have to be filled in before launch.
        </div>
        <h1 className="text-3xl font-semibold tracking-tight">Privacy policy</h1>
        <h2>What we collect</h2>
        <ul>
          <li>Account data: your email address, used to sign you in and send alerts.</li>
          <li>Monitoring data: URLs you add and public page data our crawler fetches from them (titles, meta tags, status codes, robots.txt, sitemaps).</li>
          <li>Billing data: handled by Stripe. We store your Stripe customer and subscription IDs, never card numbers.</li>
          <li>Usage data: privacy-friendly, cookie-less analytics (Umami) and internal product events (e.g. “site added”).</li>
          <li>Free instant check: the URL entered and a salted hash of your IP address, used for rate limiting.</li>
        </ul>
        <h2>Cookies</h2>
        <p>We use one strictly necessary, httpOnly session cookie to keep you signed in. No advertising cookies.</p>
        <h2>Sub-processors</h2>
        <p>[TODO owner: list hosting provider, database host, Resend (email), Stripe (payments), Slack (if you connect it).]</p>
        <h2>Retention and deletion</h2>
        <p>[TODO owner: retention period for crawl history; how to request deletion: email {BRAND.supportEmail}.]</p>
        <h2>Contact</h2>
        <p>[TODO owner: legal entity name and address.]</p>
      </article>
    </MarketingShell>
  );
}
