import { safeFetch, type FetchResult } from './fetcher';
import { extractPage, parseSitemap } from './extract';
import { isAllowed, robotsFromResponse, rulesFor, type ParsedRobots } from './robots';
import { looksLikePage, normalizeUrl } from './url';
import type { CrawlResult, PageSnapshot, SiteSnapshot } from './types';
import { USER_AGENT, isTest } from '../env';

export interface CrawlOptions {
  startUrl: string;
  sitemapUrl?: string | null;
  maxPages: number;
  /** URLs to (re)check first, e.g. pages from the baseline crawl. */
  seedUrls?: string[];
  /** Requests per second per host. Capped at 2. */
  rps?: number;
  concurrency?: number;
  fetcher?: (url: string) => Promise<FetchResult>;
  onProgress?: (fetched: number) => void;
  maxSitemapUrls?: number;
}

const MAX_SITEMAP_CHILDREN = 10;

function emptyPage(url: string): PageSnapshot {
  return {
    url,
    finalUrl: null,
    status: 0,
    redirectChain: [],
    contentType: null,
    title: null,
    metaDescription: null,
    h1: null,
    canonical: null,
    metaRobots: null,
    xRobotsTag: null,
    hreflang: [],
    jsonld: null,
    internalLinkCount: 0,
    contentHash: null,
    error: null,
  };
}

class RateLimiter {
  private next = 0;
  constructor(private intervalMs: number) {}
  async wait() {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.intervalMs;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  }
}

export async function crawlSite(opts: CrawlOptions): Promise<CrawlResult> {
  const fetcher = opts.fetcher ?? ((u: string) => safeFetch(u));
  const notes: string[] = [];
  const start = normalizeUrl(opts.startUrl);
  if (!start) throw new Error('Invalid start URL');
  const origin = new URL(start).origin;
  const host = new URL(start).host.toLowerCase();

  // Politeness cap: <=2 req/s per host. Only the test environment may go faster (local fixtures).
  const maxRps = isTest() ? 100 : 2;
  const rps = Math.min(Math.max(opts.rps ?? Number(process.env.CRAWL_RPS ?? 2), 0.1), maxRps);
  let interval = 1000 / rps;

  // robots.txt (fetched first, also a monitored field)
  const robotsUrl = origin + '/robots.txt';
  const robotsRes = await fetcher(robotsUrl);
  const robotsStatus = robotsRes.error && robotsRes.status === 0 ? 0 : robotsRes.status;
  const robots: ParsedRobots = robotsFromResponse(robotsStatus || 503, robotsRes.body);
  if (robotsStatus === 0 || robotsStatus >= 500) notes.push(`robots.txt unreachable (${robotsRes.error ?? robotsStatus}); treating site as fully disallowed per RFC 9309`);
  const { crawlDelay } = rulesFor(robots, USER_AGENT);
  if (crawlDelay && crawlDelay * 1000 > interval) interval = Math.min(crawlDelay * 1000, 10_000);
  const limiter = new RateLimiter(interval);

  // sitemap
  const site: SiteSnapshot = {
    robotsStatus: robotsStatus,
    robotsTxt: robotsStatus >= 200 && robotsStatus < 300 ? (robotsRes.body ?? '').slice(0, 100_000) : null,
    sitemapUrl: null,
    sitemapFound: false,
    sitemapUrlCount: 0,
  };
  const sitemapCandidates = [opts.sitemapUrl, ...robots.sitemaps, origin + '/sitemap.xml'].filter(Boolean) as string[];
  const sitemapPageUrls: string[] = [];
  const maxSitemapUrls = opts.maxSitemapUrls ?? 50_000;
  for (const cand of [...new Set(sitemapCandidates)]) {
    const smUrl = normalizeUrl(cand, origin);
    if (!smUrl || new URL(smUrl).host.toLowerCase() !== host) continue;
    await limiter.wait();
    const r = await fetcher(smUrl);
    if (r.status !== 200 || !r.body) continue;
    const parsed = parseSitemap(r.body);
    if (parsed.urls.length === 0 && parsed.sitemaps.length === 0) continue;
    site.sitemapUrl = smUrl;
    site.sitemapFound = true;
    sitemapPageUrls.push(...parsed.urls);
    for (const child of parsed.sitemaps.slice(0, MAX_SITEMAP_CHILDREN)) {
      const cu = normalizeUrl(child, origin);
      if (!cu || new URL(cu).host.toLowerCase() !== host) continue;
      await limiter.wait();
      const cr = await fetcher(cu);
      if (cr.status === 200 && cr.body) sitemapPageUrls.push(...parseSitemap(cr.body).urls);
      if (sitemapPageUrls.length >= maxSitemapUrls) break;
    }
    break;
  }
  site.sitemapUrlCount = sitemapPageUrls.length;

  // frontier
  const queue: string[] = [];
  const queued = new Set<string>();
  const enqueue = (raw: string) => {
    const n = normalizeUrl(raw, origin);
    if (!n) return;
    const u = new URL(n);
    if (u.host.toLowerCase() !== host) return;
    if (!looksLikePage(u)) return;
    if (queued.has(n)) return;
    queued.add(n);
    queue.push(n);
  };
  enqueue(start);
  for (const s of opts.seedUrls ?? []) enqueue(s);
  for (const s of sitemapPageUrls) enqueue(s);

  const pages: PageSnapshot[] = [];
  let fetched = 0;
  const concurrency = Math.max(1, Math.min(opts.concurrency ?? 2, 4));

  let inflight = 0;
  const worker = async () => {
    while (fetched < opts.maxPages) {
      if (!queue.length) {
        if (inflight === 0) break;
        await new Promise((r) => setTimeout(r, 20));
        continue;
      }
      const url = queue.shift()!;
      const snap = emptyPage(url);
      if (!isAllowed(robots, USER_AGENT, url)) {
        snap.status = -1;
        snap.error = 'Blocked by robots.txt';
        pages.push(snap);
        continue;
      }
      fetched++;
      inflight++;
      let r: FetchResult;
      try {
        await limiter.wait();
        r = await fetcher(url);
      } finally {
        inflight--;
      }
      opts.onProgress?.(fetched);
      snap.finalUrl = r.finalUrl;
      snap.status = r.status;
      snap.redirectChain = r.redirectChain;
      snap.contentType = r.headers['content-type'] ?? null;
      snap.xRobotsTag = r.headers['x-robots-tag'] ?? null;
      snap.error = r.error;
      const isHtml = (snap.contentType ?? '').includes('html');
      if (r.body && isHtml && r.status >= 200 && r.status < 300) {
        const ex = extractPage(r.body, r.finalUrl);
        snap.title = ex.title;
        snap.metaDescription = ex.metaDescription;
        snap.h1 = ex.h1;
        snap.canonical = ex.canonical;
        snap.metaRobots = ex.metaRobots;
        snap.hreflang = ex.hreflang;
        snap.jsonld = ex.jsonld;
        snap.internalLinkCount = ex.internalLinks.length;
        snap.contentHash = ex.contentHash;
        if (new URL(r.finalUrl).host.toLowerCase() === host) for (const l of ex.internalLinks) enqueue(l);
      }
      pages.push(snap);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  if (queue.length && fetched >= opts.maxPages) notes.push(`Page cap of ${opts.maxPages} reached; ${queue.length} more URLs were not checked`);
  return { site, pages, notes };
}
