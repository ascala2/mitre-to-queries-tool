// QA-owned mutable fixture website (independent of the app's own tests/fixtures).
// Run: node venture/qa/scripts/qa-fixture.mjs [port]
// State is changed with: curl -X POST localhost:PORT/__state -d '{"noindexHeader":true}'
// GET /__state shows the current state; POST /__reset restores defaults.
import http from 'node:http';
import zlib from 'node:zlib';

const PORT = Number(process.argv[2] ?? process.env.QA_FIXTURE_PORT ?? 4500);

const DEFAULTS = {
  robots: 'User-agent: *\nDisallow: /private/\n\nSitemap: /sitemap.xml\n',
  robotsStatus: 200,
  sitemap: true,
  noindexHeader: false, // X-Robots-Tag: noindex on /about
  noindexMeta: false, // <meta name=robots content=noindex> on /
  jsonldBroken: false, // break JSON-LD on /product
  hreflangRemoved: false, // remove hreflang on /
  canonicalOtherHost: false, // canonical on /pricing -> https://staging.example.net/pricing
  canonicalSameHostOther: false, // canonical on /pricing -> /
  status5xx: false, // /pricing -> 503
  status404: false, // /blog/post-1 -> 404
  titleRemoved: false, // /about has no title
  metaRemoved: false, // / has no meta description
  redirectContact: false, // /contact -> 301 /contact-us
  traps: false, // link to calendar + query explosion traps from home
  extraPages: 0, // number of /extra/N pages linked from home
  slowPage: false, // link to /slow (20s before headers)
  dripPage: false, // link to /drip (1 byte every 5s, long)
  hugePage: false, // link to /huge (12MB html)
  gzipBomb: false, // link to /bomb (gzip bomb)
  offHostLink: true, // link to http://localhost:PORT/offhost (different host than 127.0.0.1)
  nonHtml: true, // /download (no extension) returns application/pdf
  override: {}, // path -> status code, or {xrobots, title} tweaks for /extra/N pages
  privateLinked: true, // link to /private/secret (robots-disallowed)
  apexRedirectAll: false,
  hostRedirectAllTo: null, // e.g. 'http://redirector.qa-ssrf.test:4501' : every request on host 127.0.0.1 -> 301 there (site moved/hijacked) // every request on host localhost -> 301 to 127.0.0.1 (apex->www simulation)
};
let state = { ...DEFAULTS };
const hits = [];

function page({ title = 'Page', desc = 'A description', h1 = 'Heading', canonical, robots, extraHead = '', body = '' }) {
  return `<!doctype html><html><head>
${title !== null ? `<title>${title}</title>` : ''}
${desc !== null ? `<meta name="description" content="${desc}">` : ''}
${canonical ? `<link rel="canonical" href="${canonical}">` : ''}
${robots ? `<meta name="robots" content="${robots}">` : ''}
${extraHead}
</head><body>${h1 ? `<h1>${h1}</h1>` : ''}${body}</body></html>`;
}

const origin = (req) => `http://${req.headers.host}`;

function nav(req) {
  const o = origin(req);
  let l = `<a href="/">Home</a> <a href="/about">About</a> <a href="/pricing">Pricing</a> <a href="/product">Product</a>
<a href="/blog/post-1">Post 1</a> <a href="/contact">Contact</a> <a href="/download">Download</a>
<a href="/style.css">css</a> <a href="mailto:x@example.com">mail</a> <a href="https://external.example.org/">ext</a>`;
  if (state.privateLinked) l += ` <a href="/private/secret">secret</a>`;
  if (state.offHostLink) l += ` <a href="http://localhost:${PORT}/offhost">offhost</a>`;
  if (state.traps) l += ` <a href="/cal?m=0">calendar</a> <a href="/filter?a=1">filter</a>`;
  if (state.slowPage) l += ` <a href="/slow">slow</a>`;
  if (state.dripPage) l += ` <a href="/drip">drip</a>`;
  if (state.hugePage) l += ` <a href="/huge">huge</a>`;
  if (state.gzipBomb) l += ` <a href="/bomb">bomb</a>`;
  for (let i = 0; i < state.extraPages; i++) l += ` <a href="/extra/${i}">x${i}</a>`;
  return `<nav>${l}</nav>`;
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  hits.push({ t: Date.now(), host: req.headers.host, path: p + u.search, ua: req.headers['user-agent'] });
  const send = (code, body, headers = {}) => {
    res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', ...headers });
    res.end(body);
  };

  // control
  if (p === '/__state' && req.method === 'POST') {
    let b = '';
    for await (const c of req) b += c;
    state = { ...state, ...JSON.parse(b || '{}') };
    return send(200, JSON.stringify(state), { 'content-type': 'application/json' });
  }
  if (p === '/__state') return send(200, JSON.stringify(state), { 'content-type': 'application/json' });
  if (p === '/__reset') {
    state = { ...DEFAULTS };
    hits.length = 0;
    return send(200, '{}', { 'content-type': 'application/json' });
  }
  if (p === '/__hits') return send(200, JSON.stringify(hits), { 'content-type': 'application/json' });

  // www-style redirect simulation: requests for host "localhost" on /apex go to 127.0.0.1
  if (state.hostRedirectAllTo && req.headers.host?.startsWith('127.0.0.1')) return send(301, '', { location: state.hostRedirectAllTo + p + u.search });
  if (req.headers.host?.startsWith('localhost') && (p === '/' || state.apexRedirectAll)) {
    return send(301, '', { location: `http://127.0.0.1:${PORT}${p}${u.search}` });
  }

  if (p === '/redir') return send(302, '', { location: u.searchParams.get('to') ?? '/' });
  if (p === '/robots.txt') return send(state.robotsStatus, state.robots, { 'content-type': 'text/plain' });
  if (p === '/sitemap.xml') {
    if (!state.sitemap) return send(404, 'not found');
    const urls = ['/', '/about', '/pricing', '/product', '/blog/post-1', '/contact'].map((x) => `<url><loc>${origin(req)}${x}</loc></url>`).join('');
    return send(200, `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, { 'content-type': 'application/xml' });
  }
  if (p === '/') {
    const hreflang = state.hreflangRemoved
      ? ''
      : `<link rel="alternate" hreflang="en" href="/"><link rel="alternate" hreflang="de" href="/de/">`;
    return send(200, page({ title: 'QA Home', desc: state.metaRemoved ? null : 'Home desc', h1: 'Welcome', robots: state.noindexMeta ? 'noindex' : null, extraHead: hreflang, body: nav(req) }));
  }
  if (p === '/de/') return send(200, page({ title: 'DE', body: nav(req) }));
  if (p === '/about') {
    return send(200, page({ title: state.titleRemoved ? null : 'About us', body: nav(req) }), state.noindexHeader ? { 'x-robots-tag': 'noindex' } : {});
  }
  if (p === '/pricing') {
    if (state.status5xx) return send(503, 'down');
    const canonical = state.canonicalOtherHost ? 'https://staging.example.net/pricing' : state.canonicalSameHostOther ? '/' : '/pricing';
    return send(200, page({ title: 'Pricing', canonical, body: nav(req) }));
  }
  if (p === '/product') {
    const ld = state.jsonldBroken ? '{"@type": "Product", "name": "X",}' : '{"@context":"https://schema.org","@type":"Product","name":"X"}';
    return send(200, page({ title: 'Product', extraHead: `<script type="application/ld+json">${ld}</script>`, body: nav(req) }));
  }
  if (p === '/blog/post-1') {
    if (state.status404) return send(404, page({ title: 'Not found' }));
    return send(200, page({ title: 'Post 1', body: nav(req) }));
  }
  if (p === '/contact') {
    if (state.redirectContact) return send(301, '', { location: '/contact-us' });
    return send(200, page({ title: 'Contact', body: nav(req) }));
  }
  if (p === '/contact-us') return send(200, page({ title: 'Contact us', body: nav(req) }));
  if (p === '/download') return send(200, Buffer.alloc(2000, 1), { 'content-type': 'application/pdf' });
  if (p === '/private/secret') return send(200, page({ title: 'SECRET should not be fetched' }));
  if (p === '/offhost') return send(200, page({ title: 'Offhost should not be fetched' }));
  if (p === '/cal') {
    const m = Number(u.searchParams.get('m') ?? 0);
    return send(200, page({ title: `Cal ${m}`, body: `<a href="/cal?m=${m + 1}">next</a> <a href="/cal?m=${m - 1}">prev</a>` }));
  }
  if (p === '/filter') {
    const keys = [...u.searchParams.keys()];
    const links = ['a', 'b', 'c', 'd', 'e', 'f']
      .map((k) => {
        const q = new URLSearchParams(u.searchParams);
        q.set(k, String(Math.floor(Math.random() * 3)));
        return `<a href="/filter?${q}">${k}</a>`;
      })
      .join(' ');
    return send(200, page({ title: `Filter ${keys.join(',')}`, body: links }));
  }
  if (p.startsWith('/extra/')) {
    const o = state.override?.[p];
    if (typeof o === 'number') return send(o, page({ title: `Status ${o}` }));
    const title = o && 'title' in o ? o.title : `Extra ${p}`;
    return send(200, page({ title, body: '<a href="/">home</a>' }), o?.xrobots ? { 'x-robots-tag': o.xrobots } : {});
  }
  if (p === '/slow') {
    await new Promise((r) => setTimeout(r, 20_000));
    return send(200, page({ title: 'Slow' }));
  }
  if (p === '/drip') {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.write('<html><head><title>Drip</title></head><body>');
    let n = 0;
    const iv = setInterval(() => {
      if (res.destroyed || n++ > 60) {
        clearInterval(iv);
        return res.end('</body></html>');
      }
      res.write('x');
    }, 5000);
    req.on('close', () => clearInterval(iv));
    return;
  }
  if (p === '/huge') {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.write('<html><head><title>Huge</title></head><body>');
    const chunk = '<p>' + 'lorem ipsum '.repeat(1000) + '</p>';
    for (let i = 0; i < 1100; i++) res.write(chunk); // ~13MB
    return res.end('</body></html>');
  }
  if (p === '/bomb') {
    // 4.5MB of gzip that inflates to ~4.5GB would be nasty; we use ~1GB to stay safe on this box.
    const gz = bomb();
    res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip', 'content-length': gz.length });
    return res.end(gz);
  }
  send(404, page({ title: 'Not found' }));
});

let bombCache;
function bomb() {
  if (!bombCache) {
    const deflater = zlib.createGzip({ level: 9 });
    const parts = [];
    deflater.on('data', (c) => parts.push(c));
    const zero = Buffer.alloc(1024 * 1024, 0x20);
    for (let i = 0; i < 1024; i++) deflater.write(zero); // 1 GiB of spaces
    deflater.end();
    bombCache = new Promise((r) => deflater.on('end', () => r(Buffer.concat(parts))));
  }
  return bombCache;
}
// prime the bomb synchronously-ish
const bombReady = bomb().then((b) => (bombCache = b));
server.listen(PORT, () => console.log(`[qa-fixture] http://127.0.0.1:${PORT}`));
await bombReady;
