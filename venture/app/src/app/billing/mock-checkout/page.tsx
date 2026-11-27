import { notFound } from 'next/navigation';
import Link from 'next/link';
import { isDevLike } from '@/lib/env';
import { Logo } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Mock checkout', robots: { index: false } };

/** Dev/test only: stands in for Stripe Checkout when no Stripe key is configured. */
export default async function MockCheckout({ searchParams }: { searchParams: Promise<{ session?: string; plan?: string; interval?: string }> }) {
  if (!isDevLike()) notFound();
  const sp = await searchParams;
  return (
    <div className="flex min-h-screen items-center justify-center px-5">
      <div className="card w-full max-w-md p-6">
        <Logo />
        <h1 className="mt-6 text-lg font-semibold">Mock checkout</h1>
        <p className="mt-2 text-sm text-slate-600">
          Stripe isn’t configured in this environment, so this page stands in for Stripe Checkout. In tests, a signed fixture webhook (
          <code>checkout.session.completed</code>) completes the upgrade.
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-2 text-sm" data-testid="mock-checkout">
          <dt className="text-slate-500">Session</dt>
          <dd className="truncate font-mono text-xs">{sp.session}</dd>
          <dt className="text-slate-500">Plan</dt>
          <dd>{sp.plan}</dd>
          <dt className="text-slate-500">Interval</dt>
          <dd>{sp.interval}</dd>
        </dl>
        <Link href="/app/billing?success=1" className="btn btn-primary mt-6 w-full">
          Return to app
        </Link>
      </div>
    </div>
  );
}
