import { describe, it, expect } from 'vitest';
import { extractPage, hasNoindex, parseSitemap } from '@/lib/crawler/extract';

const html = `<!doctype html><html><head>
<title>  Hello
 World </title>
<meta name="Description" content="A page">
<meta name="robots" content="NOINDEX, follow">
<link rel="canonical" href="/canon">
<link rel="alternate" hreflang="en" href="https://a.com/en">
<link rel="alternate" hreflang="DE" href="/de">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization"},{"@type":["WebSite","Thing"]}]}</script>
<script type="application/ld+json">{bad json}</script>
</head><body><h1> Main <b>title</b></h1><h1>Second</h1>
<a href="/a">a</a><a href="/a#x">dup</a><a href="https://a.com/b">b</a><a href="https://other.com/">ext</a>
<a href="mailto:x@y">m</a><a href="/n" rel="nofollow">n</a>
<script>var x = 1;</script><p>Text</p></body></html>`;

describe('extractPage', () => {
  const ex = extractPage(html, 'https://a.com/page');
  it('extracts fields', () => {
    expect(ex.title).toBe('Hello World');
    expect(ex.metaDescription).toBe('A page');
    expect(ex.h1).toBe('Main title');
    expect(ex.canonical).toBe('https://a.com/canon');
    expect(ex.metaRobots).toBe('noindex, follow');
    expect(ex.hreflang).toEqual([
      { lang: 'en', href: 'https://a.com/en' },
      { lang: 'de', href: 'https://a.com/de' },
    ]);
  });
  it('parses JSON-LD validity and types', () => {
    expect(ex.jsonld.count).toBe(2);
    expect(ex.jsonld.validCount).toBe(1);
    expect(ex.jsonld.types).toEqual(['Organization', 'Thing', 'WebSite']);
    expect(ex.jsonld.errors).toHaveLength(1);
  });
  it('collects unique internal links only', () => {
    expect(ex.internalLinks.sort()).toEqual(['https://a.com/a', 'https://a.com/b']);
  });
  it('content hash ignores scripts but tracks text', () => {
    const a = extractPage('<body><p>Hi</p><script>1</script></body>', 'https://a.com/').contentHash;
    const b = extractPage('<body><p>Hi</p><script>2</script></body>', 'https://a.com/').contentHash;
    const c = extractPage('<body><p>Bye</p></body>', 'https://a.com/').contentHash;
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
  it('handles missing fields', () => {
    const e = extractPage('<html><body></body></html>', 'https://a.com/');
    expect(e.title).toBeNull();
    expect(e.canonical).toBeNull();
    expect(e.jsonld.count).toBe(0);
  });
});

describe('hasNoindex', () => {
  it.each([
    ['noindex', true],
    ['NONE', true],
    ['index, follow', false],
    ['googlebot: noindex', true],
    ['bingbot: noindex', false],
    ['max-snippet: 10, noindex', true],
    [null, false],
  ])('%s -> %s', (v, want) => expect(hasNoindex(v as string | null)).toBe(want));
});

describe('parseSitemap', () => {
  it('parses urlset and index', () => {
    expect(parseSitemap('<urlset><url><loc> https://a.com/ </loc></url><url><loc>https://a.com/b</loc></url></urlset>').urls).toEqual([
      'https://a.com/',
      'https://a.com/b',
    ]);
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://a.com/s1.xml</loc></sitemap></sitemapindex>').sitemaps).toEqual(['https://a.com/s1.xml']);
  });
});
