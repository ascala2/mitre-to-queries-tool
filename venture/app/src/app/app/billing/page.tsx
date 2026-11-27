import { requireUser } from '@/lib/auth';
import { limitsFor } from '@/lib/services/workspace';
import { PLANS, PAID_PLANS, trialDaysLeft } from '@/lib/plans';
import { checkoutAction, portalAction } from '../actions';
import { Flash } from '@/components/ui';
import { getBilling, hasLiveSubscription } from '@/lib/billing';

export const metadata = { title: 'Billing' };

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ success?: string; canceled?: string; portal?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const ws = user.workspace;
  const limits = limitsFor(ws);
  const days = trialDaysLeft(ws);
  const live = hasLiveSubscription(ws);
  let mock = false;
  try {
    mock = getBilling().kind === 'mock';
  } catch {
    /* not configured */
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Billing</h1>
        <p className="mt-1 text-sm text-slate-600" data-testid="current-plan">
          Current plan: <strong>{limits.name}</strong>
          {days !== null ? ` — ${days} day${days === 1 ? '' : 's'} of trial left, then Free unless you choose a plan.` : ''}
          {ws.subscriptionStatus ? ` · subscription ${ws.subscriptionStatus}` : ''}
          {ws.billingInterval ? ` · billed ${ws.billingInterval}` : ''}
        </p>
      </div>
      {sp.success ? <Flash kind="success">Thanks! Your plan updates as soon as Stripe confirms the payment (usually a few seconds).</Flash> : null}
      {sp.canceled ? <Flash>Checkout canceled. Nothing was charged.</Flash> : null}
      {sp.portal === 'mock' ? <Flash>Mock billing portal: Stripe is not configured in this environment.</Flash> : null}
      {ws.subscriptionStatus === 'past_due' ? <Flash kind="error">Your last payment failed. Please update your card in the billing portal.</Flash> : null}
      {mock ? <Flash>Test environment: Stripe keys are not set, so checkout uses a mock page and no money moves.</Flash> : null}

      <div className="grid gap-4 md:grid-cols-3">
        {PAID_PLANS.map((id) => {
          const p = PLANS[id];
          const current = ws.plan === id;
          return (
            <div key={id} className={`card flex flex-col p-6 ${current ? 'ring-2 ring-emerald-600' : ''}`}>
              <h2 className="font-semibold">{p.name}</h2>
              <p className="mt-2 text-2xl font-semibold">
                ${p.priceMonthly}
                <span className="text-sm font-normal text-slate-500">/mo</span>
              </p>
              <p className="text-xs text-slate-500">or ${p.priceAnnual}/yr (2 months free)</p>
              <p className="mt-3 flex-1 text-sm text-slate-600">
                {p.sites} sites · {p.pagesPerSite.toLocaleString('en-US')} pages/site · daily{p.unbrandedReports ? ' · unbranded reports' : ''}
              </p>
              {current ? (
                <p className="mt-4 text-sm font-medium text-emerald-700">Your plan</p>
              ) : live ? (
                <form action={portalAction} className="mt-4">
                  <button className="btn btn-secondary w-full" data-testid={`change-${id}`}>
                    Switch in billing portal
                  </button>
                </form>
              ) : (
                <div className="mt-4 flex gap-2">
                  <form action={checkoutAction.bind(null, id, 'monthly')} className="flex-1">
                    <button className="btn btn-primary w-full" data-testid={`checkout-${id}-monthly`}>
                      Monthly
                    </button>
                  </form>
                  <form action={checkoutAction.bind(null, id, 'annual')} className="flex-1">
                    <button className="btn btn-secondary w-full">Annual</button>
                  </form>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {live ? (
        <p className="text-sm text-slate-600">
          You have an active subscription. Plan changes, cancellation, invoices and card updates happen in the billing portal, so you’re
          never charged twice.
        </p>
      ) : null}
      {ws.stripeCustomerId ? (
        <form action={portalAction}>
          <button className="btn btn-secondary">Manage subscription, invoices and card</button>
        </form>
      ) : null}
    </div>
  );
}
