// Area 6: crawler correctness against the QA fixture.
// Run from venture/app: APP_ENV=test SSRF_TEST_ALLOW_HOSTS=127.0.0.1,localhost CRAWL_RPS=50 npx tsx ../qa/scripts/t-crawler.mts [case...]
import { crawlSite } from '../../app/src/lib/crawler/crawl';
import { safeFetch } from '../../app/src/lib/crawler/fetcher';

const FIX = 'http://127.0.0.1:4500';
let pass = 0,
  fail = 0;
const check = (name: string, ok: boolean, ev = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ev ? '  -- ' + ev : ''}`);
};
const state = (p: object) => fetch(FIX + '/__state', { method: 'POST', body: JSON.stringify(p) });
const reset = () => fetch(FIX + '/__reset');
const hits = async () => (await (await fetch(FIX + '/__hits')).json()) as { host: string; path: string }[];
const cases = process.argv.slice(2);
const want = (c: string) => cases.length === 0 || cases.includes(c);

if (want('basic')) {
  await reset();
  const r = await crawlSite({ startUrl: FIX + '/', maxPages: 50 });
  const urls = r.pages.map((p) => p.url);
  const h = await hits();
  check('robots.txt fetched first', h[0]?.path === '/robots.txt', h[0]?.path);
  check('robots-disallowed /private/secret never requested', !h.some((x) => x.path.startsWith('/private')));
  check('robots-disallowed page recorded as status -1', r.pages.some((p) => p.url.endsWith('/private/secret') && p.status === -1));
  check('different host (localhost vs 127.0.0.1) not crawled', !h.some((x) => x.host.startsWith('localhost')));
  check('external links not crawled', !urls.some((u) => u.includes('external.example.org')));
  check('static assets (.css) skipped', !urls.some((u) => u.endsWith('.css')));
  const dl = r.pages.find((p) => p.url.endsWith('/download'));
  check('non-HTML (application/pdf) recorded without parsing', !!dl && dl.status === 200 && dl.title === null && (dl.contentType ?? '').includes('pdf'), JSON.stringify(dl?.contentType));
  check('sitemap found with 6 URLs', r.site.sitemapFound && r.site.sitemapUrlCount === 6, `${r.site.sitemapFound} ${r.site.sitemapUrlCount}`);
  const home = r.pages.find((p) => p.url === FIX + '/');
  check('hreflang extracted (en, de)', JSON.stringify(home?.hreflang.map((x) => x.lang)) === '["en","de"]', JSON.stringify(home?.hreflang));
  const prod = r.pages.find((p) => p.url.endsWith('/product'));
  check('JSON-LD valid baseline parsed', prod?.jsonld?.validCount === 1 && prod.jsonld.types.includes('Product'), JSON.stringify(prod?.jsonld));
}

if (want('mutations')) {
  await reset();
  await state({ noindexHeader: true, jsonldBroken: true, redirectContact: true });
  const r = await crawlSite({ startUrl: FIX + '/', maxPages: 50 });
  const about = r.pages.find((p) => p.url.endsWith('/about'));
  check('X-Robots-Tag header captured', about?.xRobotsTag === 'noindex', String(about?.xRobotsTag));
  const prod = r.pages.find((p) => p.url.endsWith('/product'));
  check('invalid JSON-LD detected', prod?.jsonld?.count === 1 && prod.jsonld.validCount === 0 && prod.jsonld.errors.length === 1, JSON.stringify(prod?.jsonld));
  const contact = r.pages.find((p) => p.url.endsWith('/contact'));
  check('redirect chain recorded', contact?.redirectChain.length === 1 && contact.finalUrl?.endsWith('/contact-us') === true, JSON.stringify(contact?.redirectChain));
}

if (want('robots5xx')) {
  await reset();
  await state({ robotsStatus: 503 });
  const r = await crawlSite({ startUrl: FIX + '/', maxPages: 50 });
  const h = await hits();
  check('robots.txt 503 -> no pages fetched (RFC 9309 disallow-all)', !h.some((x) => x.path === '/about'), `pages=${r.pages.length} statuses=${r.pages.map((p) => p.status).join(',')}`);
  check('robots.txt 503 noted', r.notes.some((n) => n.includes('robots.txt unreachable')), JSON.stringify(r.notes));
  await reset();
  await state({ robotsStatus: 404 });
  const r2 = await crawlSite({ startUrl: FIX + '/', maxPages: 50 });
  check('robots.txt 404 -> allow all (private page fetched)', r2.pages.some((p) => p.url.endsWith('/private/secret') && p.status === 200));
}

if (want('crawldelay')) {
  await reset();
  await state({ robots: 'User-agent: *\nCrawl-delay: 1\nDisallow: /private/\n' });
  const t = Date.now();
  const r = await crawlSite({ startUrl: FIX + '/', maxPages: 5 });
  const el = Date.now() - t;
  check('Crawl-delay: 1 honoured (>= ~1s between requests)', el >= 5000, `${el}ms for ${r.pages.length} pages`);
}

if (want('traps')) {
  await reset();
  await state({ traps: true });
  const t = Date.now();
  const r = await crawlSite({ startUrl: FIX + '/', maxPages: 100 });
  const cal = r.pages.filter((p) => p.url.includes('/cal')).length;
  const filt = r.pages.filter((p) => p.url.includes('/filter')).length;
  check('calendar/query traps terminate at the page cap', r.pages.filter((p) => p.status !== -1).length <= 100, `cal=${cal} filter=${filt} total=${r.pages.length} in ${Date.now() - t}ms`);
  check('traps do not starve real pages (all 7 real pages crawled)', ['/about', '/pricing', '/product', '/blog/post-1', '/contact'].every((x) => r.pages.some((p) => p.url.endsWith(x))));
  console.log(`INFO trap pages consumed ${cal + filt} of 100 page budget (no trap detection / param normalisation)`);
}

if (want('apexwww')) {
  // Site entered as http://localhost:4500/ which 301s to http://127.0.0.1:4500/ (like example.com -> www.example.com)
  await reset();
  await state({ apexRedirectAll: true });
  const r = await crawlSite({ startUrl: 'http://localhost:4500/', maxPages: 50 });
  const ok = r.pages.filter((p) => p.status === 200).length;
  check('host redirect at the start URL (apex -> www style) still crawls the site', ok > 1, `pages=${r.pages.length} ok200=${ok} statuses=${r.pages.map((p) => `${p.url}:${p.status}`).join(' ')}`);
}

if (want('huge')) {
  const t = Date.now();
  const f = await safeFetch(FIX + '/huge');
  check('13MB page truncated to <=5MB and parsed', (f.body?.length ?? 0) <= 5 * 1024 * 1024 + 10 && (f.body?.length ?? 0) > 1e6, `${f.body?.length} bytes in ${Date.now() - t}ms err=${f.error}`);
}

if (want('slow')) {
  const t = Date.now();
  const f = await safeFetch(FIX + '/slow');
  check('page with 20s time-to-headers times out (~15s) with an error', !!f.error && Date.now() - t < 19_000, `${Date.now() - t}ms err=${f.error}`);
}

if (want('drip')) {
  const t = Date.now();
  const f = await safeFetch(FIX + '/drip');
  const el = Date.now() - t;
  check('slow-drip body (1 byte/5s) is bounded by an overall timeout (<60s)', el < 60_000, `${el}ms status=${f.status} err=${f.error} bytes=${f.body?.length}`);
}

if (want('bomb')) {
  const before = process.memoryUsage().rss;
  const t = Date.now();
  let err = '';
  let len = 0;
  try {
    const f = await safeFetch(FIX + '/bomb');
    len = f.body?.length ?? 0;
    err = String(f.error);
  } catch (e) {
    err = (e as Error).message;
  }
  const after = process.memoryUsage().rss;
  const grewMB = Math.round((after - before) / 1e6);
  check('gzip bomb (~1MB compressed -> 1GiB) is capped after decompression (body <=5MB, RSS growth <300MB)', len <= 5 * 1024 * 1024 + 10 && grewMB < 300, `decoded body=${len} bytes, rss +${grewMB}MB, ${Date.now() - t}ms, err=${err}`);
}

console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(0);
