import { safeFetch, LIMITS, type FetchResult } from './fetcher';
import { extractPage, parseSitemap } from './extract';
import { isAllowed, robotsFromResponse, rulesFor, type ParsedRobots } from './robots';
import { looksLikePage, normalizeUrl, sameRegistrableDomain, sameSiteHost, stripTrackingParams } from './url';
import type { CrawlResult, PageSnapshot, SiteSnapshot } from './types';
import { USER_AGENT, isTest } from '../env';

export type FetchKind = 'page' | 'robots' | 'sitemap';

export interface CrawlOptions {
  startUrl: string;
  sitemapUrl?: string | null;
  maxPages: number;
  /** URLs to (re)check first, e.g. pages from the baseline crawl. */
  seedUrls?: string[];
  /** Requests per second per host. Capped at 2. */
  rps?: number;
  concurrency?: number;
  fetcher?: (url: string, kind: FetchKind) => Promise<FetchResult>;
  /** Called after every page fetch (used for the crawl heartbeat). */
  onProgress?: (fetched: number) => void | Promise<void>;
  maxSitemapUrls?: number;
  /** Stop crawling (keeping results so far) once this much time has passed. */
  maxDurationMs?: number;
  /** Abort signal (e.g. pg-boss job expiry); stops the crawl early. */
  signal?: AbortSignal;
  /**
   * The URL the baseline crawl adopted when its start URL redirected (crawls.effective_url).
   * Later crawls never re-home to any other host; they keep checking this one.
   */
  baselineEffectiveUrl?: string | null;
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
  setInterval(ms: number) {
    this.intervalMs = ms;
  }
  async wait() {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.intervalMs;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  }
}

const defaultFetcher = (url: string, kind: FetchKind) => safeFetch(url, { maxBytes: LIMITS[kind === 'page' ? 'html' : kind] });

/** Fill a snapshot from a fetch result; returns the internal links found. */
function fillSnapshot(snap: PageSnapshot, r: FetchResult): string[] {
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
    return ex.internalLinks;
  }
  return [];
}

export async function crawlSite(opts: CrawlOptions): Promise<CrawlResult> {
  const fetcher = opts.fetcher ?? defaultFetcher;
  const notes: string[] = [];
  const requestedStart = normalizeUrl(opts.startUrl);
  if (!requestedStart) throw new Error('Invalid start URL');
  const startedAt = Date.now();
  const outOfTime = () => (opts.maxDurationMs !== undefined && Date.now() - startedAt > opts.maxDurationMs) || !!opts.signal?.aborted;

  // Politeness cap: <=2 req/s per host. Only the test environment may go faster (local fixtures).
  const maxRps = isTest() ? 100 : 2;
  const rps = Math.min(Math.max(opts.rps ?? Number(process.env.CRAWL_RPS ?? 2), 0.1), maxRps);
  const baseInterval = 1000 / rps;

  async function loadRobots(origin: string) {
    const res = await fetcher(origin + '/robots.txt', 'robots');
    const status = res.error && res.status === 0 ? 0 : res.status;
    return { res, status, parsed: robotsFromResponse(status || 503, res.body) as ParsedRobots };
  }

  // 1. robots.txt for the requested host
  let origin = new URL(requestedStart).origin;
  let host = new URL(requestedStart).host.toLowerCase();
  let robotsInfo = await loadRobots(origin);
  const limiter = new RateLimiter(baseInterval);
  const applyCrawlDelay = (parsed: ParsedRobots) => {
    const { crawlDelay } = rulesFor(parsed, USER_AGENT);
    limiter.setInterval(crawlDelay && crawlDelay * 1000 > baseInterval ? Math.min(crawlDelay * 1000, 10_000) : baseInterval);
  };
  applyCrawlDelay(robotsInfo.parsed);

  // 2. Resolve the start URL. If it redirects to another host (e.g. apex -> www, or a new domain),
  //    adopt the final host for the rest of the crawl and record it.
  const pages: PageSnapshot[] = [];
  let fetched = 0;
  let start = requestedStart;
  let startLinks: string[] = [];
  let startFinalUrl: string | null = null;
  const startSnap = emptyPage(requestedStart);
  if (!isAllowed(robotsInfo.parsed, USER_AGENT, requestedStart)) {
    startSnap.status = -1;
    startSnap.error = 'Blocked by robots.txt';
    pages.push(startSnap);
  } else {
    await limiter.wait();
    const r = await fetcher(requestedStart, 'page');
    fetched++;
    startLinks = fillSnapshot(startSnap, r);
    pages.push(startSnap);
    const finalHost = (() => {
      try {
        return new URL(r.finalUrl).host.toLowerCase();
      } catch {
        return host;
      }
    })();
    startFinalUrl = r.finalUrl;
    const expectedHost = opts.baselineEffectiveUrl ? new URL(opts.baselineEffectiveUrl).host.toLowerCase() : null;
    if (r.redirectChain.length && finalHost !== host && r.status > 0) {
      // Adopt the redirect target only when it is the same site (same registrable domain, e.g.
      // apex -> www) and, on later crawls, only if it is the host the baseline adopted.
      const adopt = sameRegistrableDomain(host, finalHost) && (!expectedHost || expectedHost === finalHost);
      if (adopt) {
        notes.push(`Start URL redirects to ${r.finalUrl}; crawling ${finalHost} instead of ${host}`);
        start = normalizeUrl(r.finalUrl) ?? requestedStart;
      } else {
        notes.push(`Start URL redirects to ${r.finalUrl} (${sameRegistrableDomain(host, finalHost) ? 'a different host than the baseline' : 'a different domain'}); not following it`);
        if (expectedHost && expectedHost !== host) start = normalizeUrl(opts.baselineEffectiveUrl!) ?? requestedStart; // keep checking the baseline's host
      }
    } else if (expectedHost && expectedHost !== host) {
      start = normalizeUrl(opts.baselineEffectiveUrl!) ?? requestedStart;
    }
    if (start !== requestedStart) {
      host = new URL(start).host.toLowerCase();
      origin = new URL(start).origin;
      robotsInfo = await loadRobots(origin);
    }
  }
  const robots = robotsInfo.parsed;
  if (robotsInfo.status === 0 || robotsInfo.status >= 500)
    notes.push(`robots.txt unreachable (${robotsInfo.res.error ?? robotsInfo.status}); treating site as fully disallowed per RFC 9309`);
  applyCrawlDelay(robots);

  /** Same site = same host, ignoring a leading "www.". Variants are rewritten to the crawl host. */
  const toCrawlHost = (raw: string): string | null => {
    const n = normalizeUrl(raw, origin);
    if (!n) return null;
    const u = new URL(n);
    const h = u.host.toLowerCase();
    if (h !== host) {
      if (!sameSiteHost(h, host)) return null;
      u.host = host;
      u.protocol = new URL(origin).protocol;
    }
    return u.toString();
  };

  // 3. sitemap
  const site: SiteSnapshot = {
    robotsStatus: robotsInfo.status,
    robotsTxt: robotsInfo.status >= 200 && robotsInfo.status < 300 ? (robotsInfo.res.body ?? '').slice(0, LIMITS.robots) : null,
    sitemapUrl: null,
    sitemapFound: false,
    sitemapUrlCount: 0,
    effectiveUrl: start !== requestedStart ? start : null,
    startFinalUrl,
  };
  const sitemapCandidates = [opts.sitemapUrl, ...robots.sitemaps, origin + '/sitemap.xml'].filter(Boolean) as string[];
  const sitemapPageUrls: string[] = [];
  const maxSitemapUrls = opts.maxSitemapUrls ?? 50_000;
  for (const cand of [...new Set(sitemapCandidates)]) {
    if (outOfTime()) break;
    const smUrl = toCrawlHost(cand);
    if (!smUrl) continue;
    await limiter.wait();
    const r = await fetcher(smUrl, 'sitemap');
    if (r.status !== 200 || !r.body) continue;
    const parsed = parseSitemap(r.body);
    if (parsed.urls.length === 0 && parsed.sitemaps.length === 0) continue;
    site.sitemapUrl = smUrl;
    site.sitemapFound = true;
    sitemapPageUrls.push(...parsed.urls);
    for (const child of parsed.sitemaps.slice(0, MAX_SITEMAP_CHILDREN)) {
      const cu = toCrawlHost(child);
      if (!cu || outOfTime()) continue;
      await limiter.wait();
      const cr = await fetcher(cu, 'sitemap');
      if (cr.status === 200 && cr.body) sitemapPageUrls.push(...parseSitemap(cr.body).urls);
      if (sitemapPageUrls.length >= maxSitemapUrls) break;
    }
    break;
  }
  site.sitemapUrlCount = sitemapPageUrls.length;

  // 4. frontier
  const queue: string[] = [];
  const queued = new Set<string>([requestedStart]);
  const enqueue = (raw: string) => {
    const t = toCrawlHost(raw);
    if (!t) return;
    const n = stripTrackingParams(t);
    const u = new URL(n);
    if (!looksLikePage(u)) return;
    if (queued.has(n)) return;
    queued.add(n);
    queue.push(n);
  };
  enqueue(start);
  for (const s of opts.seedUrls ?? []) enqueue(s);
  for (const s of sitemapPageUrls) enqueue(s);
  for (const l of startLinks) enqueue(l);

  const concurrency = Math.max(1, Math.min(opts.concurrency ?? 2, 4));
  let inflight = 0;
  let stoppedForTime = false;
  const worker = async () => {
    while (fetched < opts.maxPages) {
      if (outOfTime()) {
        stoppedForTime = true;
        break;
      }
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
        r = await fetcher(url, 'page');
      } finally {
        inflight--;
      }
      const links = fillSnapshot(snap, r);
      if (sameSiteHost(new URL(r.finalUrl).host.toLowerCase(), host)) for (const l of links) enqueue(l);
      pages.push(snap);
      await opts.onProgress?.(fetched);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  if (stoppedForTime) notes.push(opts.signal?.aborted ? 'Crawl was stopped early (job expired)' : `Time budget reached; ${queue.length} URLs were not checked`);
  else if (queue.length && fetched >= opts.maxPages) notes.push(`Page cap of ${opts.maxPages} reached; ${queue.length} more URLs were not checked`);
  return { site, pages, notes };
}
