/**
 * Copy guide content from venture/marketing into app/content/guides so the app (and its Docker
 * build context) is self-contained. Runs before `next build`; tolerates a missing source dir and
 * then keeps the committed copies.
 *
 * Sources:
 *  - venture/marketing/content/*.md          (front matter: title, description, slug, status)
 *  - venture/marketing/drafts/h-blog-noindex-after-deploy.md (draft article; header block is
 *    converted to front matter and the article body is everything after the first "---" line)
 * Anything not explicitly `status: published` is rendered as a draft (noindex, not in sitemap).
 */
import fs from 'node:fs';
import path from 'node:path';

const APP = path.resolve(import.meta.dirname, '..');
const MARKETING = path.resolve(APP, '../marketing');
const OUT = path.join(APP, 'content/guides');
const DRAFTS = ['h-blog-noindex-after-deploy.md'];

function fromDraft(raw: string, file: string): string | null {
  const pick = (label: string) => raw.match(new RegExp(`\\*\\*${label}:\\*\\*\\s*(.+)`))?.[1]?.trim().replace(/^`|`$/g, '') ?? null;
  const title = pick('SEO title');
  const description = pick('Meta description');
  const slugRaw = pick('Slug');
  const sep = raw.search(/^---\s*$/m);
  if (!title || sep < 0) return null;
  const body = raw.slice(sep).replace(/^---\s*\n/, '');
  const slug = (slugRaw ?? file.replace(/\.md$/, '')).split('/').filter(Boolean).pop()!;
  const fm = ['---', `title: ${JSON.stringify(title)}`, `description: ${JSON.stringify(description ?? '')}`, `slug: ${slug}`, 'status: draft', `source: drafts/${file}`, '---', ''];
  return fm.join('\n') + body.trimStart();
}

function main() {
  if (!fs.existsSync(MARKETING)) {
    console.log('[sync-content] no venture/marketing directory; keeping committed content');
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  let n = 0;
  const contentDir = path.join(MARKETING, 'content');
  if (fs.existsSync(contentDir)) {
    for (const f of fs.readdirSync(contentDir).filter((x) => x.endsWith('.md'))) {
      fs.copyFileSync(path.join(contentDir, f), path.join(OUT, f));
      n++;
    }
  }
  for (const f of DRAFTS) {
    const src = path.join(MARKETING, 'drafts', f);
    if (!fs.existsSync(src)) continue;
    const converted = fromDraft(fs.readFileSync(src, 'utf8'), f);
    if (converted) {
      fs.writeFileSync(path.join(OUT, f), converted);
      n++;
    }
  }
  console.log(`[sync-content] ${n} guide file(s) in content/guides`);
}

main();
