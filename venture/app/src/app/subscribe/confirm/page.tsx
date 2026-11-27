import Link from 'next/link';
import { MarketingShell } from '@/components/marketing';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Confirm your email', robots: { index: false, follow: false } };

/** Double opt-in confirmation. The POST button stops link scanners from confirming on GET. */
export default async function ConfirmSubscribe({ searchParams }: { searchParams: Promise<{ token?: string; done?: string; invalid?: string }> }) {
  const sp = await searchParams;
  return (
    <MarketingShell>
      <section className="mx-auto max-w-md px-5 py-20">
        <div className="card p-6 text-center" data-testid="subscribe-confirm">
          {sp.done ? (
            <>
              <h1 className="text-lg font-semibold">You’re subscribed</h1>
              <p className="mt-2 text-sm text-slate-600">Thanks for confirming. Here’s the checklist, plus a free check you can run on any site right now.</p>
              <div className="mt-5 flex justify-center gap-2">
                <Link href="/deploy-mistakes" className="btn btn-secondary">
                  Open the checklist
                </Link>
                <Link href="/#check" className="btn btn-primary">
                  Run a free check
                </Link>
              </div>
            </>
          ) : sp.invalid ? (
            <>
              <h1 className="text-lg font-semibold">That link has expired or was already used</h1>
              <p className="mt-2 text-sm text-slate-600">
                Sign up again on the <Link href="/deploy-mistakes" className="underline">checklist page</Link>.
              </p>
            </>
          ) : (
            <form method="post" action="/api/subscribe/confirm">
              <h1 className="text-lg font-semibold">Confirm your email</h1>
              <p className="mt-2 text-sm text-slate-600">One click and you’re in. You can unsubscribe from any email.</p>
              <input type="hidden" name="token" value={sp.token ?? ''} />
              <button className="btn btn-primary mt-5">Confirm subscription</button>
            </form>
          )}
        </div>
      </section>
    </MarketingShell>
  );
}
