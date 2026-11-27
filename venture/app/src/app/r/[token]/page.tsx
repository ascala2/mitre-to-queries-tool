import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { and, desc, eq, gte, ne } from 'drizzle-orm';
import { db, schema } from '@/lib/db';
import { getWorkspace, limitsFor } from '@/lib/services/workspace';
import { groupIssues, RULE_COPY } from '@/lib/diff/summarize';
import type { Rule } from '@/lib/diff/engine';
import { SeverityBadge, StatusBadge, fmtDate } from '@/components/ui';
import { BRAND } from '@/lib/brand';

export const dynamic = 'force-dynamic';
async function loadReportSite(token: string) {
  if (!token || token.length < 20) return null;
  const [site] = await db().select().from(schema.sites).where(eq(schema.sites.reportToken, token));
  if (!site) return null;
  const ws = await getWorkspace(site.workspaceId);
  if (!ws) return null;
  const limits = limitsFor(ws);
  if (!limits.clientReports) return null;
  return { site, ws, limits };
}

/** Unbranded (Agency+) reports must not mention IndexSiren anywhere, including <title>/meta. */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const r = await loadReportSite(token);
  const robots = { index: false, follow: false };
  if (!r) return { title: { absolute: 'Report not found' }, description: '', robots, openGraph: null, twitter: null, applicationName: null };
  const title = `${r.site.name} — SEO monitoring report`;
  return r.limits.unbrandedReports
    ? { title: { absolute: title }, description: `SEO monitoring summary for ${r.site.name}.`, robots, openGraph: null, twitter: null, applicationName: null }
    : { title: { absolute: `${title} · ${BRAND.name}` }, description: `SEO monitoring summary for ${r.site.name}. ${BRAND.reportFooter}.`, robots };
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ range?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const loaded = await loadReportSite(token);
  if (!loaded) notFound();
  const { site, limits } = loaded;
  const d = db();

  const days = sp.range === '7' ? 7 : 30;
  const since = new Date(Date.now() - days * 86_400_000);
  const crawls = await d
    .select()
    .from(schema.crawls)
    .where(and(eq(schema.crawls.siteId, site.id), gte(schema.crawls.createdAt, since), eq(schema.crawls.status, 'done')))
    .orderBy(desc(schema.crawls.createdAt));
  const detected = await d
    .select()
    .from(schema.issues)
    .where(and(eq(schema.issues.siteId, site.id), gte(schema.issues.createdAt, since), ne(schema.issues.severity, 'info')));
  const open = await d
    .select()
    .from(schema.issues)
    .where(and(eq(schema.issues.siteId, site.id), eq(schema.issues.status, 'open'), ne(schema.issues.severity, 'info')));
  const resolvedInPeriod = detected.filter((i) => i.status === 'resolved');
  const latest = crawls[0];
  const openGroups = groupIssues(open);
  const detectedGroups = groupIssues(detected);

  return (
    <div className="min-h-screen bg-stone-50">
      <div className="mx-auto max-w-3xl px-5 py-12">
        <p className="text-sm text-slate-500">SEO monitoring report</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">{site.name}</h1>
        <p className="text-sm text-slate-500">{site.url}</p>

        <div className="mt-6 flex gap-2 text-sm">
          {[7, 30].map((n) => (
            <Link
              key={n}
              href={`?range=${n}`}
              className={`rounded-full px-3 py-1 ${days === n ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'}`}
            >
              Last {n} days
            </Link>
          ))}
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label="Current status" value={<StatusBadge status={site.status} />} />
          <Tile label="Checks run" value={crawls.length} />
          <Tile label="Pages monitored" value={latest?.pageCount ?? 0} />
          <Tile label="Problems caught" value={detected.length} />
        </div>

        <section className="card mt-8 p-6">
          <h2 className="font-semibold">Summary</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-700" data-testid="report-summary">
            In the last {days} days the site was checked {crawls.length} time{crawls.length === 1 ? '' : 's'}
            {latest ? `, most recently ${fmtDate(latest.createdAt)}` : ''}. {detected.length === 0
              ? 'No SEO regressions were detected.'
              : `${detected.length} potential SEO problem${detected.length === 1 ? ' was' : 's were'} detected, of which ${resolvedInPeriod.length} ${resolvedInPeriod.length === 1 ? 'has' : 'have'} been resolved.`}{' '}
            {open.length ? `${open.length} ${open.length === 1 ? 'is' : 'are'} still open.` : 'Nothing is currently outstanding.'}
          </p>
        </section>

        {openGroups.length ? (
          <section className="mt-6">
            <h2 className="font-semibold">Currently open</h2>
            <ul className="mt-3 space-y-3">
              {openGroups.map((g) => (
                <li key={g.rule} className="card flex items-start gap-3 p-4">
                  <SeverityBadge severity={g.severity} />
                  <div>
                    <p className="font-medium">{g.headline}</p>
                    <p className="text-sm text-slate-600">{g.impact}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {detectedGroups.length ? (
          <section className="mt-6">
            <h2 className="font-semibold">Detected in this period</h2>
            <div className="card mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <tbody className="divide-y divide-slate-100">
                  {detectedGroups.map((g) => (
                    <tr key={g.rule}>
                      <td className="px-4 py-2">
                        <SeverityBadge severity={g.severity} />
                      </td>
                      <td className="px-4 py-2">{RULE_COPY[g.rule as Rule].label}</td>
                      <td className="px-4 py-2 text-right">{g.count}</td>
                      <td className="px-4 py-2 text-right text-slate-500">
                        {g.items.filter((i) => (i as { status?: string }).status === 'resolved').length} resolved
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <section className="mt-6">
          <h2 className="font-semibold">Check log</h2>
          <ul className="card mt-3 divide-y divide-slate-100 text-sm">
            {crawls.slice(0, 30).map((c) => (
              <li key={c.id} className="flex justify-between px-4 py-2">
                <span>{fmtDate(c.createdAt)}</span>
                <span className="text-slate-500">
                  {c.trigger === 'deploy' ? 'after deploy' : c.trigger} · {c.pageCount} pages · {c.newIssueCount} new
                </span>
              </li>
            ))}
            {crawls.length === 0 ? <li className="px-4 py-3 text-slate-500">No checks in this period.</li> : null}
          </ul>
        </section>

        {!limits.unbrandedReports ? (
          <footer className="mt-12 text-center text-xs text-slate-500" data-testid="report-branding">
            <a href={BRAND.url} className="hover:text-slate-800">
              {BRAND.reportFooter}
            </a>
          </footer>
        ) : null}
      </div>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
    </div>
  );
}
