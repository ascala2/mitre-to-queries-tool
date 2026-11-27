/**
 * Guides: markdown files in app/content/guides (synced from venture/marketing by
 * scripts/sync-content.ts). Read at build/request time on the server.
 */
import fs from 'node:fs';
import path from 'node:path';
import { marked } from 'marked';
import { BRAND } from './brand';

export interface Guide {
  slug: string;
  title: string;
  description: string;
  /** published guides are indexable and listed in the sitemap; drafts are noindex */
  published: boolean;
  date: string | null;
  body: string;
  file: string;
}

const DIR = path.join(process.cwd(), 'content/guides');

/** Minimal front matter: `key: value` lines between leading `---` fences (values may be JSON strings). */
export function parseFrontMatter(raw: string): { data: Record<string, string>; body: string } {
  const m = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (!m) return { data: {}, body: raw };
  const data: Record<string, string> = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (v.startsWith('"')) {
      try {
        v = JSON.parse(v);
      } catch {
        /* keep raw */
      }
    } else v = v.replace(/^'|'$/g, '');
    if (k) data[k] = v;
  }
  return { data, body: raw.slice(m[0].length) };
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

export function parseGuide(raw: string, file: string): Guide | null {
  const { data, body } = parseFrontMatter(raw);
  const h1 = body.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const title = data.title || h1;
  if (!title) return null;
  return {
    slug: slugify(data.slug || file.replace(/\.mdx?$/, '')),
    title,
    description: data.description || '',
    published: (data.status ?? '').toLowerCase() === 'published',
    date: data.date || null,
    body,
    file,
  };
}

export function listGuides(): Guide[] {
  if (!fs.existsSync(DIR)) return [];
  return fs
    .readdirSync(DIR)
    .filter((f) => /\.mdx?$/.test(f))
    .map((f) => parseGuide(fs.readFileSync(path.join(DIR, f), 'utf8'), f))
    .filter((g): g is Guide => !!g)
    .sort((a, b) => Number(b.published) - Number(a.published) || a.title.localeCompare(b.title));
}

export function getGuide(slug: string): Guide | null {
  return listGuides().find((g) => g.slug === slug) ?? null;
}

/** Render markdown to HTML. Content is first-party (committed files), not user input. */
export function renderMarkdown(md: string): string {
  // Drop a leading H1: the page renders the title itself.
  const withoutH1 = md.replace(/^\s*#\s+.+\n/, '');
  const html = marked.parse(withoutH1, { async: false, gfm: true }) as string;
  return rewriteLinks(html);
}

/**
 * Make links to our own site relative (so they work on any host, incl. previews) and map the
 * marketing drafts' /blog/<slug> URLs to /guides/<slug>.
 */
export function rewriteLinks(html: string): string {
  const own = BRAND.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return html
    .replace(new RegExp(`href="${own}(/[^"]*)?"`, 'g'), (_m, p) => `href="${p || '/'}"`)
    .replace(/href="\/blog\/([^"#?]+)/g, 'href="/guides/$1')
    .replace(/href="\/guides\/deploy-mistakes"/g, 'href="/deploy-mistakes"');
}

/** The "N. Title" items under "### N." headings, with the first paragraph of each. */
export function checklistFromGuide(g: Guide): { title: string; summary: string }[] {
  const out: { title: string; summary: string }[] = [];
  const re = /^###\s+\d+\.\s+(.+)\n+([^\n#][^\n]*)/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(g.body))) out.push({ title: m[1].replace(/`/g, ''), summary: m[2].replace(/\*\*|`/g, '') });
  return out;
}

/** Drafts are always noindex; in production they are hidden unless SHOW_DRAFT_GUIDES=1. */
export function showDrafts(): boolean {
  return process.env.APP_ENV === 'development' || process.env.APP_ENV === 'test' || process.env.SHOW_DRAFT_GUIDES === '1';
}

/** Guides visible in this environment, excluding the deploy-mistakes checklist (it has its own page). */
export function visibleGuides(): Guide[] {
  return listGuides().filter((g) => g.slug !== 'deploy-mistakes' && (g.published || showDrafts()));
}
