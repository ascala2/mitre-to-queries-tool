import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { listSites } from '@/lib/services/sites';
import { limitsFor } from '@/lib/services/workspace';
import { activeSiteIds } from '@/lib/plans';
import { StatusBadge, timeAgo } from '@/components/ui';
import { AutoRefresh } from '@/components/AutoRefresh';

export const metadata = { title: 'Sites' };

export default async function Dashboard() {
  const user = await requireUser();
  const limits = limitsFor(user.workspace);
  const sites = await listSites(user.workspace.id);
  const active = activeSiteIds(sites, limits);
  const totals = sites.reduce(
    (a, s) => ({ critical: a.critical + (s.issueCounts.critical ?? 0), warning: a.warning + (s.issueCounts.warning ?? 0) }),
    { critical: 0, warning: 0 },
  );
  const anyCrawling = sites.some((s) => s.crawling);
  const sorted = [...sites].sort((a, b) => rank(b.status) - rank(a.status) || a.name.localeCompare(b.name));

  return (
    <div>
      {anyCrawling ? <AutoRefresh seconds={3} /> : null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{limits.multiClientDashboard ? 'All client sites' : 'Sites'}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {sites.length} of {limits.sites} site{limits.sites === 1 ? '' : 's'} on {limits.name}
            {limits.frequency === 'daily' ? ' · checked daily' : ' · checked weekly'}
          </p>
        </div>
        <Link href="/app/sites/new" className="btn btn-primary">
          Add site
        </Link>
      </div>

      {limits.multiClientDashboard && sites.length > 0 ? (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label="Sites monitored" value={sites.length} />
          <Tile label="Sites with critical issues" value={sites.filter((s) => s.status === 'critical').length} tone="text-red-700" />
          <Tile label="Open critical issues" value={totals.critical} tone="text-red-700" />
          <Tile label="Open warnings" value={totals.warning} tone="text-amber-700" />
        </div>
      ) : null}

      {sites.length === 0 ? (
        <div className="card mt-8 p-10 text-center">
          <p className="font-medium">No sites yet</p>
          <p className="mt-1 text-sm text-slate-600">Add a client site to take its first baseline.</p>
          <Link href="/app/sites/new" className="btn btn-primary mt-4">
            Add your first site
          </Link>
        </div>
      ) : (
        <div className="card mt-6 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm" data-testid="sites-table">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Site</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Critical</th>
                <th className="px-4 py-3 font-medium">Warnings</th>
                <th className="px-4 py-3 font-medium">Last check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sorted.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <Link href={`/app/sites/${s.id}`} className="font-medium text-slate-900 hover:underline">
                      {s.name}
                    </Link>
                    <div className="text-xs text-slate-500">{s.url}</div>
                  </td>
                  <td className="px-4 py-3">
                    {!active.has(s.id) ? (
                      <span className="text-xs text-slate-500">Paused (over plan limit)</span>
                    ) : s.crawling && s.status === 'pending' ? (
                      <span className="text-xs text-slate-500">Taking baseline…</span>
                    ) : (
                      <StatusBadge status={s.status} />
                    )}
                    {s.offsiteTarget ? (
                      <span className="mt-1 block text-xs font-medium text-amber-800" data-testid="offsite-badge">
                        Redirects to {new URL(s.offsiteTarget).host}
                      </span>
                    ) : null}
                  </td>
                  <td className={`px-4 py-3 ${s.issueCounts.critical ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{s.issueCounts.critical ?? 0}</td>
                  <td className={`px-4 py-3 ${s.issueCounts.warning ? 'font-semibold text-amber-700' : 'text-slate-500'}`}>{s.issueCounts.warning ?? 0}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {s.crawling ? 'checking now…' : timeAgo(s.lastCrawlAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function rank(s: string) {
  return { critical: 4, warning: 3, error: 2, pending: 1, ok: 0 }[s] ?? 0;
}

function Tile({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${value ? (tone ?? '') : ''}`}>{value}</div>
    </div>
  );
}
