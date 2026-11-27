import type { PageSnapshot, SiteSnapshot } from '@/lib/crawler/types';

export const ORIGIN = 'https://acme.example';

export function page(path: string, over: Partial<PageSnapshot> = {}): PageSnapshot {
  const url = ORIGIN + path;
  return {
    url,
    finalUrl: url,
    status: 200,
    redirectChain: [],
    contentType: 'text/html',
    title: `Title ${path}`,
    metaDescription: `Desc ${path}`,
    h1: `H1 ${path}`,
    canonical: url,
    metaRobots: null,
    xRobotsTag: null,
    hreflang: [],
    jsonld: { count: 1, validCount: 1, types: ['Organization'], errors: [] },
    internalLinkCount: 5,
    contentHash: 'hash-' + path,
    error: null,
    ...over,
  };
}

export function site(over: Partial<SiteSnapshot> = {}): SiteSnapshot {
  return {
    robotsStatus: 200,
    robotsTxt: 'User-agent: *\nDisallow: /admin\n',
    sitemapUrl: ORIGIN + '/sitemap.xml',
    sitemapFound: true,
    sitemapUrlCount: 50,
    ...over,
  };
}
