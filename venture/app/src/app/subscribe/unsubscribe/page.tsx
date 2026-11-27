import { MarketingShell } from '@/components/marketing';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Unsubscribe', robots: { index: false, follow: false } };

export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ s?: string; t?: string; done?: string; invalid?: string }> }) {
  const sp = await searchParams;
  return (
    <MarketingShell>
      <section className="mx-auto max-w-md px-5 py-20">
        <div className="card p-6 text-center">
          {sp.done ? (
            <h1 className="text-lg font-semibold">You’re unsubscribed. No more emails from this list.</h1>
          ) : sp.invalid ? (
            <h1 className="text-lg font-semibold">That unsubscribe link isn’t valid.</h1>
          ) : (
            <form method="post" action="/api/subscribe/unsubscribe">
              <h1 className="text-lg font-semibold">Unsubscribe from checklist emails?</h1>
              <input type="hidden" name="s" value={sp.s ?? ''} />
              <input type="hidden" name="t" value={sp.t ?? ''} />
              <button className="btn btn-primary mt-5">Unsubscribe</button>
            </form>
          )}
        </div>
      </section>
    </MarketingShell>
  );
}
