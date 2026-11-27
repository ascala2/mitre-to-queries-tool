/**
 * Mutable fixture website used by crawler tests and E2E.
 * State can be changed between crawls via setState() or POST /__fixture/state.
 */
import http from 'node:http';
import zlib from 'node:zlib';

// ~64 MiB of zeros gzips to ~64 KiB: a small decompression bomb for tests.
let bombCache: Buffer | null = null;
const bomb = () => (bombCache ??= zlib.gzipSync(Buffer.alloc(64 * 1024 * 1024, 0x20)));

export interface FixtureState {
  noindexPricing: boolean;
  noindexHeaderBlog: boolean;
  canonicalAboutToStaging: boolean;
  contact404: boolean;
  services500: boolean;
  removeTitleBlogPost: boolean;
  breakJsonLd: boolean;
  robotsDisallowAll: boolean;
  robotsDisallowBlog: boolean;
  removeSitemap: boolean;
  homeRedirect: boolean;
  changeHomeTitle: boolean;
  crawlDelay: number;
}

export const BASELINE: FixtureState = {
  noindexPricing: false,
  noindexHeaderBlog: false,
  canonicalAboutToStaging: false,
  contact404: false,
  services500: false,
  removeTitleBlogPost: false,
  breakJsonLd: false,
  robotsDisallowAll: false,
  robotsDisallowBlog: false,
  removeSitemap: false,
  homeRedirect: false,
  changeHomeTitle: false,
  crawlDelay: 0,
};

/** The mutation set used by the E2E "bad deploy" scenario. */
export const BAD_DEPLOY: Partial<FixtureState> = {
  noindexPricing: true,
  canonicalAboutToStaging: true,
  contact404: true,
  removeTitleBlogPost: true,
};

const PAGES = ['/', '/about', '/pricing', '/services', '/contact', '/blog', '/blog/first-post', '/blog/second-post'];

export function createFixtureSite(initial: Partial<FixtureState> = {}) {
  let state: FixtureState = { ...BASELINE, ...initial };
  let hits = 0;

  const layout = (o: { url: string; title: string | null; desc: string; h1: string; extraHead?: string; body: string }) => `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
${o.title !== null ? `<title>${o.title}</title>` : ''}
<meta name="description" content="${o.desc}">
${o.extraHead ?? ''}
</head><body>
<nav><a href="/">Home</a> <a href="/about">About</a> <a href="/pricing">Pricing</a> <a href="/services">Services</a> <a href="/blog">Blog</a> <a href="/contact">Contact</a> <a href="https://external.example.com/">External</a></nav>
<h1>${o.h1}</h1>
${o.body}
</body></html>`;

  function render(path: string, origin: string): { status: number; headers?: Record<string, string>; body: string } | null {
    const canon = (p: string) => `<link rel="canonical" href="${origin}${p}">`;
    switch (path) {
      case '/':
        if (state.homeRedirect) return { status: 301, headers: { location: '/about' }, body: '' };
        return {
          status: 200,
          body: layout({
            url: '/',
            title: state.changeHomeTitle ? 'Acme Widgets — New and Improved' : 'Acme Widgets — Handmade widgets',
            desc: 'Acme makes handmade widgets.',
            h1: 'Handmade widgets',
            extraHead:
              canon('/') +
              `<link rel="alternate" hreflang="en" href="${origin}/"><link rel="alternate" hreflang="de" href="${origin}/de/">` +
              (state.breakJsonLd
                ? `<script type="application/ld+json">{"@type": "Organization", "name": "Acme",}</script>`
                : `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Acme"}</script>`),
            body: '<p>We make widgets by hand in small batches.</p>',
          }),
        };
      case '/about':
        return {
          status: 200,
          body: layout({
            url: '/about',
            title: 'About Acme',
            desc: 'About the Acme team.',
            h1: 'About us',
            extraHead: state.canonicalAboutToStaging ? `<link rel="canonical" href="https://staging.acme-widgets.example/about">` : canon('/about'),
            body: '<p>Founded in 2019.</p>',
          }),
        };
      case '/pricing':
        return {
          status: 200,
          body: layout({
            url: '/pricing',
            title: 'Pricing — Acme',
            desc: 'Widget prices.',
            h1: 'Pricing',
            extraHead: canon('/pricing') + (state.noindexPricing ? '<meta name="robots" content="noindex, nofollow">' : ''),
            body: '<p>Widgets from $10.</p>',
          }),
        };
      case '/services':
        if (state.services500) return { status: 500, body: 'Internal Server Error' };
        return {
          status: 200,
          body: layout({ url: '/services', title: 'Services — Acme', desc: 'What we do.', h1: 'Services', extraHead: canon('/services'), body: '<p>Custom widgets.</p>' }),
        };
      case '/contact':
        if (state.contact404) return { status: 404, body: layout({ url: '/contact', title: 'Not found', desc: '', h1: 'Not found', body: '' }) };
        return {
          status: 200,
          body: layout({ url: '/contact', title: 'Contact — Acme', desc: 'Get in touch.', h1: 'Contact', extraHead: canon('/contact'), body: '<p>hello@acme.example</p>' }),
        };
      case '/blog':
        return {
          status: 200,
          headers: state.noindexHeaderBlog ? { 'x-robots-tag': 'noindex' } : {},
          body: layout({
            url: '/blog',
            title: 'Blog — Acme',
            desc: 'News from Acme.',
            h1: 'Blog',
            extraHead: canon('/blog'),
            body: '<ul><li><a href="/blog/first-post">First</a></li><li><a href="/blog/second-post">Second</a></li></ul>',
          }),
        };
      case '/blog/first-post':
        return {
          status: 200,
          body: layout({
            url: '/blog/first-post',
            title: state.removeTitleBlogPost ? null : 'Our first post — Acme',
            desc: 'The first post.',
            h1: 'Our first post',
            extraHead: canon('/blog/first-post'),
            body: '<p>Hello world.</p>',
          }),
        };
      case '/blog/second-post':
        return {
          status: 200,
          body: layout({
            url: '/blog/second-post',
            title: 'Second post — Acme',
            desc: 'The second post.',
            h1: 'Second post',
            extraHead: canon('/blog/second-post'),
            body: '<p>More news.</p>',
          }),
        };
      case '/robots.txt': {
        let body = 'User-agent: *\n' + (state.crawlDelay ? `Crawl-delay: ${state.crawlDelay}\n` : '');
        if (state.robotsDisallowAll) body += 'Disallow: /\n';
        else if (state.robotsDisallowBlog) body += 'Disallow: /blog\n';
        else body += 'Disallow: /admin\n';
        body += `\nSitemap: ${origin}/sitemap.xml\n`;
        return { status: 200, headers: { 'content-type': 'text/plain' }, body };
      }
      case '/sitemap.xml':
        if (state.removeSitemap) return { status: 404, body: 'not found' };
        return {
          status: 200,
          headers: { 'content-type': 'application/xml' },
          body: `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${PAGES.map((p) => `<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>`,
        };
      default:
        return null;
    }
  }

  const server = http.createServer((req, res) => {
    const origin = `http://${req.headers.host}`;
    const url = new URL(req.url ?? '/', origin);
    if (url.pathname === '/__fixture/state') {
      if (req.method === 'POST') {
        let data = '';
        req.on('data', (c) => (data += c));
        req.on('end', () => {
          try {
            const body = data ? JSON.parse(data) : {};
            state = body.reset ? { ...BASELINE, ...(body.state ?? {}) } : { ...state, ...(body.state ?? {}) };
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify(state));
          } catch {
            res.writeHead(400);
            res.end('bad json');
          }
        });
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ state, hits }));
      return;
    }
    hits++;
    if (url.pathname === '/bomb') {
      res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' });
      res.end(bomb());
      return;
    }
    if (url.pathname === '/big.bin') {
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      res.end(Buffer.alloc(4 * 1024 * 1024));
      return;
    }
    if (url.pathname === '/drip') {
      // Sends one byte every 300ms, forever (until the client gives up).
      res.writeHead(200, { 'content-type': 'text/html' });
      const t = setInterval(() => res.write('x'), 300);
      req.on('close', () => clearInterval(t));
      return;
    }
    const r = render(url.pathname, origin);
    if (!r) {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end('<h1>Not found</h1>');
      return;
    }
    res.writeHead(r.status, { 'content-type': 'text/html; charset=utf-8', ...(r.headers ?? {}) });
    res.end(r.body);
  });

  return {
    server,
    setState(s: Partial<FixtureState>, reset = false) {
      state = reset ? { ...BASELINE, ...s } : { ...state, ...s };
    },
    getState: () => state,
    hits: () => hits,
    listen(port = 0): Promise<number> {
      return new Promise((resolve) => {
        server.listen(port, () => {
          const a = server.address();
          resolve(typeof a === 'object' && a ? a.port : port);
        });
      });
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
