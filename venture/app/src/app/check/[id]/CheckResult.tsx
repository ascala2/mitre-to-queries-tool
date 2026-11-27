'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { AuditResult } from '@/lib/diff/audit';
import { SeverityBadge } from '@/components/ui';
import { BRAND } from '@/lib/brand';

interface CheckRow {
  id: string;
  url: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  result: AuditResult | null;
  error: string | null;
}

export function CheckResult({ initial }: { initial: CheckRow }) {
  const [row, setRow] = useState<CheckRow>(initial);

  useEffect(() => {
    if (row.status === 'done' || row.status === 'failed') return;
    const t = setTimeout(async () => {
      const r = await fetch(`/api/instant-check/${row.id}`, { cache: 'no-store' });
      if (r.ok) setRow(await r.json());
    }, 1500);
    return () => clearTimeout(t);
  }, [row]);

  if (row.status === 'queued' || row.status === 'running') {
    return (
      <div className="card p-10 text-center" aria-live="polite">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="mt-4 font-medium">Checking {row.url}</p>
        <p className="mt-1 text-sm text-slate-500">Reading robots.txt, the sitemap and up to 25 pages at a polite pace. Usually under a minute.</p>
      </div>
    );
  }
  if (row.status === 'failed' || !row.result) {
    return (
      <div className="card p-8">
        <p className="font-medium">We couldn’t complete the check.</p>
        <p className="mt-1 text-sm text-slate-600">{row.error ?? 'Unknown error'}</p>
      </div>
    );
  }
  const r = row.result;
  const crit = r.findings.filter((f) => f.severity === 'critical').length;
  const warn = r.findings.filter((f) => f.severity === 'warning').length;
  return (
    <div className="space-y-6" data-testid="check-result">
      <div className="card p-6">
        <p className="text-sm text-slate-500">Results for</p>
        <p className="text-lg font-semibold break-all">{r.url}</p>
        <div className="mt-4 flex flex-wrap gap-6 text-sm">
          <Stat label="Pages checked" value={r.pagesChecked} />
          <Stat label="Critical" value={crit} tone={crit ? 'text-red-700' : undefined} />
          <Stat label="Warnings" value={warn} tone={warn ? 'text-amber-700' : undefined} />
          <Stat label="Sitemap" value={r.sitemapFound ? 'found' : 'not found'} />
        </div>
      </div>

      {r.findings.length === 0 ? (
        <div className="card p-6">
          <p className="font-medium text-emerald-700">No problems found on the pages we checked.</p>
          <p className="mt-1 text-sm text-slate-600">That’s today. The risk is the next deploy, which is what monitoring is for.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {r.findings.map((f) => (
            <li key={f.rule} className="card p-5">
              <div className="flex items-start gap-3">
                <SeverityBadge severity={f.severity} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{f.title}</p>
                  <p className="mt-1 text-sm text-slate-600">{f.detail}</p>
                  {f.urls.length ? (
                    <details className="mt-2 text-sm">
                      <summary className="cursor-pointer text-slate-500">
                        {f.urls.length} URL{f.urls.length === 1 ? '' : 's'}
                      </summary>
                      <ul className="mt-2 space-y-1 font-mono text-xs text-slate-600">
                        {f.urls.slice(0, 25).map((u) => (
                          <li key={u} className="break-all">
                            {u}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="rounded-lg bg-slate-900 p-6 text-white">
        <p className="text-lg font-semibold">This was one check, today.</p>
        <p className="mt-1 text-slate-300">
          {BRAND.name} re-checks the whole site after every deploy and on a schedule, and emails you only when something changes for the
          worse. 14-day Agency trial, no card.
        </p>
        <Link href="/login" className="btn mt-4 bg-white text-slate-900 hover:bg-slate-100">
          Monitor this site
        </Link>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  return (
    <div>
      <div className="text-slate-500">{label}</div>
      <div className={`text-xl font-semibold ${tone ?? ''}`}>{value}</div>
    </div>
  );
}
