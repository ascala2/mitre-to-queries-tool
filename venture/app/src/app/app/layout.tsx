import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { Logo } from '@/components/ui';
import { limitsFor } from '@/lib/services/workspace';
import { trialDaysLeft } from '@/lib/plans';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false } };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const limits = limitsFor(user.workspace);
  const days = trialDaysLeft(user.workspace);
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3">
          <div className="flex items-center gap-6">
            <Logo href="/app" />
            <nav className="flex gap-1 text-sm">
              <Link href="/app" className="btn btn-ghost btn-sm">
                Sites
              </Link>
              <Link href="/app/billing" className="btn btn-ghost btn-sm">
                Billing
              </Link>
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <Link href="/app/billing" className="hidden rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 sm:inline" data-testid="plan-pill">
              {limits.name}
              {days !== null ? ` · ${days} day${days === 1 ? '' : 's'} left` : ''}
            </Link>
            <span className="hidden text-slate-500 md:inline">{user.email}</span>
            <form action="/api/auth/logout" method="post">
              <button className="btn btn-ghost btn-sm">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
    </div>
  );
}
