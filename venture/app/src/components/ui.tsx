import Link from 'next/link';
import { BRAND } from '@/lib/brand';

export function Logo({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2 font-semibold tracking-tight text-slate-900">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#0f172a" />
        <path d="M7 15.5a5 5 0 0 1 10 0" stroke="#fb923c" strokeWidth="2" fill="none" strokeLinecap="round" />
        <circle cx="12" cy="15.5" r="1.6" fill="#fb923c" />
        <path d="M12 6.5v2.5M7.2 8.6l1.4 1.6M16.8 8.6l-1.4 1.6" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      {BRAND.name}
    </Link>
  );
}

const SEV_STYLE: Record<string, string> = {
  critical: 'bg-red-50 text-red-700 ring-red-600/20',
  warning: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  info: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  ok: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  pending: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  error: 'bg-slate-100 text-slate-700 ring-slate-500/20',
};

export function SeverityBadge({ severity, children }: { severity: string; children?: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${SEV_STYLE[severity] ?? SEV_STYLE.pending}`}
    >
      {children ?? severity.toUpperCase()}
    </span>
  );
}

const STATUS_LABEL: Record<string, string> = {
  ok: 'OK',
  warning: 'Warnings',
  critical: 'Critical',
  pending: 'First crawl pending',
  error: 'Crawl failed',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <SeverityBadge severity={status}>
      <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-current" />
      <span data-testid="status-badge">{STATUS_LABEL[status] ?? status}</span>
    </SeverityBadge>
  );
}

export function timeAgo(d: Date | string | null | undefined): string {
  if (!d) return 'never';
  const t = typeof d === 'string' ? new Date(d) : d;
  const s = Math.round((Date.now() - t.getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return '—';
  const t = typeof d === 'string' ? new Date(d) : d;
  return t.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function Flash({ kind = 'info', children }: { kind?: 'info' | 'error' | 'success'; children: React.ReactNode }) {
  const s =
    kind === 'error'
      ? 'border-red-200 bg-red-50 text-red-800'
      : kind === 'success'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
        : 'border-slate-200 bg-slate-50 text-slate-700';
  return (
    <div className={`rounded-md border px-4 py-3 text-sm ${s}`} role={kind === 'error' ? 'alert' : undefined}>
      {children}
    </div>
  );
}
