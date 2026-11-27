import { MarketingShell } from '@/components/marketing';
import { BRAND } from '@/lib/brand';

export const metadata = { title: `About ${BRAND.botName}`, alternates: { canonical: '/bot' } };

export default function BotPage() {
  return (
    <MarketingShell>
      <article className="prose-legal mx-auto max-w-3xl px-5 py-16">
        <h1 className="text-3xl font-semibold tracking-tight">{BRAND.botName}</h1>
        <p className="mt-4">
          {BRAND.botName} is the crawler behind {BRAND.name}, an SEO regression monitor. It visits websites that our users have added for
          monitoring (or that someone entered into our free one-off check) to detect changes such as noindex tags, robots.txt blocks or
          broken pages.
        </p>
        <h2>How to recognise it</h2>
        <p>Requests carry this User-Agent:</p>
        <pre className="code">{BRAND.userAgent}</pre>
        <h2>What it does</h2>
        <ul>
          <li>Fetches /robots.txt first and obeys it. Rules for <code>{BRAND.botName}</code> apply, falling back to <code>*</code>.</li>
          <li>Makes at most 2 requests per second to a host, with up to 2 connections. It honours Crawl-delay up to 10 seconds.</li>
          <li>Requests HTML pages, robots.txt and XML sitemaps only. It doesn’t download images, scripts or other assets and doesn’t run JavaScript.</li>
          <li>Stays on the hostname that was added. It doesn’t follow links to other domains.</li>
          <li>Stops at the page cap of the user’s plan (25 pages for a one-off check).</li>
          <li>Doesn’t submit forms, log in, or follow links marked rel=&quot;nofollow&quot;.</li>
        </ul>
        <h2>How to block it</h2>
        <p>Add this to your robots.txt:</p>
        <pre className="code">{`User-agent: ${BRAND.botName}\nDisallow: /`}</pre>
        <p>
          Questions or problems? Email <a className="underline" href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a> and we’ll
          stop crawling your site.
        </p>
      </article>
    </MarketingShell>
  );
}
