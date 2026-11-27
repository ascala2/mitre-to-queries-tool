import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, desc, eq, ne } from 'drizzle-orm';
import { requireUser } from '@/lib/auth';
import { getSiteForWorkspace, siteOffsiteTarget } from '@/lib/services/sites';
import { crawlHistory } from '@/lib/services/crawls';
import { limitsFor } from '@/lib/services/workspace';
import { db, schema } from '@/lib/db';
import { appUrl } from '@/lib/env';
import { groupIssues, RULE_COPY } from '@/lib/diff/summarize';
import type { Rule } from '@/lib/diff/engine';
import { SeverityBadge, StatusBadge, fmtDate, timeAgo, Flash } from '@/components/ui';
import { AutoRefresh } from '@/components/AutoRefresh';
import { acceptBaselineAction, crawlNowAction, ignoreUrlAction, snoozeAction, unsnoozeAction, deleteSiteAction, rotateDeployTokenAction, rotateReportTokenAction, addRedirectTargetAction } from '../../actions';
import { SettingsForm } from './SettingsForm';
import { DeploySnippets } from './DeploySnippets';

export const metadata = { title: 'Site' };

type Issue = typeof schema.issues.$inferSelect;

function pathOf(u: string | null) {
  if (!u) return '';
  try {
    const x = new URL(u);
    return x.pathname + x.search;
  } catch {
    return u;
  }
}

export default async function SitePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ added?: string; replaced?: string; saved?: string; settingsError?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const site = await getSiteForWorkspace(id, user.workspace.id);
  if (!site) notFound();
  const limits = limitsFor(user.workspace);
  const d = db();
  const issues = await d
    .select()
    .from(schema.issues)
    .where(and(eq(schema.issues.siteId, site.id), ne(schema.issues.status, 'resolved')))
    .orderBy(desc(schema.issues.createdAt));
  const resolved = await d
    .select()
    .from(schema.issues)
    .where(and(eq(schema.issues.siteId, site.id), eq(schema.issues.status, 'resolved')))
    .orderBy(desc(schema.issues.resolvedAt))
    .limit(10);
  const history = await crawlHistory(site.id, 15);
  const crawling = history.some((c) => c.status === 'queued' || c.status === 'running');
  const open = issues.filter((i) => i.status === 'open');
  const snoozed = issues.filter((i) => i.status === 'snoozed');
  const groups = groupIssues(open);
  const deployUrl = `${appUrl()}/api/hooks/deploy/${site.id}/${site.deployToken}`;
  const reportUrl = `${appUrl()}/r/${site.reportToken}`;
  const byId = new Map(open.map((i) => [i.id, i]));
  const offsite = await siteOffsiteTarget(site);
  const offsiteHost = offsite ? new URL(offsite).host : null;

  return (
    <div className="min-w-0 space-y-8 overflow-x-clip">
      {crawling ? <AutoRefresh seconds={2} /> : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/app" className="text-sm text-slate-500 hover:text-slate-800">
            ← Sites
          </Link>
          <h1 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight break-all">
            {site.name} <StatusBadge status={site.status} />
          </h1>
          <a href={site.url} className="break-all text-sm text-slate-600 hover:underline" rel="noreferrer noopener" target="_blank">
            {site.url}
          </a>
          <p className="mt-1 text-xs text-slate-500">
            Last check {timeAgo(site.lastCrawlAt)} · {limits.frequency === 'daily' ? 'Daily' : 'Weekly'} schedule · up to{' '}
            {limits.pagesPerSite.toLocaleString('en-US')} pages
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <form action={async () => { 'use server'; await crawlNowAction(site.id); }}>
            <button className="btn btn-secondary" disabled={crawling} data-testid="crawl-now">
              {crawling ? 'Checking…' : 'Run check now'}
            </button>
          </form>
          <form action={acceptBaselineAction.bind(null, site.id)}>
            <button className="btn btn-secondary" disabled={!site.baselineCrawlId} title="Use the latest check as the new baseline and close open issues">
              Accept current as baseline
            </button>
          </form>
          <Link href={`/app/sites/${site.id}/pages`} className="btn btn-secondary">
            Page explorer
          </Link>
        </div>
      </div>

      {offsite ? (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" data-testid="offsite-banner" role="status">
          <p className="font-medium">This site redirects to {offsiteHost}. We’re monitoring the redirect only.</p>
          <p className="mt-1">
            {site.url} sends visitors to a different domain, so we can’t check its pages from here. To monitor the pages people actually
            land on, add {offsiteHost} as its own site.
          </p>
          <form action={addRedirectTargetAction.bind(null, site.id)} className="mt-3">
            <button className="btn btn-primary btn-sm" data-testid="add-redirect-target">
              Add {offsiteHost} instead
            </button>
            <span className="ml-3 text-xs text-amber-800">
              Replaces this site. Keeps its name, alert settings, deploy-hook URL and client-report link; check history starts fresh.
            </span>
          </form>
        </div>
      ) : null}
      {sp.replaced ? (
        <div data-testid="replaced-notice">
          <Flash kind="success">
            Replaced the redirecting site with {site.host}. Your deploy-hook URL and client-report link are
            unchanged (shown below), so CI and clients don’t need updating. Check history starts fresh with the baseline running now.
          </Flash>
        </div>
      ) : null}
      {sp.added && !sp.replaced ? <Flash kind="success">Site added. We’re taking the baseline now; this page updates when it’s done.</Flash> : null}
      {crawling ? (
        <Flash>
          {site.baselineCrawlId ? 'A check is running…' : 'Taking the baseline crawl…'} Pages are fetched at up to 2 per second.
        </Flash>
      ) : null}

      {/* Issues */}
      <section>
        <h2 className="text-lg font-semibold">Open issues</h2>
        {!site.baselineCrawlId ? (
          <p className="mt-2 text-sm text-slate-600">Issues appear after the second check, compared with the baseline.</p>
        ) : groups.length === 0 ? (
          <div className="card mt-3 p-6 text-sm text-slate-600">No open issues. Everything matches the baseline (apart from anything snoozed or ignored).</div>
        ) : (
          <div className="mt-3 space-y-4" data-testid="issue-groups">
            {(['critical', 'warning', 'info'] as const).map((sev) => {
              const gs = groups.filter((g) => g.severity === sev);
              if (!gs.length) return null;
              const body = gs.map((g) => (
                <div key={g.rule} className="card" data-rule={g.rule}>
                  <div className="flex items-start gap-3 border-b border-slate-100 p-4">
                    <SeverityBadge severity={g.severity} />
                    <div>
                      <p className="font-medium">{g.headline}</p>
                      <p className="text-sm text-slate-600">{g.impact}</p>
                    </div>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {g.items.slice(0, 50).map((it) => {
                      const issue = byId.get((it as Issue).id)!;
                      return (
                        <li key={issue.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                          <div className="min-w-0">
                            <div className="truncate font-mono text-xs text-slate-800">{issue.url ? pathOf(issue.url) : 'Site-wide'}</div>
                            {issue.before || issue.after ? (
                              <div className="mt-0.5 truncate text-xs text-slate-500">
                                {issue.before ? <span className="line-through decoration-slate-400">{issue.before.slice(0, 80)}</span> : null}
                                {issue.before && issue.after ? ' → ' : ''}
                                {issue.after ? <span className="text-slate-700">{issue.after.slice(0, 100)}</span> : null}
                              </div>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 gap-1">
                            <form action={snoozeAction.bind(null, site.id, issue.id, 7)}>
                              <button className="btn btn-ghost btn-sm">Snooze 7d</button>
                            </form>
                            {issue.url ? (
                              <form action={ignoreUrlAction.bind(null, site.id, pathOf(issue.url))}>
                                <button className="btn btn-ghost btn-sm" title="Add this path to the ignore list">
                                  Ignore URL
                                </button>
                              </form>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                    {g.items.length > 50 ? <li className="px-4 py-2 text-xs text-slate-500">…and {g.items.length - 50} more</li> : null}
                  </ul>
                </div>
              ));
              return sev === 'info' ? (
                <details key={sev} className="group">
                  <summary className="cursor-pointer text-sm text-slate-600">
                    {gs.reduce((a, g) => a + g.count, 0)} informational changes (titles edited, new pages, content updates)
                  </summary>
                  <div className="mt-3 space-y-4">{body}</div>
                </details>
              ) : (
                <div key={sev} className="space-y-4">
                  {body}
                </div>
              );
            })}
          </div>
        )}
        {snoozed.length ? (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-slate-600">{snoozed.length} snoozed</summary>
            <ul className="card mt-2 divide-y divide-slate-100">
              {snoozed.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                  <span>
                    <SeverityBadge severity={i.severity} /> <span className="ml-2">{RULE_COPY[i.rule as Rule]?.label}</span>{' '}
                    <span className="font-mono text-xs text-slate-500">{pathOf(i.url)}</span>
                  </span>
                  <span className="flex items-center gap-2 text-xs text-slate-500">
                    until {fmtDate(i.snoozedUntil)}
                    <form action={unsnoozeAction.bind(null, site.id, i.id)}>
                      <button className="btn btn-ghost btn-sm">Unsnooze</button>
                    </form>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {resolved.length ? (
          <details className="mt-2">
            <summary className="cursor-pointer text-sm text-slate-600">Recently resolved</summary>
            <ul className="card mt-2 divide-y divide-slate-100">
              {resolved.map((i) => (
                <li key={i.id} className="flex items-center justify-between px-4 py-2 text-sm">
                  <span>
                    {RULE_COPY[i.rule as Rule]?.label} <span className="font-mono text-xs text-slate-500">{pathOf(i.url)}</span>
                  </span>
                  <span className="text-xs text-slate-500">{fmtDate(i.resolvedAt)}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      {/* History */}
      <section>
        <h2 className="text-lg font-semibold">Check history</h2>
        <div className="card mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Started</th>
                <th className="px-4 py-2 font-medium">Trigger</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Pages</th>
                <th className="px-4 py-2 font-medium">New issues</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-2">{fmtDate(c.createdAt)}</td>
                  <td className="px-4 py-2 capitalize">{c.trigger}</td>
                  <td className="px-4 py-2">
                    {c.status}
                    {c.id === site.baselineCrawlId ? <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs">baseline</span> : null}
                    {c.error ? <div className="text-xs text-red-700">{c.error}</div> : null}
                    {c.notes.length ? <div className="text-xs text-slate-500">{c.notes.join('; ')}</div> : null}
                  </td>
                  <td className="px-4 py-2">{c.pageCount}</td>
                  <td className="px-4 py-2">{c.newIssueCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Deploy hook */}
      <section>
        <h2 className="text-lg font-semibold">Deploy webhook</h2>
        <p className="mt-1 text-sm text-slate-600">
          POST to this secret URL after each deploy to trigger a check.{' '}
          {limits.deployCrawlsPerDay === 1 ? 'Your plan allows 1 deploy-triggered check per day.' : `Up to ${limits.deployCrawlsPerDay} per day.`} Treat it like a password.
        </p>
        <DeploySnippets url={deployUrl} />
        <form action={rotateDeployTokenAction.bind(null, site.id)} className="mt-2">
          <button className="btn btn-ghost btn-sm">Regenerate secret URL</button>
        </form>
      </section>

      {/* Client report */}
      <section>
        <h2 className="text-lg font-semibold">Client report</h2>
        {limits.clientReports ? (
          <div className="card mt-3 flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <div className="min-w-0">
              <p className="text-slate-600">A read-only summary of the last 7 and 30 days that you can send to your client.</p>
              <code className="mt-1 block truncate text-xs text-slate-800" data-testid="report-url">
                {reportUrl}
              </code>
            </div>
            <div className="flex gap-2">
              <a className="btn btn-secondary" href={reportUrl} target="_blank" rel="noreferrer">
                Open report
              </a>
              <form action={rotateReportTokenAction.bind(null, site.id)}>
                <button className="btn btn-ghost" data-testid="rotate-report" title="Create a new link; the old link stops working">
                  Rotate link
                </button>
              </form>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-sm text-slate-600">
            Client report pages are included from the Freelancer plan. <Link href="/app/billing" className="underline">Upgrade</Link>
          </p>
        )}
      </section>

      {/* Settings */}
      <section>
        <h2 className="text-lg font-semibold">Settings & alerts</h2>
        <SettingsForm
          siteId={site.id}
          slackAllowed={limits.slack}
          saved={sp.saved === '1'}
          error={sp.settingsError ? String(sp.settingsError).slice(0, 300) : undefined}
          initial={{
            name: site.name,
            sitemapUrl: site.sitemapUrl ?? '',
            slackWebhookUrl: site.slackWebhookUrl ?? '',
            alertMinSeverity: site.alertMinSeverity,
            alertEmail: site.alertEmail,
            ignorePatterns: site.ignorePatterns.join('\n'),
          }}
        />
      </section>

      <section className="border-t border-slate-200 pt-6">
        <form action={deleteSiteAction.bind(null, site.id)}>
          <button className="btn btn-ghost btn-sm text-red-700">Delete site and its history</button>
        </form>
      </section>
    </div>
  );
}
