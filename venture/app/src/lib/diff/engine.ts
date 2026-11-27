/**
 * Diff engine: compares a crawl against the site's baseline crawl and emits changes with
 * severities. Pure and deterministic; no I/O.
 */
import type { PageSnapshot, SiteSnapshot } from '../crawler/types';
import { hasNoindex } from '../crawler/extract';
import { isAllowed, robotsFromResponse } from '../crawler/robots';
import { hostOf, matchesIgnore, sameDocumentKey, sameRegistrableDomain } from '../crawler/url';

export type Severity = 'critical' | 'warning' | 'info';

export const SEVERITY_RANK: Record<Severity, number> = { critical: 3, warning: 2, info: 1 };

export type Rule =
  // critical
  | 'noindex_added'
  | 'robots_blocks_root'
  | 'robots_blocks_page'
  | 'page_5xx'
  | 'canonical_host_changed'
  | 'canonical_points_elsewhere'
  | 'sitemap_disappeared'
  | 'site_redirects_offsite'
  // warning
  | 'page_404'
  | 'page_4xx'
  | 'page_redirects'
  | 'page_unreachable'
  | 'title_removed'
  | 'meta_description_removed'
  | 'h1_removed'
  | 'jsonld_invalid'
  | 'jsonld_removed'
  | 'hreflang_removed'
  | 'robots_unreachable'
  // info
  | 'title_changed'
  | 'meta_description_changed'
  | 'canonical_removed'
  | 'new_page'
  | 'content_changed'
  | 'robots_changed'
  | 'sitemap_size_changed';

export const RULE_SEVERITY: Record<Rule, Severity> = {
  noindex_added: 'critical',
  robots_blocks_root: 'critical',
  robots_blocks_page: 'critical',
  page_5xx: 'critical',
  canonical_host_changed: 'critical',
  canonical_points_elsewhere: 'critical',
  sitemap_disappeared: 'critical',
  site_redirects_offsite: 'critical',
  page_404: 'warning',
  page_4xx: 'warning',
  page_redirects: 'warning',
  page_unreachable: 'warning',
  title_removed: 'warning',
  meta_description_removed: 'warning',
  h1_removed: 'warning',
  jsonld_invalid: 'warning',
  jsonld_removed: 'warning',
  hreflang_removed: 'warning',
  robots_unreachable: 'warning',
  title_changed: 'info',
  meta_description_changed: 'info',
  canonical_removed: 'info',
  new_page: 'info',
  content_changed: 'info',
  robots_changed: 'info',
  sitemap_size_changed: 'info',
};

export interface Change {
  rule: Rule;
  severity: Severity;
  /** null for site-level changes */
  url: string | null;
  before: string | null;
  after: string | null;
  /** stable identity used to dedupe across crawls */
  fingerprint: string;
}

export interface Snapshot {
  site: SiteSnapshot;
  pages: PageSnapshot[];
}

export interface DiffOptions {
  ignorePatterns?: string[];
  /** Agent used to evaluate robots.txt changes from Google's point of view. */
  seoAgent?: string;
}

/** A page that was fetched successfully and is indexable. */
export function isIndexable(p: PageSnapshot): boolean {
  return p.status === 200 && !hasNoindex(p.metaRobots) && !hasNoindex(p.xRobotsTag);
}

const isRedirected = (p: PageSnapshot) => p.redirectChain.length > 0;

/** The page's own effective URL (final URL after redirects). */
const selfUrl = (p: PageSnapshot) => p.finalUrl ?? p.url;

function isSelfCanonical(p: PageSnapshot): boolean {
  return !p.canonical || sameDocumentKey(p.canonical) === sameDocumentKey(selfUrl(p));
}

function mk(rule: Rule, url: string | null, before: unknown, after: unknown): Change {
  const s = (v: unknown) => (v === null || v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v));
  return {
    rule,
    severity: RULE_SEVERITY[rule],
    url,
    before: s(before),
    after: s(after),
    fingerprint: `${rule}|${url ?? '*'}`,
  };
}

function statusLabel(p: PageSnapshot): string {
  if (p.status === 0) return p.error ? `error: ${p.error}` : 'no response';
  if (isRedirected(p)) return `${p.redirectChain[0].status} → ${p.finalUrl}`;
  return String(p.status);
}

export function diffPage(base: PageSnapshot, cur: PageSnapshot): Change[] {
  const out: Change[] = [];
  const url = base.url;
  const wasOk = base.status === 200 && !isRedirected(base);
  const wasIndexable = wasOk && isIndexable(base);

  // Not fetched this time because robots blocks it: handled at site level.
  if (cur.status === -1) return out;

  // --- status changes (only meaningful if the page was healthy before)
  if (wasOk) {
    if (cur.status >= 500) {
      if (wasIndexable) out.push(mk('page_5xx', url, base.status, cur.status));
      return out;
    }
    if (cur.status === 0) {
      out.push(mk('page_unreachable', url, base.status, statusLabel(cur)));
      return out;
    }
    if (cur.status === 404 || cur.status === 410) {
      out.push(mk('page_404', url, base.status, cur.status));
      return out;
    }
    if (cur.status >= 400) {
      out.push(mk('page_4xx', url, base.status, cur.status));
      return out;
    }
    if (isRedirected(cur) || (cur.status >= 300 && cur.status < 400)) {
      out.push(mk('page_redirects', url, base.status, statusLabel(cur)));
      return out;
    }
  }

  // Content comparisons only when both are plain 200 pages.
  if (!(wasOk && cur.status === 200 && !isRedirected(cur))) return out;

  // --- indexability
  const nowNoindex = hasNoindex(cur.metaRobots) || hasNoindex(cur.xRobotsTag);
  if (wasIndexable && nowNoindex) {
    const where = hasNoindex(cur.metaRobots) ? `meta robots: ${cur.metaRobots}` : `X-Robots-Tag: ${cur.xRobotsTag}`;
    out.push(mk('noindex_added', url, base.metaRobots ?? 'index', where));
  }

  // --- canonical
  if (cur.canonical !== base.canonical) {
    const baseKey = base.canonical ? sameDocumentKey(base.canonical) : sameDocumentKey(selfUrl(base));
    const curKey = cur.canonical ? sameDocumentKey(cur.canonical) : null;
    if (cur.canonical && curKey !== baseKey) {
      const baseHost = hostOf(base.canonical ?? selfUrl(base));
      const curHost = hostOf(cur.canonical);
      if (wasIndexable && baseHost && curHost && baseHost !== curHost) {
        out.push(mk('canonical_host_changed', url, base.canonical, cur.canonical));
      } else if (wasIndexable && !isSelfCanonical(cur)) {
        out.push(mk('canonical_points_elsewhere', url, base.canonical, cur.canonical));
      }
    } else if (!cur.canonical && base.canonical) {
      out.push(mk('canonical_removed', url, base.canonical, null));
    }
  }

  // --- on-page fields
  if (base.title && !cur.title) out.push(mk('title_removed', url, base.title, null));
  else if (base.title && cur.title && base.title !== cur.title) out.push(mk('title_changed', url, base.title, cur.title));

  if (base.metaDescription && !cur.metaDescription) out.push(mk('meta_description_removed', url, base.metaDescription, null));
  else if (base.metaDescription && cur.metaDescription && base.metaDescription !== cur.metaDescription)
    out.push(mk('meta_description_changed', url, base.metaDescription, cur.metaDescription));

  if (base.h1 && !cur.h1) out.push(mk('h1_removed', url, base.h1, null));

  const bj = base.jsonld;
  const cj = cur.jsonld;
  if (bj && bj.count > 0) {
    if (!cj || cj.count === 0) out.push(mk('jsonld_removed', url, bj.types.join(', ') || `${bj.count} block(s)`, null));
    else if (cj.validCount < cj.count && bj.validCount === bj.count)
      out.push(mk('jsonld_invalid', url, `${bj.validCount}/${bj.count} valid`, `${cj.validCount}/${cj.count} valid: ${cj.errors[0] ?? ''}`.trim()));
  }

  if (base.hreflang.length) {
    const curLangs = new Set(cur.hreflang.map((h) => h.lang));
    const missing = base.hreflang.map((h) => h.lang).filter((l) => !curLangs.has(l));
    if (missing.length) out.push(mk('hreflang_removed', url, base.hreflang.map((h) => h.lang).join(', '), `missing: ${missing.join(', ')}`));
  }

  if (base.contentHash && cur.contentHash && base.contentHash !== cur.contentHash) {
    out.push(mk('content_changed', url, base.contentHash, cur.contentHash));
  }
  return out;
}

export function diffCrawls(baseline: Snapshot, current: Snapshot, opts: DiffOptions = {}): Change[] {
  const ignore = opts.ignorePatterns ?? [];
  const seoAgent = opts.seoAgent ?? 'Googlebot';
  const changes: Change[] = [];

  // --- site level: robots.txt
  const bs = baseline.site;
  const cs = current.site;
  const baseRobots = robotsFromResponse(bs.robotsStatus || 503, bs.robotsTxt);
  const curRobots = robotsFromResponse(cs.robotsStatus || 503, cs.robotsTxt);
  const baseReachable = bs.robotsStatus !== null && bs.robotsStatus > 0 && bs.robotsStatus < 500;
  const curReachable = cs.robotsStatus !== null && cs.robotsStatus > 0 && cs.robotsStatus < 500;

  if (baseReachable && !curReachable) {
    changes.push(mk('robots_unreachable', null, bs.robotsStatus, cs.robotsStatus));
  } else if (curReachable) {
    const probeRoot = (() => {
      const any = baseline.pages[0] ?? current.pages[0];
      return any ? new URL('/', any.url).toString() : null;
    })();
    const rootNowBlocked =
      probeRoot !== null && isAllowed(baseRobots, seoAgent, probeRoot) && !isAllowed(curRobots, seoAgent, probeRoot);
    if (rootNowBlocked) {
      changes.push(mk('robots_blocks_root', null, null, 'Disallow: /'));
    } else {
      for (const p of baseline.pages) {
        if (p.status !== 200 || matchesIgnore(p.url, ignore)) continue;
        if (isAllowed(baseRobots, seoAgent, p.url) && !isAllowed(curRobots, seoAgent, p.url)) {
          changes.push(mk('robots_blocks_page', p.url, 'allowed', 'disallowed'));
        }
      }
    }
    if ((bs.robotsTxt ?? '') !== (cs.robotsTxt ?? '') && !changes.some((c) => c.rule.startsWith('robots_'))) {
      changes.push(mk('robots_changed', null, null, null));
    }
  }

  // --- start URL now redirects to another site (domain move, expired/hijacked domain, bad redirect)
  const baseFinal = bs.startFinalUrl ?? bs.effectiveUrl ?? null;
  const curFinal = cs.startFinalUrl ?? null;
  if (baseFinal && curFinal) {
    const bh = hostOf(baseFinal);
    const ch = hostOf(curFinal);
    const adoptedHost = bs.effectiveUrl ? hostOf(bs.effectiveUrl) : null;
    if (bh && ch && ch !== bh && (!sameRegistrableDomain(bh, ch) || (adoptedHost !== null && ch !== adoptedHost))) {
      changes.push(mk('site_redirects_offsite', null, bh, ch));
    }
  }

  // --- sitemap
  if (bs.sitemapFound && !cs.sitemapFound) {
    changes.push(mk('sitemap_disappeared', null, bs.sitemapUrl, null));
  } else if (bs.sitemapFound && cs.sitemapFound && bs.sitemapUrlCount > 0) {
    const delta = cs.sitemapUrlCount - bs.sitemapUrlCount;
    if (Math.abs(delta) / bs.sitemapUrlCount >= 0.2 && Math.abs(delta) >= 5) {
      changes.push(mk('sitemap_size_changed', null, String(bs.sitemapUrlCount), String(cs.sitemapUrlCount)));
    }
  }

  // --- pages
  const curByUrl = new Map(current.pages.map((p) => [p.url, p]));
  const baseUrls = new Set(baseline.pages.map((p) => p.url));
  for (const b of baseline.pages) {
    if (matchesIgnore(b.url, ignore)) continue;
    const c = curByUrl.get(b.url);
    if (!c) continue; // not re-checked this time (cap or not discovered) -> no signal
    changes.push(...diffPage(b, c));
  }
  for (const c of current.pages) {
    if (baseUrls.has(c.url) || matchesIgnore(c.url, ignore)) continue;
    if (c.status === 200 && !isRedirected(c)) changes.push(mk('new_page', c.url, null, c.title ?? ''));
  }

  return sortChanges(changes);
}

export function sortChanges(changes: Change[]): Change[] {
  return [...changes].sort(
    (a, b) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      a.rule.localeCompare(b.rule) ||
      (a.url ?? '').localeCompare(b.url ?? ''),
  );
}

export function worstSeverity(changes: { severity: string }[]): Severity | null {
  let best: Severity | null = null;
  for (const c of changes) {
    const s = c.severity as Severity;
    if (!best || SEVERITY_RANK[s] > SEVERITY_RANK[best]) best = s;
  }
  return best;
}
