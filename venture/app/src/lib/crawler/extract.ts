import * as cheerio from 'cheerio';
import { createHash } from 'node:crypto';
import type { Hreflang, JsonLdInfo } from './types';
import { normalizeUrl, sameSiteHost } from './url';

export interface Extracted {
  title: string | null;
  metaDescription: string | null;
  h1: string | null;
  canonical: string | null;
  metaRobots: string | null;
  hreflang: Hreflang[];
  jsonld: JsonLdInfo;
  internalLinks: string[];
  contentHash: string;
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const orNull = (s: string | undefined | null) => {
  if (s === undefined || s === null) return null;
  const v = squash(s);
  return v === '' ? null : v;
};

function collectTypes(node: unknown, out: Set<string>, depth = 0) {
  if (depth > 6 || node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const n of node) collectTypes(n, out, depth + 1);
    return;
  }
  const obj = node as Record<string, unknown>;
  const t = obj['@type'];
  if (typeof t === 'string') out.add(t);
  else if (Array.isArray(t)) for (const x of t) if (typeof x === 'string') out.add(x);
  if (obj['@graph']) collectTypes(obj['@graph'], out, depth + 1);
}

export function extractPage(html: string, pageUrl: string): Extracted {
  const $ = cheerio.load(html);
  const base = (() => {
    const b = $('base[href]').attr('href');
    return (b && normalizeUrl(b, pageUrl)) || pageUrl;
  })();

  const title = orNull($('head title').first().text() || $('title').first().text());
  const metaDescription = orNull($('meta[name="description" i]').first().attr('content'));
  const h1 = orNull($('h1').first().text());

  const canonicalHref = $('link[rel~="canonical" i]').first().attr('href');
  const canonical = canonicalHref ? normalizeUrl(canonicalHref.trim(), base) : null;

  const robotsParts: string[] = [];
  $('meta[name="robots" i], meta[name="googlebot" i]').each((_, el) => {
    const c = $(el).attr('content');
    if (c) robotsParts.push(squash(c).toLowerCase());
  });
  const metaRobots = robotsParts.length ? robotsParts.join(', ') : null;

  const hreflang: Hreflang[] = [];
  $('link[rel~="alternate" i][hreflang]').each((_, el) => {
    const lang = ($(el).attr('hreflang') ?? '').trim().toLowerCase();
    const href = $(el).attr('href');
    const abs = href ? normalizeUrl(href.trim(), base) : null;
    if (lang && abs) hreflang.push({ lang, href: abs });
  });

  const jsonld: JsonLdInfo = { count: 0, validCount: 0, types: [], errors: [] };
  const types = new Set<string>();
  $('script[type="application/ld+json" i]').each((_, el) => {
    jsonld.count++;
    const raw = $(el).text();
    try {
      const parsed = JSON.parse(raw);
      jsonld.validCount++;
      collectTypes(parsed, types);
    } catch (e) {
      jsonld.errors.push((e as Error).message.slice(0, 200));
    }
  });
  jsonld.types = [...types].sort();

  const pageHost = new URL(pageUrl).host.toLowerCase();
  const links = new Set<string>();
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') ?? '').trim();
    if (!href || href.startsWith('#') || /^(mailto|tel|javascript|data):/i.test(href)) return;
    const rel = ($(el).attr('rel') ?? '').toLowerCase();
    if (rel.includes('nofollow')) return;
    const abs = normalizeUrl(href, base);
    if (!abs) return;
    if (!sameSiteHost(new URL(abs).host.toLowerCase(), pageHost)) return;
    links.add(abs);
  });

  // Content hash over visible text only, so markup/asset churn doesn't create noise.
  $('script, style, noscript, template, svg').remove();
  const text = squash($('body').text() || $.root().text());
  const contentHash = createHash('sha256').update(text).digest('hex').slice(0, 32);

  return {
    title,
    metaDescription,
    h1,
    canonical,
    metaRobots,
    hreflang,
    jsonld,
    internalLinks: [...links],
    contentHash,
  };
}

/** Does a robots directive string (meta or X-Robots-Tag) contain noindex for Google/all bots? */
export function hasNoindex(directives: string | null | undefined): boolean {
  if (!directives) return false;
  // X-Robots-Tag may be "googlebot: noindex", "otherbot: noindex, nofollow", or plain "noindex".
  // Multiple header values are joined with ", " by fetch; split conservatively on commas.
  const parts = directives.toLowerCase().split(',');
  let scope: string | null = null; // current UA scope
  for (let p of parts) {
    p = p.trim();
    const m = p.match(/^([a-z0-9_-]+)\s*:\s*(.*)$/);
    if (m && !['unavailable_after', 'max-snippet', 'max-image-preview', 'max-video-preview'].includes(m[1])) {
      scope = m[1];
      p = m[2].trim();
    }
    if (p === 'noindex' || p === 'none') {
      if (scope === null || scope === 'googlebot' || scope === 'robots' || scope === '*') return true;
    }
  }
  return false;
}

/** Parse sitemap XML. Returns page URLs and nested sitemap URLs (for sitemap indexes). */
export function parseSitemap(xml: string): { urls: string[]; sitemaps: string[] } {
  const $ = cheerio.load(xml, { xml: true });
  const urls: string[] = [];
  const sitemaps: string[] = [];
  $('urlset > url > loc').each((_, el) => {
    const v = $(el).text().trim();
    if (v) urls.push(v);
  });
  $('sitemapindex > sitemap > loc').each((_, el) => {
    const v = $(el).text().trim();
    if (v) sitemaps.push(v);
  });
  return { urls, sitemaps };
}
