import Link from 'next/link';
import { notFound } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { requireUser } from '@/lib/auth';
import { getSiteForWorkspace } from '@/lib/services/sites';
import { latestDoneCrawl } from '@/lib/services/crawls';
import { db, schema } from '@/lib/db';
import { hasNoindex } from '@/lib/crawler/extract';
import { fmtDate } from '@/components/ui';

export const metadata = { title: 'Page explorer' };

const FILTERS: Record<string, string> = { all: 'All', errors: '4xx/5xx', redirects: 'Redirects', noindex: 'Noindex', 'no-title': 'Missing title' };

export default async function PagesExplorer({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; f?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const site = await getSiteForWorkspace(id, user.workspace.id);
  if (!site) notFound();
  const crawl = await latestDoneCrawl(site.id);
  let rows = crawl ? await db().select().from(schema.pages).where(eq(schema.pages.crawlId, crawl.id)) : [];
  const q = (sp.q ?? '').toLowerCase();
  const f = sp.f && FILTERS[sp.f] ? sp.f : 'all';
  rows = rows
    .filter((p) => !q || p.url.toLowerCase().includes(q) || (p.title ?? '').toLowerCase().includes(q))
    .filter((p) => {
      if (f === 'errors') return p.status >= 400 || p.status === 0;
      if (f === 'redirects') return p.redirectChain.length > 0;
      if (f === 'noindex') return hasNoindex(p.metaRobots) || hasNoindex(p.xRobotsTag);
      if (f === 'no-title') return p.status === 200 && !p.title;
      return true;
    })
    .sort((a, b) => a.url.localeCompare(b.url));

  return (
    <div>
      <Link href={`/app/sites/${site.id}`} className="text-sm text-slate-500 hover:text-slate-800">
        ← {site.name}
      </Link>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">Page explorer</h1>
      <p className="mt-1 text-sm text-slate-600">
        {crawl ? `From the check at ${fmtDate(crawl.createdAt)} · ${crawl.pageCount} pages` : 'No completed check yet.'}
        {crawl ? ` · robots.txt ${crawl.robotsStatus ?? '—'} · sitemap ${crawl.sitemapFound ? `${crawl.sitemapUrlCount} URLs` : 'not found'}` : ''}
      </p>
      <form className="mt-4 flex flex-wrap gap-2">
        <input name="q" aria-label="Filter by URL or title" defaultValue={sp.q} placeholder="Filter by URL or title" className="input max-w-xs" />
        <select name="f" aria-label="Page filter" defaultValue={f} className="input max-w-[180px]">
          {Object.entries(FILTERS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button className="btn btn-secondary">Apply</button>
      </form>
      <div className="card mt-4 overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2 font-medium">URL</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Title</th>
              <th className="px-3 py-2 font-medium">H1</th>
              <th className="px-3 py-2 font-medium">Canonical</th>
              <th className="px-3 py-2 font-medium">Robots</th>
              <th className="px-3 py-2 font-medium">JSON-LD</th>
              <th className="px-3 py-2 font-medium">Links</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.slice(0, 1000).map((p) => {
              const path = new URL(p.url).pathname + new URL(p.url).search;
              const selfCanon = p.canonical && (p.canonical === p.finalUrl || p.canonical === p.url);
              return (
                <tr key={p.id} className="align-top">
                  <td className="max-w-[220px] truncate px-3 py-2 font-mono" title={p.url}>
                    {path}
                  </td>
                  <td className={`px-3 py-2 ${p.status >= 400 || p.status === 0 ? 'font-semibold text-red-700' : ''}`}>
                    {p.status === -1 ? 'robots-blocked' : p.status || 'error'}
                    {p.redirectChain.length ? <div className="text-slate-500">→ {p.finalUrl}</div> : null}
                  </td>
                  <td className="max-w-[220px] truncate px-3 py-2" title={p.title ?? ''}>
                    {p.title ?? <span className="text-slate-500">—</span>}
                  </td>
                  <td className="max-w-[160px] truncate px-3 py-2">{p.h1 ?? <span className="text-slate-500">—</span>}</td>
                  <td className="max-w-[200px] truncate px-3 py-2 font-mono" title={p.canonical ?? ''}>
                    {p.canonical ? (selfCanon ? 'self' : p.canonical) : <span className="text-slate-500">—</span>}
                  </td>
                  <td className="px-3 py-2">{[p.metaRobots, p.xRobotsTag ? `X-Robots: ${p.xRobotsTag}` : null].filter(Boolean).join('; ') || '—'}</td>
                  <td className="px-3 py-2">{p.jsonld && p.jsonld.count ? `${p.jsonld.validCount}/${p.jsonld.count} ${p.jsonld.types.join(', ')}` : '—'}</td>
                  <td className="px-3 py-2">{p.internalLinkCount}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="p-4 text-sm text-slate-500">No pages match.</p> : null}
      </div>
    </div>
  );
}
