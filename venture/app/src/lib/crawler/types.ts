export interface Hreflang {
  lang: string;
  href: string;
}

export interface JsonLdInfo {
  /** number of <script type="application/ld+json"> blocks */
  count: number;
  /** number that parsed as JSON */
  validCount: number;
  types: string[];
  errors: string[];
}

export interface PageSnapshot {
  /** normalized URL that was requested */
  url: string;
  finalUrl: string | null;
  /** HTTP status of the final response; 0 = network error/timeout; -1 = blocked by robots (not fetched) */
  status: number;
  redirectChain: { url: string; status: number }[];
  contentType: string | null;
  title: string | null;
  metaDescription: string | null;
  h1: string | null;
  canonical: string | null;
  metaRobots: string | null;
  xRobotsTag: string | null;
  hreflang: Hreflang[];
  jsonld: JsonLdInfo | null;
  internalLinkCount: number;
  contentHash: string | null;
  error: string | null;
}

export interface SiteSnapshot {
  robotsStatus: number | null;
  robotsTxt: string | null;
  sitemapUrl: string | null;
  sitemapFound: boolean;
  sitemapUrlCount: number;
  /** Set when the start URL redirected to another host and the crawl adopted it. */
  effectiveUrl?: string | null;
  /** Final URL of the start URL fetch (after redirects); null if not fetched. */
  startFinalUrl?: string | null;
}

export interface CrawlResult {
  site: SiteSnapshot;
  pages: PageSnapshot[];
  notes: string[];
}
