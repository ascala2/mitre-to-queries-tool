// Round 4: own SEO + draft gating against a PRODUCTION instance (default: the Docker container on :3900).
// node t-r4-seo.mjs [base] [devBase]
import { check, summary } from './lib.mjs';
const BASE = process.argv[2] ?? 'http://localhost:3900';
const DEVB = process.argv[3] ?? 'http://localhost:3300';
const get = async (p, b = BASE) => {
  const r = await fetch(b + p, { redirect: 'manual' });
  return { status: r.status, headers: r.headers, text: await r.text() };
};
const meta = (html, re) => (html.match(re) ?? [])[1] ?? null;
const robotsMeta = (h) => meta(h, /<meta name="robots" content="([^"]+)"/);
const canonical = (h) => meta(h, /<link rel="canonical" href="([^"]+)"/);

// sitemap
const sm = await get('/sitemap.xml');
const locs = [...sm.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
check('sitemap.xml is XML with <urlset> and >=3 URLs', sm.status === 200 && /<urlset/.test(sm.text) && locs.length >= 3, locs.join(' '));
const draftSlugs = ['nextjs-noindex-in-production', 'framer-site-not-indexed', 'h-blog-noindex-after-deploy', 'seo-regression-tests-ci', 'vercel-preview-deployments-indexed', 'webflow-staging-site-indexed'];
check('sitemap contains no draft guides and no /deploy-mistakes (draft)', !locs.some((l) => draftSlugs.some((s) => l.includes(s)) || l.includes('/deploy-mistakes')));
for (const l of locs) {
  const p = new URL(l).pathname;
  const r = await get(p);
  check(`sitemap URL ${p} -> 200, indexable, canonical self`, r.status === 200 && !/noindex/.test(robotsMeta(r.text) ?? '') && !!canonical(r.text) && new URL(canonical(r.text)).pathname === p, `status=${r.status} robots=${robotsMeta(r.text)} canonical=${canonical(r.text)}`);
  const host = new URL(l).host;
  if (canonical(r.text)) check(`canonical host matches sitemap host for ${p}`, new URL(canonical(r.text)).host === host, `${canonical(r.text)} vs ${l}`);
}
// robots
const rb = await get('/robots.txt');
check('robots.txt references sitemap and disallows /app,/api', /Sitemap: .*\/sitemap\.xml/.test(rb.text) && /Disallow: \/app/.test(rb.text) && /Disallow: \/api\//.test(rb.text), rb.text.replace(/\n/g, ' | '));
const smHost = new URL(locs[0]).host;
check('robots.txt Sitemap host == sitemap URL host', rb.text.includes(`://${smHost}/sitemap.xml`), `${smHost}`);
// OG + JSON-LD on home
const home = await get('/');
const ogImg = meta(home.text, /<meta property="og:image" content="([^"]+)"/);
check('home has og:title, og:description, og:image, twitter:card', !!meta(home.text, /<meta property="og:title" content="([^"]+)"/) && !!meta(home.text, /<meta property="og:description" content="([^"]+)"/) && !!ogImg && /twitter:card/.test(home.text), ogImg);
if (ogImg) {
  const r = await fetch(BASE + new URL(ogImg, BASE).pathname + new URL(ogImg, BASE).search);
  const buf = Buffer.from(await r.arrayBuffer());
  check('og:image returns a PNG', r.status === 200 && (r.headers.get('content-type') ?? '').includes('image/png') && buf.subarray(1, 4).toString() === 'PNG', `${r.status} ${r.headers.get('content-type')} ${buf.length}B`);
  check('og:image URL is absolute on the canonical host', /^https?:\/\//.test(ogImg), ogImg);
}
const ld = [...home.text.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
let ldOk = ld.length > 0, types = [];
for (const s of ld) {
  try {
    const j = JSON.parse(s);
    const arr = Array.isArray(j) ? j : j['@graph'] ?? [j];
    types.push(...arr.map((x) => x['@type']));
    if (!(j['@context'] ?? arr[0]?.['@context'])) ldOk = false;
  } catch {
    ldOk = false;
  }
}
check('home JSON-LD present, parses, has @context', ldOk, types.join(','));
const fake = /aggregateRating|ratingValue|review/i.test(ld.join(''));
check('JSON-LD has no fabricated ratings/reviews', !fake);
// draft gating in production
for (const s of draftSlugs) {
  const r = await get(`/guides/${s}`);
  check(`prod: draft /guides/${s} -> 404`, r.status === 404, String(r.status));
}
const gi = await get('/guides');
check('prod: /guides lists no draft guide links', !draftSlugs.some((s) => gi.text.includes(`/guides/${s}`)), `status=${gi.status} robots=${robotsMeta(gi.text)}`);
check('prod: /guides with only drafts is noindex (or 404)', gi.status === 404 || /noindex/.test(robotsMeta(gi.text) ?? ''), `status=${gi.status} robots=${robotsMeta(gi.text)}`);
const dm = await get('/deploy-mistakes');
check('prod: /deploy-mistakes (draft) is noindex', /noindex/.test(robotsMeta(dm.text) ?? ''), `status=${dm.status} robots=${robotsMeta(dm.text)}`);
const draftLeak = /status: ?DRAFT|APPROVALS\.md|TODO/i.test(dm.text.replace(/<script[\s\S]*?<\/script>/g, ''));
check('prod: /deploy-mistakes shows no draft markers/TODOs', !draftLeak);
// redirects
const b1 = await get('/blog/nextjs-noindex-in-production');
check('/blog/:slug 301/308 -> /guides/:slug', [301, 308].includes(b1.status) && /\/guides\/nextjs-noindex-in-production$/.test(b1.headers.get('location') ?? ''), `${b1.status} ${b1.headers.get('location')}`);
const ch = await get('/check?utm_source=x&evil=1');
check('/check redirects home keeping only utm params', [307, 308, 303].includes(ch.status) && /utm_source=x/.test(ch.headers.get('location') ?? '') && !/evil/.test(ch.headers.get('location') ?? ''), `${ch.status} ${ch.headers.get('location')}`);
// dev/test: drafts render but noindex
try {
  const dv = await get('/guides/nextjs-noindex-in-production', DEVB);
  check('dev: draft guide renders with noindex', dv.status === 200 && /noindex/.test(robotsMeta(dv.text) ?? ''), `status=${dv.status} robots=${robotsMeta(dv.text)}`);
} catch (e) {
  console.log('INFO dev instance not reachable:', e.message);
}
summary();
process.exit(0);
