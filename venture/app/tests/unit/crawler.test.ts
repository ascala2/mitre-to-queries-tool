import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createFixtureSite, BAD_DEPLOY } from '../fixtures/site';
import { crawlSite } from '@/lib/crawler/crawl';
import { diffCrawls } from '@/lib/diff/engine';
import { auditCrawl } from '@/lib/diff/audit';
import { safeFetch } from '@/lib/crawler/fetcher';

const fx = createFixtureSite();
let origin = '';

beforeAll(async () => {
  process.env.APP_ENV = 'test';
  process.env.SSRF_TEST_ALLOW_HOSTS = '127.0.0.1';
  const port = await fx.listen(0);
  origin = `http://127.0.0.1:${port}`;
});
afterAll(async () => {
  await fx.close();
  delete process.env.APP_ENV;
  delete process.env.SSRF_TEST_ALLOW_HOSTS;
});

const crawl = (seed: string[] = []) => crawlSite({ startUrl: origin + '/', maxPages: 50, rps: 50 as number, seedUrls: seed });

describe('crawler against fixture site', () => {
  it('crawls all pages, robots and sitemap', async () => {
    fx.setState({}, true);
    const r = await crawl();
    const paths = r.pages.map((p) => new URL(p.url).pathname).sort();
    expect(paths).toEqual(['/', '/about', '/blog', '/blog/first-post', '/blog/second-post', '/contact', '/pricing', '/services']);
    expect(r.site.sitemapFound).toBe(true);
    expect(r.site.sitemapUrlCount).toBe(8);
    expect(r.site.robotsTxt).toContain('Disallow: /admin');
    const home = r.pages.find((p) => p.url === origin + '/')!;
    expect(home.title).toBe('Acme Widgets — Handmade widgets');
    expect(home.jsonld?.types).toEqual(['Organization']);
    expect(home.hreflang.map((h) => h.lang)).toEqual(['en', 'de']);
    expect(home.internalLinkCount).toBeGreaterThan(3);
  });

  it('detects the bad-deploy scenario end to end', async () => {
    fx.setState({}, true);
    const base = await crawl();
    fx.setState({ ...BAD_DEPLOY, removeSitemap: true, services500: true, noindexHeaderBlog: true });
    const cur = await crawl(base.pages.map((p) => p.url));
    const changes = diffCrawls(base, cur);
    const byRule = (r: string) => changes.filter((c) => c.rule === r).map((c) => new URL(c.url!).pathname);
    expect(byRule('noindex_added').sort()).toEqual(['/blog', '/pricing']);
    expect(byRule('canonical_host_changed')).toEqual(['/about']);
    expect(byRule('page_404')).toEqual(['/contact']);
    expect(byRule('page_5xx')).toEqual(['/services']);
    expect(byRule('title_removed')).toEqual(['/blog/first-post']);
    expect(changes.some((c) => c.rule === 'sitemap_disappeared')).toBe(true);
  });

  it('respects robots.txt for its own crawling and flags newly blocked pages', async () => {
    fx.setState({}, true);
    const base = await crawl();
    fx.setState({ robotsDisallowBlog: true });
    const cur = await crawl(base.pages.map((p) => p.url));
    const blog = cur.pages.filter((p) => new URL(p.url).pathname.startsWith('/blog'));
    expect(blog.every((p) => p.status === -1)).toBe(true);
    const changes = diffCrawls(base, cur);
    expect(changes.filter((c) => c.rule === 'robots_blocks_page')).toHaveLength(3);
  });

  it('follows and records redirects', async () => {
    fx.setState({ homeRedirect: true }, true);
    const r = await safeFetch(origin + '/');
    expect(r.redirectChain).toEqual([{ url: origin + '/', status: 301 }]);
    expect(r.finalUrl).toBe(origin + '/about');
    expect(r.status).toBe(200);
  });

  it('honours page cap', async () => {
    fx.setState({}, true);
    const r = await crawlSite({ startUrl: origin + '/', maxPages: 3, rps: 50 });
    expect(r.pages.length).toBe(3);
    expect(r.notes.join(' ')).toMatch(/cap/);
  });

  it('audit finds current problems for the instant check', async () => {
    fx.setState({ noindexPricing: true, contact404: true, canonicalAboutToStaging: true, removeTitleBlogPost: true }, true);
    const r = await crawl();
    const a = auditCrawl(origin + '/', r);
    const rulesFound = a.findings.map((f) => f.rule);
    expect(rulesFound).toEqual(expect.arrayContaining(['canonical_other_host', 'pages_4xx', 'missing_title', 'pages_noindex']));
    expect(a.findings[0].severity).toBe('critical');
    fx.setState({ robotsDisallowAll: true }, true);
    const r2 = await crawl();
    expect(auditCrawl(origin + '/', r2).findings[0].rule).toBe('robots_blocks_root');
  });

  it('refuses private addresses when not allow-listed', async () => {
    const r = await safeFetch('http://10.0.0.1/');
    expect(r.status).toBe(0);
    expect(r.error).toMatch(/private|reserved/);
  });
});
