// Round 3: start-URL redirect edge cases for the R2-H1 fix, using crawlSite's injectable fetcher
// (a simulated web, so https and real-looking domains can be modelled without network access).
// Run from venture/app: APP_ENV=test npx tsx ../qa/scripts/t-r3-redirects.mts
import { crawlSite } from '../../app/src/lib/crawler/crawl';
import { diffCrawls } from '../../app/src/lib/diff/engine';
import type { FetchResult } from '../../app/src/lib/crawler/fetcher';

let pass = 0, fail = 0;
const check = (n: string, ok: boolean, ev = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ev ? '  -- ' + ev : ''}`); };

type World = { redirects: Record<string, string>; serve: (u: URL) => boolean };
const html = (u: URL) =>
  `<html><head><title>T ${u.pathname}</title><meta name="description" content="d"></head><body><h1>h</h1>` +
  ['/', '/a', '/b', '/c'].map((p) => `<a href="${p}">${p}</a>`).join(' ') + `</body></html>`;
// redirects: origin (scheme://host) -> target origin; path is preserved, like a real host-level redirect
function fetcherFor(w: World) {
  return async (url: string): Promise<FetchResult> => {
    const chain: { url: string; status: number }[] = [];
    let cur = url;
    for (let i = 0; i < 5; i++) {
      const u = new URL(cur);
      const to = w.redirects[u.origin];
      if (to) { chain.push({ url: cur, status: 301 }); cur = to + u.pathname + u.search; continue; }
      if (u.pathname === '/robots.txt') return { requestedUrl: url, finalUrl: cur, status: 200, headers: { 'content-type': 'text/plain' }, body: 'User-agent: *\nAllow: /\n', redirectChain: chain, error: null };
      if (u.pathname === '/sitemap.xml') return { requestedUrl: url, finalUrl: cur, status: 404, headers: {}, body: null, redirectChain: chain, error: null };
      if (!w.serve(u)) return { requestedUrl: url, finalUrl: cur, status: 0, headers: {}, body: null, redirectChain: chain, error: 'ENOTFOUND' };
      return { requestedUrl: url, finalUrl: cur, status: 200, headers: { 'content-type': 'text/html' }, body: html(u), redirectChain: chain, error: null };
    }
    return { requestedUrl: url, finalUrl: cur, status: 0, headers: {}, body: null, redirectChain: chain, error: 'Too many redirects' };
  };
}
const crawl = (start: string, w: World, base?: Awaited<ReturnType<typeof crawlSite>>) =>
  crawlSite({ startUrl: start, maxPages: 20, fetcher: fetcherFor(w) as never, seedUrls: base?.pages.map((p) => p.url) ?? [], baselineEffectiveUrl: base?.site.effectiveUrl ?? null } as never);
const hosts = (r: Awaited<ReturnType<typeof crawlSite>>) => [...new Set(r.pages.filter((p) => p.status === 200 && !p.redirectChain.length).map((p) => new URL(p.url).host))].join(',');
const ok200 = (r: Awaited<ReturnType<typeof crawlSite>>) => r.pages.filter((p) => p.status === 200 && !p.redirectChain.length).length;
const fmt = (cs: ReturnType<typeof diffCrawls>) => cs.filter((c) => c.severity !== 'info').map((c) => `${c.severity}:${c.rule}${c.url ? '@' + new URL(c.url).host + new URL(c.url).pathname : ''}`).join(' ') || '(no warning/critical)';
const serveHosts = (...h: string[]) => (u: URL) => h.includes(u.host);

// A. apex -> www at baseline: adopted
{
  const w = { redirects: { 'https://example.com': 'https://www.example.com' }, serve: serveHosts('www.example.com') };
  const b = await crawl('https://example.com/', w);
  check('A apex->www at baseline: adopted (effectiveUrl=www, pages crawled on www)', b.site.effectiveUrl?.includes('www.example.com') === true && ok200(b) >= 4 && hosts(b) === 'www.example.com', `eff=${b.site.effectiveUrl} hosts=${hosts(b)} ok=${ok200(b)}`);
  const again = await crawl('https://example.com/', w, b);
  check('A unchanged recrawl: no warning/critical', fmt(diffCrawls(b, again)) === '(no warning/critical)', fmt(diffCrawls(b, again)));

  // B. later www -> apex flip
  const w2 = { redirects: { 'https://www.example.com': 'https://example.com' }, serve: serveHosts('example.com') };
  const c = await crawl('https://example.com/', w2, b);
  const ch = diffCrawls(b, c);
  console.log(`INFO B notes=${JSON.stringify(c.notes)} hosts=${hosts(c)}`);
  check('B later www->apex flip: alerted (CRITICAL site_redirects_offsite or redirects)', ch.some((x) => x.severity !== 'info'), fmt(ch));
  check('B later www->apex flip: exactly one site-level CRITICAL', ch.filter((x) => x.rule === 'site_redirects_offsite').length === 1, fmt(ch));
}

// C. http -> https (same host)
{
  const w = { redirects: { 'http://example.org': 'https://example.org' }, serve: serveHosts('example.org') };
  const b = await crawl('http://example.org/', w);
  const scheme = [...new Set(b.pages.filter((p) => p.status === 200 && !p.redirectChain.length).map((p) => new URL(p.url).protocol))].join(',');
  check('C http->https: crawl covers the site over https (>=4 clean 200 pages)', ok200(b) >= 4, `ok=${ok200(b)} schemes=${scheme} eff=${b.site.effectiveUrl} notes=${JSON.stringify(b.notes)}`);
  const again = await crawl('http://example.org/', w, b);
  check('C http->https unchanged recrawl: no warning/critical', fmt(diffCrawls(b, again)) === '(no warning/critical)', fmt(diffCrawls(b, again)));
}

// D. subdomain -> different subdomain of the same eTLD+1 (blog.example.net -> www.example.net) at baseline
{
  const w = { redirects: { 'https://blog.example.net': 'https://www.example.net' }, serve: serveHosts('www.example.net') };
  const b = await crawl('https://blog.example.net/', w);
  check('D sub->other sub (same eTLD+1) at baseline: adopted', b.site.effectiveUrl?.includes('www.example.net') === true && ok200(b) >= 4, `eff=${b.site.effectiveUrl} ok=${ok200(b)}`);
  // multi-part public suffix: shop.example.co.uk -> www.example.co.uk adopted; example.co.uk -> other.co.uk NOT
  const w3 = { redirects: { 'https://shop.example.co.uk': 'https://www.example.co.uk', 'https://example.co.uk': 'https://other.co.uk' }, serve: serveHosts('www.example.co.uk', 'other.co.uk') };
  const d1 = await crawl('https://shop.example.co.uk/', w3);
  const d2 = await crawl('https://example.co.uk/', w3);
  check('D co.uk: same eTLD+1 adopted, different eTLD+1 under co.uk not adopted', !!d1.site.effectiveUrl && !d2.site.effectiveUrl, `${d1.site.effectiveUrl} / ${d2.site.effectiveUrl}`);
  // private suffix: alice.github.io -> bob.github.io must NOT be adopted
  const w4 = { redirects: { 'https://alice.github.io': 'https://bob.github.io' }, serve: serveHosts('bob.github.io') };
  const d3 = await crawl('https://alice.github.io/', w4);
  check('D private suffix: alice.github.io -> bob.github.io NOT adopted', !d3.site.effectiveUrl && hosts(d3) !== 'bob.github.io', `eff=${d3.site.effectiveUrl} hosts=${hosts(d3)}`);
}

// E. cross-domain at baseline: not adopted, recorded
{
  const w = { redirects: { 'https://client.com': 'https://agency-landing.net' }, serve: serveHosts('agency-landing.net') };
  const b = await crawl('https://client.com/', w);
  check('E cross-domain at baseline: NOT adopted (no pages crawled on the other domain)', !b.site.effectiveUrl && !hosts(b).includes('agency-landing.net'), `eff=${b.site.effectiveUrl} hosts=${hosts(b)}`);
  check('E cross-domain at baseline: recorded (startFinalUrl + note)', (b.site as { startFinalUrl?: string }).startFinalUrl?.includes('agency-landing.net') === true && b.notes.some((n) => /different domain/.test(n)), `${(b.site as { startFinalUrl?: string }).startFinalUrl} ${JSON.stringify(b.notes)}`);
  const again = await crawl('https://client.com/', w, b);
  check('E same off-domain redirect on recrawl: no new alert (it is the baseline)', fmt(diffCrawls(b, again)) === '(no warning/critical)', fmt(diffCrawls(b, again)));
}

// F. cross-domain later (site was fine; now everything 301s to another domain), for both add styles
for (const [label, start, baseW] of [
  ['F1 added as final host', 'https://www.shop.com/', { redirects: {}, serve: serveHosts('www.shop.com') }],
  ['F2 added as bare domain', 'https://shop.com/', { redirects: { 'https://shop.com': 'https://www.shop.com' }, serve: serveHosts('www.shop.com') }],
] as const) {
  const b = await crawl(start, baseW as World);
  const moved = { redirects: { ...(baseW as World).redirects, 'https://www.shop.com': 'https://parked-domains.biz' }, serve: serveHosts('parked-domains.biz') };
  const c = await crawl(start, moved, b);
  const ch = diffCrawls(b, c);
  check(`${label}: exactly one CRITICAL site_redirects_offsite`, ch.filter((x) => x.rule === 'site_redirects_offsite' && x.severity === 'critical').length === 1, fmt(ch));
  check(`${label}: no silent re-home (no pages crawled on the new domain)`, !hosts(c).includes('parked-domains.biz'), `hosts=${hosts(c)} notes=${JSON.stringify(c.notes)}`);
  console.log(`INFO ${label} all warning/critical: ${fmt(ch)}`);
}

console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(0);
