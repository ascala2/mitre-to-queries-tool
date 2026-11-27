import { describe, it, expect } from 'vitest';
import { diffCrawls, diffPage, worstSeverity, isIndexable } from '@/lib/diff/engine';
import { groupIssues, sentence } from '@/lib/diff/summarize';
import { page, site, ORIGIN } from './helpers';

const rules = (cs: { rule: string }[]) => cs.map((c) => c.rule).sort();

describe('diffPage', () => {
  it('no changes for identical pages', () => {
    expect(diffPage(page('/a'), page('/a'))).toEqual([]);
  });

  it('CRITICAL: newly noindex via meta', () => {
    const cs = diffPage(page('/a'), page('/a', { metaRobots: 'noindex, follow' }));
    expect(rules(cs)).toEqual(['noindex_added']);
    expect(cs[0].severity).toBe('critical');
  });

  it('CRITICAL: newly noindex via X-Robots-Tag', () => {
    const cs = diffPage(page('/a'), page('/a', { xRobotsTag: 'noindex' }));
    expect(rules(cs)).toEqual(['noindex_added']);
  });

  it('noindex scoped to another bot is ignored', () => {
    expect(diffPage(page('/a'), page('/a', { xRobotsTag: 'bingbot: noindex' }))).toEqual([]);
    expect(rules(diffPage(page('/a'), page('/a', { xRobotsTag: 'googlebot: noindex' })))).toEqual(['noindex_added']);
    expect(rules(diffPage(page('/a'), page('/a', { metaRobots: 'none' })))).toEqual(['noindex_added']);
  });

  it('page already noindex in baseline is not re-flagged', () => {
    expect(diffPage(page('/a', { metaRobots: 'noindex' }), page('/a', { metaRobots: 'noindex' }))).toEqual([]);
  });

  it('CRITICAL: indexable 200 -> 5xx (and no other noise)', () => {
    const cs = diffPage(page('/a'), page('/a', { status: 503, title: null, h1: null }));
    expect(rules(cs)).toEqual(['page_5xx']);
  });

  it('5xx on a page that was already noindex is not critical', () => {
    expect(diffPage(page('/a', { metaRobots: 'noindex' }), page('/a', { status: 500 }))).toEqual([]);
  });

  it('WARNING: 200 -> 404/410', () => {
    expect(rules(diffPage(page('/a'), page('/a', { status: 404 })))).toEqual(['page_404']);
    expect(rules(diffPage(page('/a'), page('/a', { status: 410 })))).toEqual(['page_404']);
    expect(rules(diffPage(page('/a'), page('/a', { status: 403 })))).toEqual(['page_4xx']);
  });

  it('WARNING: 200 -> redirect', () => {
    const cs = diffPage(page('/a'), page('/a', { redirectChain: [{ url: ORIGIN + '/a', status: 301 }], finalUrl: ORIGIN + '/b' }));
    expect(rules(cs)).toEqual(['page_redirects']);
    expect(cs[0].after).toContain('301');
  });

  it('WARNING: unreachable', () => {
    expect(rules(diffPage(page('/a'), page('/a', { status: 0, error: 'timeout' })))).toEqual(['page_unreachable']);
  });

  it('pages that were already broken do not alert again', () => {
    expect(diffPage(page('/a', { status: 404 }), page('/a', { status: 404 }))).toEqual([]);
    expect(diffPage(page('/a', { status: 404 }), page('/a', { status: 500 }))).toEqual([]);
  });

  it('robots-blocked (not fetched) page yields nothing at page level', () => {
    expect(diffPage(page('/a'), page('/a', { status: -1 }))).toEqual([]);
  });

  it('CRITICAL: canonical changes host', () => {
    const cs = diffPage(page('/a'), page('/a', { canonical: 'https://staging.acme.example/a' }));
    expect(rules(cs)).toEqual(['canonical_host_changed']);
  });

  it('CRITICAL: canonical points to another page', () => {
    const cs = diffPage(page('/a'), page('/a', { canonical: ORIGIN + '/' }));
    expect(rules(cs)).toEqual(['canonical_points_elsewhere']);
  });

  it('canonical added as self-reference is fine; http/https & trailing slash differences are fine', () => {
    expect(diffPage(page('/a', { canonical: null }), page('/a'))).toEqual([]);
    expect(diffPage(page('/a'), page('/a', { canonical: 'http://acme.example/a/' }))).toEqual([]);
  });

  it('INFO: canonical removed', () => {
    expect(rules(diffPage(page('/a'), page('/a', { canonical: null })))).toEqual(['canonical_removed']);
  });

  it('canonical going back to self from elsewhere is not an issue', () => {
    expect(diffPage(page('/a', { canonical: ORIGIN + '/b' }), page('/a'))).toEqual([]);
  });

  it('WARNING: title / meta / h1 removed', () => {
    expect(rules(diffPage(page('/a'), page('/a', { title: null, metaDescription: null, h1: null })))).toEqual([
      'h1_removed',
      'meta_description_removed',
      'title_removed',
    ]);
  });

  it('INFO: title and meta changed', () => {
    const cs = diffPage(page('/a'), page('/a', { title: 'New', metaDescription: 'New d' }));
    expect(rules(cs)).toEqual(['meta_description_changed', 'title_changed']);
    expect(cs.every((c) => c.severity === 'info')).toBe(true);
  });

  it('WARNING: JSON-LD invalid / removed', () => {
    expect(rules(diffPage(page('/a'), page('/a', { jsonld: { count: 1, validCount: 0, types: [], errors: ['Unexpected token'] } })))).toEqual([
      'jsonld_invalid',
    ]);
    expect(rules(diffPage(page('/a'), page('/a', { jsonld: { count: 0, validCount: 0, types: [], errors: [] } })))).toEqual(['jsonld_removed']);
    expect(rules(diffPage(page('/a'), page('/a', { jsonld: null })))).toEqual(['jsonld_removed']);
  });

  it('JSON-LD that was already invalid is not re-flagged', () => {
    const bad = { count: 1, validCount: 0, types: [], errors: ['x'] };
    expect(diffPage(page('/a', { jsonld: bad }), page('/a', { jsonld: bad }))).toEqual([]);
  });

  it('WARNING: hreflang removed', () => {
    const h = [
      { lang: 'en', href: ORIGIN + '/a' },
      { lang: 'de', href: ORIGIN + '/de/a' },
    ];
    const cs = diffPage(page('/a', { hreflang: h }), page('/a', { hreflang: [h[0]] }));
    expect(rules(cs)).toEqual(['hreflang_removed']);
    expect(cs[0].after).toContain('de');
  });

  it('INFO: content hash changed', () => {
    expect(rules(diffPage(page('/a'), page('/a', { contentHash: 'other' })))).toEqual(['content_changed']);
  });

  it('fingerprints are stable per rule+url', () => {
    const a = diffPage(page('/a'), page('/a', { status: 404 }))[0];
    const b = diffPage(page('/a'), page('/a', { status: 410 }))[0];
    expect(a.fingerprint).toBe(b.fingerprint);
  });
});

describe('diffCrawls', () => {
  const basePages = [page('/'), page('/about'), page('/blog'), page('/blog/post')];

  it('identical crawls produce no changes', () => {
    expect(diffCrawls({ site: site(), pages: basePages }, { site: site(), pages: basePages })).toEqual([]);
  });

  it('CRITICAL: robots.txt newly disallows /', () => {
    const cs = diffCrawls(
      { site: site(), pages: basePages },
      { site: site({ robotsTxt: 'User-agent: *\nDisallow: /\n' }), pages: basePages.map((p) => ({ ...p, status: -1 })) },
    );
    expect(rules(cs)).toEqual(['robots_blocks_root']);
    expect(cs[0].severity).toBe('critical');
  });

  it('CRITICAL: robots.txt newly disallows a previously crawled path', () => {
    const cs = diffCrawls({ site: site(), pages: basePages }, { site: site({ robotsTxt: 'User-agent: *\nDisallow: /blog\n' }), pages: basePages });
    expect(rules(cs)).toEqual(['robots_blocks_page', 'robots_blocks_page']);
    expect(cs.map((c) => c.url).sort()).toEqual([ORIGIN + '/blog', ORIGIN + '/blog/post']);
  });

  it('robots blocking only for Googlebot is detected', () => {
    const cs = diffCrawls(
      { site: site(), pages: basePages },
      { site: site({ robotsTxt: 'User-agent: Googlebot\nDisallow: /about\n' }), pages: basePages },
    );
    expect(cs.map((c) => c.url)).toContain(ORIGIN + '/about');
  });

  it('INFO: robots edited without new blocks', () => {
    const cs = diffCrawls({ site: site(), pages: basePages }, { site: site({ robotsTxt: 'User-agent: *\nDisallow: /admin\nDisallow: /tmp\n' }), pages: basePages });
    expect(rules(cs)).toEqual(['robots_changed']);
  });

  it('WARNING: robots.txt becomes unreachable', () => {
    const cs = diffCrawls({ site: site(), pages: basePages }, { site: site({ robotsStatus: 503, robotsTxt: null }), pages: [] });
    expect(rules(cs)).toEqual(['robots_unreachable']);
  });

  it('robots 404 (allow all) after allow-all is not an issue', () => {
    expect(diffCrawls({ site: site({ robotsStatus: 404, robotsTxt: null }), pages: basePages }, { site: site({ robotsStatus: 404, robotsTxt: null }), pages: basePages })).toEqual([]);
  });

  it('CRITICAL: sitemap disappears', () => {
    const cs = diffCrawls({ site: site(), pages: basePages }, { site: site({ sitemapFound: false, sitemapUrl: null, sitemapUrlCount: 0 }), pages: basePages });
    expect(rules(cs)).toEqual(['sitemap_disappeared']);
  });

  it('INFO: sitemap shrinks a lot', () => {
    const cs = diffCrawls({ site: site(), pages: basePages }, { site: site({ sitemapUrlCount: 20 }), pages: basePages });
    expect(rules(cs)).toEqual(['sitemap_size_changed']);
    expect(diffCrawls({ site: site(), pages: basePages }, { site: site({ sitemapUrlCount: 48 }), pages: basePages })).toEqual([]);
  });

  it('INFO: new pages; missing pages give no signal', () => {
    const cs = diffCrawls({ site: site(), pages: basePages }, { site: site(), pages: [...basePages.slice(0, 2), page('/new')] });
    expect(rules(cs)).toEqual(['new_page']);
  });

  it('ignore patterns suppress page changes and new pages', () => {
    const cur = [page('/'), page('/about'), page('/blog', { status: 404 }), page('/blog/post', { metaRobots: 'noindex' }), page('/blog/new')];
    const cs = diffCrawls({ site: site(), pages: basePages }, { site: site(), pages: cur }, { ignorePatterns: ['/blog', '/blog/**'] });
    expect(cs).toEqual([]);
  });

  it('orders critical first and reports worst severity', () => {
    const cur = [page('/', { title: 'x' }), page('/about', { status: 404 }), page('/blog', { metaRobots: 'noindex' }), page('/blog/post')];
    const cs = diffCrawls({ site: site(), pages: basePages }, { site: site(), pages: cur });
    expect(cs.map((c) => c.severity)).toEqual(['critical', 'warning', 'info']);
    expect(worstSeverity(cs)).toBe('critical');
    expect(worstSeverity([])).toBeNull();
  });

  it('full bad-deploy scenario', () => {
    const cur = [
      page('/', { metaRobots: 'noindex' }),
      page('/about', { canonical: 'https://staging.acme.example/about' }),
      page('/blog', { status: 404 }),
      page('/blog/post', { title: null }),
    ];
    const cs = diffCrawls({ site: site(), pages: basePages }, { site: site({ sitemapFound: false }), pages: cur });
    expect(rules(cs)).toEqual(['canonical_host_changed', 'noindex_added', 'page_404', 'sitemap_disappeared', 'title_removed']);
  });
});

describe('isIndexable', () => {
  it('works', () => {
    expect(isIndexable(page('/a'))).toBe(true);
    expect(isIndexable(page('/a', { status: 404 }))).toBe(false);
    expect(isIndexable(page('/a', { xRobotsTag: 'noindex' }))).toBe(false);
  });
});

describe('summaries', () => {
  it('groups by rule with plain-English sentences', () => {
    const issues = Array.from({ length: 12 }, (_, i) => ({ rule: 'noindex_added', severity: 'critical', url: `${ORIGIN}/p${i}` }));
    issues.push({ rule: 'title_removed', severity: 'warning', url: ORIGIN + '/x' });
    const groups = groupIssues(issues);
    expect(groups[0].count).toBe(12);
    expect(sentence(groups[0])).toBe('12 pages became noindex — Google will drop the affected pages from search results the next time it crawls them.');
    expect(groups[1].headline).toBe('1 page lost its <title>');
  });
});
