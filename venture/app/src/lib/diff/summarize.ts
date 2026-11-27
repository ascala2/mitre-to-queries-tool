import type { Rule, Severity } from './engine';
import { SEVERITY_RANK } from './engine';

interface RuleCopy {
  /** headline for n affected items (first item available for site-level rules) */
  headline: (n: number, first?: IssueLike) => string;
  /** why it matters, one sentence */
  impact: string;
  /** short label for tables */
  label: string;
}

const pages = (n: number) => (n === 1 ? '1 page' : `${n} pages`);
const v = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const RULE_COPY: Record<Rule, RuleCopy> = {
  noindex_added: {
    label: 'Became noindex',
    headline: (n) => `${pages(n)} became noindex`,
    impact: 'Google will drop the affected pages from search results the next time it crawls them.',
  },
  robots_blocks_root: {
    label: 'robots.txt blocks the whole site',
    headline: () => 'robots.txt now blocks the entire site',
    impact: 'Search engines are told not to crawl anything. Rankings will fade as Google stops refreshing pages.',
  },
  robots_blocks_page: {
    label: 'Blocked by robots.txt',
    headline: (n) => `robots.txt now blocks ${pages(n)} that ${v(n, 'was', 'were')} crawlable`,
    impact: 'Google can no longer crawl the affected pages, so updates are not picked up and they may lose rankings.',
  },
  page_5xx: {
    label: 'Server error (5xx)',
    headline: (n) => `${pages(n)} now ${v(n, 'returns', 'return')} a server error`,
    impact: 'If this persists, Google will slow its crawling and eventually drop the affected pages.',
  },
  canonical_host_changed: {
    label: 'Canonical points to another host',
    headline: (n) => `${pages(n)} now ${v(n, 'declares', 'declare')} a canonical on a different host`,
    impact: 'Google may index the other host instead (often a staging or old domain) and drop the affected pages.',
  },
  canonical_points_elsewhere: {
    label: 'Canonical points to another page',
    headline: (n) => `${pages(n)} now ${v(n, 'declares', 'declare')} a different page as canonical`,
    impact: 'Google treats the affected pages as duplicates and may stop showing them in results.',
  },
  site_redirects_offsite: {
    label: 'Site redirects to another domain',
    headline: (_n, first) => (first?.after ? `The site now redirects to ${first.after}` : 'The site now redirects to another domain'),
    impact:
      'Visitors and Google are sent to a different site. Unless this move was planned (with page-by-page redirects), rankings will move to the other domain or be lost; an expired or hijacked domain looks the same.',
  },
  sitemap_disappeared: {
    label: 'Sitemap missing',
    headline: () => 'The XML sitemap disappeared',
    impact: 'Google loses its list of pages to crawl; new and updated pages will be discovered more slowly.',
  },
  page_404: {
    label: 'Now 404/410',
    headline: (n) => `${pages(n)} that used to load now ${v(n, 'returns', 'return')} 404/410`,
    impact: 'Links and rankings pointing at the affected URLs are lost unless they are restored or redirected.',
  },
  page_4xx: {
    label: 'Now 4xx',
    headline: (n) => `${pages(n)} that used to load now ${v(n, 'returns', 'return')} a client error (4xx)`,
    impact: 'Google cannot index pages it cannot load.',
  },
  page_redirects: {
    label: 'Now redirects',
    headline: (n) => `${pages(n)} now ${v(n, 'redirects', 'redirect')} elsewhere`,
    impact: 'Check the redirects are intentional; unplanned redirects move or lose rankings.',
  },
  page_unreachable: {
    label: 'Unreachable',
    headline: (n) => `${pages(n)} could not be fetched (timeout or connection error)`,
    impact: 'If Google sees the same, the affected pages may drop out of the index.',
  },
  title_removed: {
    label: 'Title removed',
    headline: (n) => `${pages(n)} lost ${v(n, 'its', 'their')} <title>`,
    impact: 'Google will make up its own title for search results, usually a worse one.',
  },
  meta_description_removed: {
    label: 'Meta description removed',
    headline: (n) => `${pages(n)} lost ${v(n, 'its', 'their')} meta description`,
    impact: 'Search snippets will be auto-generated, which often lowers click-through.',
  },
  h1_removed: {
    label: 'H1 removed',
    headline: (n) => `${pages(n)} lost ${v(n, 'its', 'their')} H1 heading`,
    impact: 'The main topic signal on the page is gone; often a sign a template broke.',
  },
  jsonld_invalid: {
    label: 'Structured data invalid',
    headline: (n) => `Structured data (JSON-LD) became invalid on ${pages(n)}`,
    impact: 'Rich results (stars, FAQs, prices) stop showing when Google cannot parse the markup.',
  },
  jsonld_removed: {
    label: 'Structured data removed',
    headline: (n) => `Structured data (JSON-LD) was removed from ${pages(n)}`,
    impact: 'Any rich results the affected pages earned will disappear.',
  },
  hreflang_removed: {
    label: 'hreflang removed',
    headline: (n) => `hreflang annotations were removed from ${pages(n)}`,
    impact: 'Google may show the wrong language or country version to searchers.',
  },
  robots_unreachable: {
    label: 'robots.txt unreachable',
    headline: () => 'robots.txt now returns a server error or cannot be fetched',
    impact: 'Google treats an unreachable robots.txt as "do not crawl" and pauses crawling the site.',
  },
  title_changed: {
    label: 'Title changed',
    headline: (n) => `Title changed on ${pages(n)}`,
    impact: 'Fine if intended; titles affect rankings and click-through.',
  },
  meta_description_changed: {
    label: 'Meta description changed',
    headline: (n) => `Meta description changed on ${pages(n)}`,
    impact: 'Fine if intended.',
  },
  canonical_removed: {
    label: 'Canonical removed',
    headline: (n) => `Canonical tag removed from ${pages(n)}`,
    impact: 'Usually harmless, but duplicate URLs (e.g. with parameters) may compete.',
  },
  new_page: {
    label: 'New page',
    headline: (n) => `${pages(n)} found that ${v(n, 'was', 'were')} not in the baseline`,
    impact: 'For your awareness.',
  },
  content_changed: {
    label: 'Content changed',
    headline: (n) => `Visible text changed on ${pages(n)}`,
    impact: 'For your awareness.',
  },
  robots_changed: {
    label: 'robots.txt edited',
    headline: () => 'robots.txt was edited (no pages newly blocked)',
    impact: 'For your awareness.',
  },
  sitemap_size_changed: {
    label: 'Sitemap size changed',
    headline: () => 'The number of URLs in the sitemap changed significantly',
    impact: 'Check pages were not accidentally dropped from (or flooded into) the sitemap.',
  },
};

export interface IssueLike {
  rule: string;
  severity: string;
  url: string | null;
  before?: string | null;
  after?: string | null;
}

export interface IssueGroup {
  rule: Rule;
  severity: Severity;
  count: number;
  headline: string;
  impact: string;
  urls: string[];
  items: IssueLike[];
}

export function groupIssues(issues: IssueLike[]): IssueGroup[] {
  const map = new Map<string, IssueLike[]>();
  for (const i of issues) {
    const list = map.get(i.rule) ?? [];
    list.push(i);
    map.set(i.rule, list);
  }
  const groups: IssueGroup[] = [];
  for (const [rule, items] of map) {
    const copy = RULE_COPY[rule as Rule];
    if (!copy) continue;
    groups.push({
      rule: rule as Rule,
      severity: items[0].severity as Severity,
      count: items.length,
      headline: copy.headline(items.length, items[0]),
      impact: copy.impact,
      urls: items.map((i) => i.url).filter((u): u is string => !!u),
      items,
    });
  }
  return groups.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.count - a.count);
}

/** "12 pages became noindex — Google will drop them from search results the next time it crawls them." */
export function sentence(g: IssueGroup): string {
  return `${g.headline} — ${g.impact}`;
}
