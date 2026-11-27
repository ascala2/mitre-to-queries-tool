/**
 * Minimal RFC 9309 robots.txt parser.
 * - Groups: consecutive user-agent lines share following rules.
 * - Matching group: groups whose user-agent equals the product token (case-insensitive);
 *   falls back to "*". Multiple groups for the same agent are merged.
 * - Rule precedence: longest matching path wins; on equal length, allow wins.
 * - Supports "*" wildcards and "$" end anchors.
 */

export interface RobotsRule {
  allow: boolean;
  path: string;
}

export interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
  crawlDelay?: number;
}

export interface ParsedRobots {
  groups: RobotsGroup[];
  sitemaps: string[];
}

export function parseRobots(body: string): ParsedRobots {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  let current: RobotsGroup | null = null;
  let lastWasAgent = false;

  for (const rawLine of body.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    if (key === 'sitemap') {
      if (value) sitemaps.push(value);
      continue; // does not end a group
    }
    lastWasAgent = false;
    if (!current) continue; // rules before any user-agent are ignored
    if (key === 'allow' || key === 'disallow') {
      // Empty disallow means "allow everything" -> no rule.
      if (value === '') continue;
      current.rules.push({ allow: key === 'allow', path: value });
    } else if (key === 'crawl-delay') {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) current.crawlDelay = n;
    }
  }
  return { groups, sitemaps };
}

/** Pick rules applying to the given user agent string (e.g. "IndexSirenBot/1.0" or "Googlebot"). */
export function rulesFor(parsed: ParsedRobots, userAgent: string): { rules: RobotsRule[]; crawlDelay?: number } {
  const token = userAgent.toLowerCase().split('/')[0].trim();
  let best = parsed.groups.filter((g) => g.agents.some((a) => a !== '*' && a === token));
  if (best.length === 0) best = parsed.groups.filter((g) => g.agents.includes('*'));
  const rules = best.flatMap((g) => g.rules);
  const crawlDelay = best.find((g) => g.crawlDelay !== undefined)?.crawlDelay;
  return { rules, crawlDelay };
}

function safeDecode(s: string) {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
}

/** Convert a robots path pattern to a RegExp anchored at the start. */
function patternToRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const esc = safeDecode(body)
    .split('*')
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp('^' + esc + (anchored ? '$' : ''));
}

/** Path+query of a URL, as robots matching expects. */
export function robotsPath(url: string | URL): string {
  const u = typeof url === 'string' ? new URL(url) : url;
  return safeDecode((u.pathname || '/') + u.search);
}

export function isAllowed(parsed: ParsedRobots, userAgent: string, url: string | URL): boolean {
  const path = robotsPath(url);
  if (path === '/robots.txt') return true;
  const { rules } = rulesFor(parsed, userAgent);
  let best: RobotsRule | null = null;
  let bestLen = -1;
  for (const r of rules) {
    if (patternToRegex(r.path).test(path)) {
      const len = r.path.length;
      if (len > bestLen || (len === bestLen && r.allow && best && !best.allow)) {
        best = r;
        bestLen = len;
      }
    }
  }
  return best ? best.allow : true;
}

/** Robots that allows everything (used for 4xx robots.txt). */
export const ALLOW_ALL: ParsedRobots = { groups: [], sitemaps: [] };
/** Robots that disallows everything (used for 5xx / unreachable robots.txt, per RFC 9309). */
export const DISALLOW_ALL: ParsedRobots = { groups: [{ agents: ['*'], rules: [{ allow: false, path: '/' }] }], sitemaps: [] };

/** Interpret a fetched robots.txt by status code. */
export function robotsFromResponse(status: number, body: string | null): ParsedRobots {
  if (status >= 200 && status < 300) return parseRobots(body ?? '');
  if (status >= 400 && status < 500) return ALLOW_ALL;
  return DISALLOW_ALL;
}
