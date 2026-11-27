import Link from 'next/link';
import { MarketingShell } from '@/components/marketing';
import { InstantCheckForm } from '@/components/InstantCheckForm';
import { PricingTable } from '@/components/PricingTable';
import { SeverityBadge } from '@/components/ui';
import { BRAND } from '@/lib/brand';
import { JsonLd } from '@/components/JsonLd';
import { PLANS } from '@/lib/plans';
import { appUrl } from '@/lib/env';

export const metadata = { alternates: { canonical: '/' } };

const DETECTS: { sev: 'critical' | 'warning' | 'info'; items: string[] }[] = [
  {
    sev: 'critical',
    items: [
      'A page that was indexable is now noindex (meta robots or X-Robots-Tag)',
      'robots.txt now blocks the whole site, or paths that used to be crawlable',
      'An indexable page now returns a 5xx server error',
      'A canonical now points to another host (hello, staging) or to a different page',
      'The XML sitemap disappeared',
    ],
  },
  {
    sev: 'warning',
    items: [
      'A page that returned 200 now 404s, 410s or redirects',
      'Title, meta description or H1 removed',
      'Structured data (JSON-LD) became invalid or was removed',
      'hreflang annotations removed',
      'robots.txt starts returning errors',
    ],
  },
  {
    sev: 'info',
    items: ['Title and meta description edits', 'New pages', 'Visible text changes', 'robots.txt edits that block nothing new'],
  },
];

/** Plain-text answers for FAQPage structured data (must match the visible answers). */
const FAQ_PLAIN: Record<string, string> = {
  'Doesn’t Search Console / Ahrefs do this?':
    'Partly, and they’re worth keeping. Search Console reports indexing problems once Google has recrawled the page, which takes days. Ahrefs Webmaster Tools and Semrush run full-site audits on a schedule and email you a health score. IndexSiren answers a narrower question: what changed since the last good state, and does it matter? It can run seconds after a deploy, ranks changes by severity, and sends nothing when nothing important changed.',
  'How is this different from URL-list monitors?':
    'Tools that watch a list of URLs only cover pages you remembered to add. IndexSiren crawls the site (internal links plus your sitemap), up to your plan’s page cap, so a template change that breaks 40 blog posts shows up even if you never listed them.',
  'Will I get flooded with alerts?':
    'No. You get at most one digest per crawl, and only when there is something at Warning level or above. Issues you’ve already seen aren’t repeated. You can snooze issues, ignore URL patterns, or accept the current state as the new baseline in one click.',
  'Does it render JavaScript?':
    'Not in v1. IndexSiren reads the HTML your server sends, which is what Webflow, Framer, most WordPress themes and server-rendered frameworks deliver. If a site only renders content with client-side JavaScript, we tell you that results may be incomplete.',
  'Is the crawler polite?':
    'Yes. IndexSiren’s crawler obeys robots.txt, makes at most 2 requests per second per site, identifies itself clearly, and only requests HTML pages on the host you add.',
  'Do I need to verify site ownership?': 'No. We only read public pages, as any crawler would. You can add client sites without asking them for Search Console access.',
  'What happens after the 14-day trial?':
    'Your workspace moves to the Free plan (1 site, weekly checks) unless you choose a paid plan. We never ask for a card to start.',
};

const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: 'Doesn’t Search Console / Ahrefs do this?',
    a: (
      <>
        Partly, and they’re worth keeping. Search Console reports indexing problems once Google has recrawled the page, which takes days
        and can be too late. Ahrefs Webmaster Tools and Semrush run full-site audits on a schedule and email you when an audit finishes,
        with a health score. {BRAND.name} answers a narrower question: <em>what changed since the last good state, and does it matter?</em>{' '}
        It can run seconds after a deploy, ranks the changes by severity, and sends nothing when nothing important changed.
      </>
    ),
  },
  {
    q: 'How is this different from URL-list monitors?',
    a: (
      <>
        Tools that watch a list of URLs only cover pages you remembered to add. {BRAND.name} crawls the site (internal links plus your
        sitemap), up to your plan’s page cap, so a template change that breaks 40 blog posts shows up even if you never listed them.
      </>
    ),
  },
  {
    q: 'Will I get flooded with alerts?',
    a: (
      <>
        No. You get at most one digest per crawl, and only when there is something at Warning level or above (you can raise that to
        Critical only). Issues you’ve already seen aren’t repeated. You can snooze issues, ignore URL patterns, or accept the current
        state as the new baseline in one click.
      </>
    ),
  },
  {
    q: 'Does it render JavaScript?',
    a: (
      <>
        Not in v1. {BRAND.name} reads the HTML your server sends, which is what Webflow, Framer, most WordPress themes and server-rendered
        frameworks deliver. If a site only renders content with client-side JavaScript, we’ll tell you that results may be incomplete.
      </>
    ),
  },
  {
    q: 'Is the crawler polite?',
    a: (
      <>
        Yes. {BRAND.botName} obeys robots.txt, makes at most 2 requests per second per site, identifies itself clearly, and only requests
        HTML pages on the host you add. <Link href="/bot" className="underline">Details about the bot</Link>.
      </>
    ),
  },
  {
    q: 'Do I need to verify site ownership?',
    a: <>No. We only read public pages, as any crawler would. You can add client sites without asking them for Search Console access.</>,
  },
  {
    q: 'What happens after the 14-day trial?',
    a: <>Your workspace moves to the Free plan (1 site, weekly checks) unless you choose a paid plan. We never ask for a card to start.</>,
  },
];

export default function Landing() {
  return (
    <MarketingShell>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          name: BRAND.name,
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Web',
          url: appUrl() + '/',
          description: 'SEO regression monitoring: crawls sites after each deploy and alerts on noindex, robots.txt blocks, canonical mistakes, 404s and more.',
          offers: (['free', 'freelancer', 'agency', 'studio'] as const).map((id) => ({
            '@type': 'Offer',
            name: PLANS[id].name,
            price: PLANS[id].priceMonthly.toFixed(2),
            priceCurrency: 'USD',
          })),
        }}
      />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: FAQ.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: FAQ_PLAIN[f.q] } })),
        }}
      />
      {/* Hero */}
      <section className="border-b border-slate-200 bg-gradient-to-b from-white to-stone-50">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-16 md:py-24 lg:grid-cols-[1.1fr_1fr] lg:items-center">
          <div>
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600">
              <span className="h-1.5 w-1.5 rounded-full bg-orange-500" /> SEO regression monitoring for agencies and freelancers
            </p>
            <h1 className="text-4xl font-semibold leading-tight tracking-tight text-slate-900 md:text-5xl">
              Catch the deploy that breaks your client’s SEO — before Google does.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-slate-600">
              {BRAND.name} crawls each site after every deploy and on a schedule, compares it with the last good state, and tells you in plain
              English when something important changed: a stray <code className="rounded bg-slate-100 px-1 text-[0.9em]">noindex</code>, a
              robots.txt block, a canonical pointing at staging, money pages returning 404.
            </p>
            <div className="mt-8 max-w-xl" id="check">
              <InstantCheckForm />
            </div>
            <p className="mt-4 text-sm text-slate-500">
              Or <Link href="/login" className="font-medium text-slate-900 underline underline-offset-2">start a 14-day Agency trial</Link> — no
              card required.
            </p>
          </div>
          <DigestPreview />
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto max-w-6xl px-5 py-20">
        <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {[
            ['1. Add a site', 'Paste the URL (and a sitemap if it has one). We take a baseline: status, titles, meta, canonicals, robots directives, hreflang, structured data, robots.txt and sitemap for every page we find.'],
            ['2. Hook it to deploys', 'Add one line to Vercel, Netlify, GitHub Actions or any CI. Each deploy triggers a crawl. Scheduled crawls run daily (weekly on Free) as a safety net.'],
            ['3. Get one clear digest', 'If something important changed, you get one email or Slack message with what broke, which pages, and why it matters. Nothing changed? Nothing sent.'],
          ].map(([t, d]) => (
            <div key={t} className="card p-6">
              <h3 className="font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{d}</p>
            </div>
          ))}
        </div>
        <div className="mt-8 card p-6">
          <p className="text-sm font-medium text-slate-700">Deploy hook example (GitHub Actions step)</p>
          <pre className="code mt-3">{`- name: Tell IndexSiren about the deploy
  run: curl -fsS -X POST "$INDEXSIREN_DEPLOY_HOOK"`}</pre>
        </div>
      </section>

      {/* What we detect */}
      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="text-2xl font-semibold tracking-tight">What {BRAND.name} detects</h2>
          <p className="mt-2 max-w-2xl text-slate-600">
            Severity is about search impact, not page count. Critical means “this can remove pages from Google”. Changes to pages that were
            already broken or noindexed don’t alert.
          </p>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {DETECTS.map((g) => (
              <div key={g.sev} className="rounded-lg border border-slate-200 p-6">
                <SeverityBadge severity={g.sev} />
                <ul className="mt-4 space-y-2 text-sm text-slate-700">
                  {g.items.map((i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-slate-500" aria-hidden="true">–</span>
                      {i}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-6 text-sm text-slate-500">
            Also recorded on every crawl: redirect chains, internal link counts, content hashes, robots.txt contents and sitemap size, so you
            can see exactly what changed and when.
          </p>
        </div>
      </section>

      {/* Positioning */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <h2 className="text-2xl font-semibold tracking-tight">Where it fits</h2>
        <p className="mt-2 max-w-2xl text-slate-600">
          {BRAND.name} doesn’t replace your audit tool. It sits beside it as an alarm for regressions.
        </p>
        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-3 pr-4 font-medium"></th>
                <th className="py-3 pr-4 font-medium">URL-list monitors</th>
                <th className="py-3 pr-4 font-medium">Site audit suites</th>
                <th className="py-3 pr-4 font-medium text-slate-900">{BRAND.name}</th>
              </tr>
            </thead>
            <tbody className="text-slate-700">
              {[
                ['Coverage', 'The URLs you list', 'Whole site', 'Whole site, up to plan cap'],
                ['When it runs', 'On a schedule', 'On a schedule', 'On every deploy + schedule'],
                ['Output', 'Per-URL change alerts', 'Health score and issue list', 'Severity-ranked diff vs. last good state'],
                ['Client-facing', 'Varies', 'PDF exports', 'Shareable report page per site'],
                ['Typical price for ~25 sites', 'Per-URL pricing', 'Often $100+/mo', '$49/mo'],
              ].map(([k, a, b, c]) => (
                <tr key={k} className="border-b border-slate-100">
                  <td className="py-3 pr-4 font-medium text-slate-900">{k}</td>
                  <td className="py-3 pr-4">{a}</td>
                  <td className="py-3 pr-4">{b}</td>
                  <td className="py-3 pr-4 font-medium text-slate-900">{c}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="border-y border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="text-center text-2xl font-semibold tracking-tight">Pricing</h2>
          <p className="mx-auto mt-2 max-w-xl text-center text-slate-600">Simple plans by number of sites. Deploy webhooks on every plan.</p>
          <div className="mt-10">
            <PricingTable />
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-3xl px-5 py-20">
        <h2 className="text-2xl font-semibold tracking-tight">Questions</h2>
        <div className="mt-6 divide-y divide-slate-200 border-y border-slate-200">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-slate-900">
                {f.q}
                <span className="ml-4 text-slate-500 transition group-open:rotate-45">+</span>
              </summary>
              <div className="mt-3 text-sm leading-relaxed text-slate-600">{f.a}</div>
            </details>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-5 text-center">
        <h2 className="text-2xl font-semibold tracking-tight">Check a site now</h2>
        <p className="mt-2 text-slate-600">See what {BRAND.name} finds on one of your client sites today. Takes about a minute.</p>
        <div className="mx-auto mt-6 max-w-xl text-left">
          <InstantCheckForm size="sm" />
        </div>
      </section>
    </MarketingShell>
  );
}

function DigestPreview() {
  return (
    <div className="card overflow-hidden shadow-sm" aria-label="Example alert digest">
      <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-500">
        Example digest · <span className="font-medium text-slate-700">[Critical] client-site.com: 2 critical, 1 warning</span>
      </div>
      <div className="space-y-4 p-5 text-sm">
        <p className="text-slate-600">{BRAND.name} found new SEO problems on client-site.com after a deploy.</p>
        <div className="border-l-4 border-red-600 bg-red-50/40 px-4 py-3">
          <div className="text-xs font-semibold text-red-700">CRITICAL</div>
          <div className="font-medium">12 pages became noindex</div>
          <div className="text-slate-600">Google will drop the affected pages from search results the next time it crawls them.</div>
        </div>
        <div className="border-l-4 border-red-600 bg-red-50/40 px-4 py-3">
          <div className="text-xs font-semibold text-red-700">CRITICAL</div>
          <div className="font-medium">3 pages now declare a canonical on a different host</div>
          <div className="text-slate-600">Google may index the other host (often staging) and drop these pages.</div>
        </div>
        <div className="border-l-4 border-amber-500 bg-amber-50/40 px-4 py-3">
          <div className="text-xs font-semibold text-amber-700">WARNING</div>
          <div className="font-medium">1 page that used to load now returns 404</div>
          <div className="text-slate-600">Links and rankings pointing at it are lost unless it’s restored or redirected.</div>
        </div>
        <p className="text-xs text-slate-500">Illustrative example, not a real customer.</p>
      </div>
    </div>
  );
}
