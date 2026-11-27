/**
 * Single-snapshot audit used by the free instant check: finds problems that exist right
 * now (no baseline needed). Pure.
 */
import type { CrawlResult, PageSnapshot } from '../crawler/types';
import { hasNoindex } from '../crawler/extract';
import { isAllowed, robotsFromResponse } from '../crawler/robots';
import { hostOf, sameDocumentKey, sameRegistrableDomain } from '../crawler/url';
import type { Severity } from './engine';

export type AuditRule =
  | 'homepage_noindex'
  | 'site_unreachable'
  | 'robots_blocks_root'
  | 'robots_unreachable'
  | 'pages_noindex'
  | 'canonical_other_host'
  | 'canonical_broken'
  | 'pages_5xx'
  | 'pages_4xx'
  | 'missing_title'
  | 'missing_meta_description'
  | 'missing_h1'
  | 'jsonld_invalid'
  | 'no_sitemap'
  | 'js_only'
  | 'redirects_offsite';

export interface AuditFinding {
  rule: AuditRule;
  severity: Severity;
  title: string;
  detail: string;
  urls: string[];
}

export interface AuditResult {
  url: string;
  pagesChecked: number;
  findings: AuditFinding[];
  sitemapFound: boolean;
  robotsStatus: number | null;
}

const n = (k: number) => (k === 1 ? '1 page' : `${k} pages`);
const v = (k: number, one: string, many: string) => (k === 1 ? one : many);

export function auditCrawl(startUrl: string, crawl: CrawlResult): AuditResult {
  const findings: AuditFinding[] = [];
  const pagesFetched = crawl.pages.filter((p) => p.status !== -1);
  const effectiveStart = crawl.site.effectiveUrl ?? startUrl;
  const home =
    crawl.pages.find((p) => sameDocumentKey(p.url) === sameDocumentKey(effectiveStart)) ??
    crawl.pages.find((p) => sameDocumentKey(p.url) === sameDocumentKey(startUrl)) ??
    crawl.pages[0];
  const robots = robotsFromResponse(crawl.site.robotsStatus || 503, crawl.site.robotsTxt);
  const root = new URL('/', effectiveStart).toString();
  // robots.txt failed at the network level (not an HTTP error) and no page answered either.
  const siteDown = crawl.site.robotsStatus === 0 && pagesFetched.every((p) => p.status === 0);

  if (siteDown) {
    findings.push({
      rule: 'site_unreachable',
      severity: 'critical',
      title: 'The site could not be reached',
      detail: 'The server did not respond (connection refused, DNS failure or timeout). If Google sees the same, pages will drop out of search.',
      urls: [startUrl],
    });
  } else if (crawl.site.robotsStatus === 0 || (crawl.site.robotsStatus ?? 0) >= 500) {
    findings.push({
      rule: 'robots_unreachable',
      severity: 'critical',
      title: 'robots.txt cannot be fetched',
      detail: 'Google treats an unreachable robots.txt (server error or timeout) as "do not crawl this site".',
      urls: [new URL('/robots.txt', startUrl).toString()],
    });
  } else if (!isAllowed(robots, 'Googlebot', root)) {
    findings.push({
      rule: 'robots_blocks_root',
      severity: 'critical',
      title: 'robots.txt blocks Google from the whole site',
      detail: 'robots.txt disallows "/" for Googlebot. Search engines are told not to crawl anything.',
      urls: [new URL('/robots.txt', startUrl).toString()],
    });
  }

  const ok = (p: PageSnapshot) => p.status === 200 && p.redirectChain.length === 0;
  const noindex = (p: PageSnapshot) => hasNoindex(p.metaRobots) || hasNoindex(p.xRobotsTag);

  if (home && ok(home) && noindex(home)) {
    findings.push({
      rule: 'homepage_noindex',
      severity: 'critical',
      title: 'Your homepage is set to noindex',
      detail: 'Google will remove the homepage from search results. This is often a staging setting shipped to production.',
      urls: [home.url],
    });
  }
  const otherNoindex = pagesFetched.filter((p) => p !== home && ok(p) && noindex(p));
  if (otherNoindex.length) {
    findings.push({
      rule: 'pages_noindex',
      severity: 'info',
      title: `${n(otherNoindex.length)} ${v(otherNoindex.length, 'is', 'are')} set to noindex`,
      detail: 'These pages ask not to be indexed. Fine if intentional (e.g. thank-you pages); a problem if not.',
      urls: otherNoindex.map((p) => p.url),
    });
  }

  const byKey = new Map(crawl.pages.map((p) => [sameDocumentKey(p.url), p]));
  const otherHost: string[] = [];
  const broken: string[] = [];
  for (const p of pagesFetched) {
    if (!ok(p) || !p.canonical) continue;
    const ph = hostOf(p.finalUrl ?? p.url);
    const ch = hostOf(p.canonical);
    if (ph && ch && ph !== ch) {
      otherHost.push(p.url);
      continue;
    }
    const target = byKey.get(sameDocumentKey(p.canonical));
    if (target && target.status !== -1 && (target.status >= 400 || target.status === 0)) broken.push(p.url);
  }
  if (otherHost.length) {
    findings.push({
      rule: 'canonical_other_host',
      severity: 'critical',
      title: `${n(otherHost.length)} ${v(otherHost.length, 'declares', 'declare')} a canonical on a different host`,
      detail: 'Google may index the other host (often staging or an old domain) instead of these pages.',
      urls: otherHost,
    });
  }
  if (broken.length) {
    findings.push({
      rule: 'canonical_broken',
      severity: 'warning',
      title: `${n(broken.length)} ${v(broken.length, 'points its', 'point their')} canonical at a broken URL`,
      detail: 'The canonical target returns an error, so Google may ignore the tag or drop the page.',
      urls: broken,
    });
  }

  const s5 = pagesFetched.filter((p) => p.status >= 500 || p.status === 0);
  if (s5.length && !siteDown)
    findings.push({
      rule: 'pages_5xx',
      severity: 'critical',
      title: `${n(s5.length)} ${v(s5.length, 'returns a server error or times out', 'return a server error or time out')}`,
      detail: 'Pages that fail to load cannot rank and slow down Google’s crawling of the site.',
      urls: s5.map((p) => p.url),
    });
  const s4 = pagesFetched.filter((p) => p.status >= 400 && p.status < 500);
  if (s4.length)
    findings.push({
      rule: 'pages_4xx',
      severity: 'warning',
      title: `${n(s4.length)} linked internally ${v(s4.length, 'returns', 'return')} 4xx`,
      detail: 'Internal links to missing pages waste crawl budget and frustrate visitors.',
      urls: s4.map((p) => p.url),
    });

  const html = pagesFetched.filter((p) => ok(p) && (p.contentType ?? '').includes('html'));
  const noTitle = html.filter((p) => !p.title);
  if (noTitle.length)
    findings.push({
      rule: 'missing_title',
      severity: 'warning',
      title: `${n(noTitle.length)} ${v(noTitle.length, 'has', 'have')} no <title>`,
      detail: 'Google will invent a title for search results, usually a worse one.',
      urls: noTitle.map((p) => p.url),
    });
  const noDesc = html.filter((p) => !p.metaDescription && !noindex(p));
  if (noDesc.length)
    findings.push({
      rule: 'missing_meta_description',
      severity: 'info',
      title: `${n(noDesc.length)} ${v(noDesc.length, 'has', 'have')} no meta description`,
      detail: 'Snippets will be auto-generated from page text.',
      urls: noDesc.map((p) => p.url),
    });
  const noH1 = html.filter((p) => !p.h1);
  if (noH1.length)
    findings.push({
      rule: 'missing_h1',
      severity: 'info',
      title: `${n(noH1.length)} ${v(noH1.length, 'has', 'have')} no H1 heading`,
      detail: 'Not fatal, but usually a template issue.',
      urls: noH1.map((p) => p.url),
    });
  const badJson = html.filter((p) => p.jsonld && p.jsonld.validCount < p.jsonld.count);
  if (badJson.length)
    findings.push({
      rule: 'jsonld_invalid',
      severity: 'warning',
      title: `${n(badJson.length)} ${v(badJson.length, 'has', 'have')} invalid structured data (JSON-LD)`,
      detail: 'Google cannot parse the markup, so rich results will not show.',
      urls: badJson.map((p) => p.url),
    });
  if (!crawl.site.sitemapFound)
    findings.push({
      rule: 'no_sitemap',
      severity: 'info',
      title: 'No XML sitemap found',
      detail: 'We checked robots.txt and /sitemap.xml. A sitemap helps Google find new pages faster.',
      urls: [],
    });
  const startFinalHost = crawl.site.startFinalUrl ? hostOf(crawl.site.startFinalUrl) : null;
  const offsite = !!startFinalHost && !sameRegistrableDomain(new URL(startUrl).host, startFinalHost);
  if (offsite)
    findings.push({
      rule: 'redirects_offsite',
      severity: 'warning',
      title: `This URL redirects to another domain (${startFinalHost})`,
      detail: 'We only checked the address you entered. If the move is intended, run the check on the new domain; if not, the redirect is sending visitors and Google elsewhere.',
      urls: [crawl.site.startFinalUrl!],
    });
  if (!offsite && home && ok(home) && home.internalLinkCount === 0 && html.length <= 1)
    findings.push({
      rule: 'js_only',
      severity: 'info',
      title: 'The homepage has no crawlable links in its HTML',
      detail: 'The site may render with JavaScript. IndexSiren v1 reads server HTML only, so results may be incomplete.',
      urls: [home.url],
    });

  const rank = { critical: 3, warning: 2, info: 1 } as const;
  findings.sort((a, b) => rank[b.severity] - rank[a.severity]);
  return {
    url: effectiveStart,
    pagesChecked: pagesFetched.length,
    findings,
    sitemapFound: crawl.site.sitemapFound,
    robotsStatus: crawl.site.robotsStatus,
  };
}
