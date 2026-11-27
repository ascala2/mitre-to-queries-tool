/** URL helpers shared by crawler and diff engine. */
import { getDomain } from 'tldts';

/** Normalize for identity: lowercase scheme/host, drop default port, drop fragment, keep path/query. */
export function normalizeUrl(raw: string, base?: string): string | null {
  let u: URL;
  try {
    u = base ? new URL(raw, base) : new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.hash = '';
  u.hostname = u.hostname.toLowerCase();
  if ((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) u.port = '';
  if (!u.pathname) u.pathname = '/';
  return u.toString();
}

/** Comparison key that also ignores a trailing slash and scheme (for canonical self-checks). */
export function sameDocumentKey(raw: string): string {
  try {
    const u = new URL(raw);
    let p = u.pathname.replace(/\/+$/, '');
    if (p === '') p = '/';
    return `${u.hostname.toLowerCase()}${u.port ? ':' + u.port : ''}${p}${u.search}`;
  } catch {
    return raw;
  }
}

export function hostOf(raw: string): string | null {
  try {
    return new URL(raw).host.toLowerCase();
  } catch {
    return null;
  }
}

const SKIP_EXT = /\.(jpe?g|png|gif|webp|avif|svg|ico|css|js|mjs|map|pdf|zip|gz|tgz|rar|7z|mp4|mp3|wav|webm|mov|avi|woff2?|ttf|eot|otf|xml|json|txt|csv|xlsx?|docx?|pptx?)$/i;

/** Whether a URL looks like an HTML page worth crawling. */
export function looksLikePage(u: URL): boolean {
  return !SKIP_EXT.test(u.pathname);
}

/**
 * Glob match for ignore patterns. Patterns are matched against path+query
 * (e.g. "/blog/*", "/tag/**", "*?utm_*") or, if they start with http, the full URL.
 * "**" matches anything; "*" matches anything except "/".
 */
export function globToRegex(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        re += '.*';
        i++;
      } else re += '[^/]*';
    } else if (c === '?') {
      re += '\\?';
    } else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$', 'i');
}

export function matchesIgnore(url: string, patterns: string[]): boolean {
  if (!patterns.length) return false;
  let pathq = url;
  try {
    const u = new URL(url);
    pathq = u.pathname + u.search;
  } catch {
    /* ignore */
  }
  return patterns.some((p) => {
    const pat = p.trim();
    if (!pat) return false;
    const target = /^https?:\/\//i.test(pat) ? url : pathq;
    return globToRegex(pat).test(target);
  });
}

/** Same site for crawling purposes: identical host, or hosts that differ only by a leading "www.". */
export function sameSiteHost(a: string, b: string): boolean {
  const k = (h: string) => h.toLowerCase().replace(/^www\./, '');
  return k(a) === k(b);
}

const TRACKING_PARAMS = /^(utm_[a-z_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|_ga|_gl|yclid|igshid)$/i;

/** Drop common tracking parameters so the same page isn't crawled many times. */
export function stripTrackingParams(raw: string): string {
  try {
    const u = new URL(raw);
    if (!u.search) return raw;
    const keep = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAMS.test(k));
    if (keep.length === [...u.searchParams.keys()].length) return raw;
    u.search = keep.length ? '?' + new URLSearchParams(keep).toString() : '';
    return u.toString();
  } catch {
    return raw;
  }
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const bareHost = (h: string) => h.toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');

/** Registrable domain (eTLD+1, private suffixes like github.io respected), or null for IPs/localhost. */
export function registrableDomain(host: string): string | null {
  return getDomain(bareHost(host), { allowPrivateDomains: true }) ?? null;
}

/**
 * Same registrable domain (e.g. example.com / www.example.com / shop.example.com), ignoring port.
 * Hosts without one (IP literals) only match themselves. Loopback aliases (localhost/127.0.0.1/::1)
 * match each other; they are SSRF-blocked outside tests, so this only affects local fixtures.
 */
export function sameRegistrableDomain(a: string, b: string): boolean {
  const ha = bareHost(a);
  const hb = bareHost(b);
  if (ha === hb) return true;
  if (LOOPBACK.has(ha) && LOOPBACK.has(hb)) return true;
  const da = registrableDomain(ha);
  return !!da && da === registrableDomain(hb);
}

/**
 * If a crawl's start URL ended up on a different registrable domain (and was therefore not
 * adopted), return that destination's root URL; otherwise null.
 */
export function offsiteRedirectTarget(siteHost: string, crawl: { startFinalUrl: string | null; effectiveUrl: string | null } | null | undefined): string | null {
  if (!crawl?.startFinalUrl || crawl.effectiveUrl) return null;
  let u: URL;
  try {
    u = new URL(crawl.startFinalUrl);
  } catch {
    return null;
  }
  if (sameRegistrableDomain(siteHost, u.host)) return null;
  return `${u.protocol}//${u.host}/`;
}
