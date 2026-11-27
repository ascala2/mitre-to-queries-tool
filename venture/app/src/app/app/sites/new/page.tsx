import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { siteCount } from '@/lib/services/sites';
import { limitsFor } from '@/lib/services/workspace';
import { Flash } from '@/components/ui';
import { AddSiteForm } from './AddSiteForm';
import { BRAND } from '@/lib/brand';

export const metadata = { title: 'Add site' };

export default async function NewSitePage({ searchParams }: { searchParams: Promise<{ welcome?: string; error?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const limits = limitsFor(user.workspace);
  const n = await siteCount(user.workspace.id);
  const full = n >= limits.sites;
  return (
    <div className="mx-auto max-w-xl">
      {sp.welcome ? (
        <div className="mb-6">
          <Flash kind="success">
            Welcome to {BRAND.name}. Your 14-day Agency trial has started: up to 25 sites, daily checks, Slack and client reports.
          </Flash>
        </div>
      ) : null}
      <h1 className="text-2xl font-semibold tracking-tight">Add a site</h1>
      <p className="mb-6 mt-1 text-sm text-slate-600">
        The first crawl becomes the baseline. Later crawls are compared with it, and you’ll hear about changes that matter.
      </p>
      {full ? (
        <Flash kind="error">
          Your {limits.name} plan includes {limits.sites} site{limits.sites === 1 ? '' : 's'}.{' '}
          <Link href="/app/billing" className="underline">
            Upgrade
          </Link>{' '}
          to add more.
        </Flash>
      ) : (
        <AddSiteForm error={sp.error ? String(sp.error).slice(0, 300) : undefined} />
      )}
    </div>
  );
}
