/**
 * Billing: small wrapper around Stripe Checkout / Billing Portal / webhooks.
 * Without STRIPE_SECRET_KEY (dev/test), a MockBilling provider is used.
 */
import Stripe from 'stripe';
import { appUrl, isDevLike } from '../env';
import { isPaidPlan, type Interval, type PaidPlanId, type PlanId } from '../plans';

export interface CheckoutParams {
  workspaceId: string;
  email: string;
  plan: PaidPlanId;
  interval: Interval;
  customerId?: string | null;
}

export interface BillingProvider {
  kind: 'stripe' | 'mock';
  createCheckout(p: CheckoutParams): Promise<{ id: string; url: string }>;
  createPortal(customerId: string): Promise<{ url: string }>;
}

const PRICE_ENV: Record<PaidPlanId, Record<Interval, string>> = {
  freelancer: { monthly: 'STRIPE_PRICE_FREELANCER_MONTHLY', annual: 'STRIPE_PRICE_FREELANCER_ANNUAL' },
  agency: { monthly: 'STRIPE_PRICE_AGENCY_MONTHLY', annual: 'STRIPE_PRICE_AGENCY_ANNUAL' },
  studio: { monthly: 'STRIPE_PRICE_STUDIO_MONTHLY', annual: 'STRIPE_PRICE_STUDIO_ANNUAL' },
};

export function priceIdFor(plan: PaidPlanId, interval: Interval): string | null {
  return process.env[PRICE_ENV[plan][interval]] || null;
}

export function planFromPriceId(priceId: string | null | undefined): { plan: PaidPlanId; interval: Interval } | null {
  if (!priceId) return null;
  for (const plan of Object.keys(PRICE_ENV) as PaidPlanId[]) {
    for (const interval of ['monthly', 'annual'] as Interval[]) {
      if (process.env[PRICE_ENV[plan][interval]] === priceId) return { plan, interval };
    }
  }
  return null;
}

function stripeClient(key: string): Stripe {
  const base = process.env.STRIPE_API_BASE;
  if (base) {
    const u = new URL(base);
    return new Stripe(key, {
      host: u.hostname,
      port: Number(u.port || (u.protocol === 'https:' ? 443 : 80)),
      protocol: u.protocol.replace(':', '') as 'http' | 'https',
    });
  }
  return new Stripe(key);
}

export class StripeBilling implements BillingProvider {
  kind = 'stripe' as const;
  private stripe: Stripe;
  constructor(key: string) {
    this.stripe = stripeClient(key);
  }
  async createCheckout(p: CheckoutParams) {
    const price = priceIdFor(p.plan, p.interval);
    if (!price) throw new Error(`Missing Stripe price ID env for ${p.plan}/${p.interval}`);
    const metadata = { workspace_id: p.workspaceId, plan: p.plan, interval: p.interval };
    const session = await this.stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price, quantity: 1 }],
      client_reference_id: p.workspaceId,
      ...(p.customerId ? { customer: p.customerId } : { customer_email: p.email }),
      success_url: `${appUrl()}/app/billing?success=1`,
      cancel_url: `${appUrl()}/app/billing?canceled=1`,
      allow_promotion_codes: true,
      metadata,
      subscription_data: { metadata },
    });
    return { id: session.id, url: session.url ?? `${appUrl()}/app/billing` };
  }
  async createPortal(customerId: string) {
    const s = await this.stripe.billingPortal.sessions.create({ customer: customerId, return_url: `${appUrl()}/app/billing` });
    return { url: s.url };
  }
}

/** Dev/test only. Sends the user to a local page explaining checkout is mocked. */
export class MockBilling implements BillingProvider {
  kind = 'mock' as const;
  async createCheckout(p: CheckoutParams) {
    const id = `cs_mock_${p.workspaceId.slice(0, 8)}_${Date.now()}`;
    const q = new URLSearchParams({ session: id, plan: p.plan, interval: p.interval });
    return { id, url: `${appUrl()}/billing/mock-checkout?${q}` };
  }
  async createPortal() {
    return { url: `${appUrl()}/app/billing?portal=mock` };
  }
}

export function getBilling(): BillingProvider {
  const key = process.env.STRIPE_SECRET_KEY;
  if (key) return new StripeBilling(key);
  if (isDevLike()) return new MockBilling();
  throw new Error('Billing is not configured (STRIPE_SECRET_KEY missing).');
}

// ---------------- webhooks

/** Verify signature and parse. Throws on bad signature. */
export function verifyWebhook(rawBody: string, signature: string | null, secret = process.env.STRIPE_WEBHOOK_SECRET ?? ''): Stripe.Event {
  if (!secret) throw new Error('STRIPE_WEBHOOK_SECRET not configured');
  if (!signature) throw new Error('Missing Stripe-Signature header');
  // A key is required to construct the client; webhook verification never calls the API.
  const s = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_placeholder');
  return s.webhooks.constructEvent(rawBody, signature, secret);
}

export interface BillingWorkspace {
  id: string;
  plan: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
}

export interface BillingStore {
  /** Returns false if the event was already processed (idempotency). */
  claimEvent(id: string, type: string): Promise<boolean>;
  findWorkspace(q: { id?: string | null; customerId?: string | null; subscriptionId?: string | null }): Promise<BillingWorkspace | null>;
  updateWorkspace(
    id: string,
    patch: Partial<{ plan: PlanId; billingInterval: Interval | null; subscriptionStatus: string | null; stripeCustomerId: string | null; stripeSubscriptionId: string | null; trialEndsAt: Date | null }>,
  ): Promise<void>;
  track(name: 'subscription_active' | 'subscription_canceled' | 'payment_failed', workspaceId: string, props?: Record<string, unknown>): Promise<void>;
  notifyPaymentFailed(workspaceId: string): Promise<void>;
}

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === 'string' ? v : (v?.id ?? null));

const ACTIVE_STATUSES = new Set(['active', 'trialing', 'past_due']);

export type ApplyResult = { handled: boolean; note: string };

/** Apply a verified Stripe event to workspace billing state. */
export async function applyStripeEvent(event: Stripe.Event, store: BillingStore): Promise<ApplyResult> {
  if (!(await store.claimEvent(event.id, event.type))) return { handled: false, note: 'duplicate' };

  switch (event.type) {
    case 'checkout.session.completed': {
      const s = event.data.object as Stripe.Checkout.Session;
      if (s.mode !== 'subscription') return { handled: false, note: 'not a subscription checkout' };
      const ws = await store.findWorkspace({ id: s.client_reference_id ?? s.metadata?.workspace_id });
      if (!ws) return { handled: false, note: 'workspace not found' };
      const plan = s.metadata?.plan;
      const interval = (s.metadata?.interval as Interval) ?? 'monthly';
      if (!isPaidPlan(plan)) return { handled: false, note: 'unknown plan' };
      await store.updateWorkspace(ws.id, {
        plan,
        billingInterval: interval,
        subscriptionStatus: 'active',
        stripeCustomerId: idOf(s.customer as never),
        stripeSubscriptionId: idOf(s.subscription as never),
        trialEndsAt: null,
      });
      await store.track('subscription_active', ws.id, { plan, interval });
      return { handled: true, note: `upgraded to ${plan}` };
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated': {
      const sub = event.data.object as Stripe.Subscription;
      const ws = await store.findWorkspace({ id: sub.metadata?.workspace_id, subscriptionId: sub.id, customerId: idOf(sub.customer as never) });
      if (!ws) return { handled: false, note: 'workspace not found' };
      if (ws.stripeSubscriptionId && ws.stripeSubscriptionId !== sub.id) {
        return { handled: false, note: 'ignored: not the workspace\'s current subscription' };
      }
      const priceId = sub.items?.data?.[0]?.price?.id;
      const fromPrice = planFromPriceId(priceId);
      const plan = fromPrice?.plan ?? (isPaidPlan(sub.metadata?.plan) ? sub.metadata.plan : null);
      if (ACTIVE_STATUSES.has(sub.status) && plan) {
        await store.updateWorkspace(ws.id, {
          plan,
          billingInterval: fromPrice?.interval ?? ((sub.metadata?.interval as Interval) || null),
          subscriptionStatus: sub.status,
          stripeSubscriptionId: sub.id,
          stripeCustomerId: idOf(sub.customer as never),
          trialEndsAt: null,
        });
        return { handled: true, note: `plan ${plan} (${sub.status})` };
      }
      if (['canceled', 'unpaid', 'incomplete_expired'].includes(sub.status)) {
        await store.updateWorkspace(ws.id, { plan: 'free', subscriptionStatus: sub.status, billingInterval: null });
        await store.track('subscription_canceled', ws.id, { status: sub.status });
        return { handled: true, note: `downgraded (${sub.status})` };
      }
      await store.updateWorkspace(ws.id, { subscriptionStatus: sub.status });
      return { handled: true, note: `status ${sub.status}` };
    }
    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription;
      const ws = await store.findWorkspace({ id: sub.metadata?.workspace_id, subscriptionId: sub.id, customerId: idOf(sub.customer as never) });
      if (!ws) return { handled: false, note: 'workspace not found' };
      // Deleting an old/duplicate subscription must not downgrade a workspace paying via another one.
      if (ws.stripeSubscriptionId !== sub.id) return { handled: false, note: 'ignored: not the workspace\'s current subscription' };
      await store.updateWorkspace(ws.id, { plan: 'free', subscriptionStatus: 'canceled', stripeSubscriptionId: null, billingInterval: null });
      await store.track('subscription_canceled', ws.id);
      return { handled: true, note: 'downgraded to free' };
    }
    case 'invoice.payment_failed': {
      const inv = event.data.object as Stripe.Invoice & { subscription?: string | { id: string } | null };
      const subId = idOf(inv.subscription as never) ?? idOf((inv as { parent?: { subscription_details?: { subscription?: string } } }).parent?.subscription_details?.subscription as never);
      const ws = await store.findWorkspace({ subscriptionId: subId, customerId: idOf(inv.customer as never) });
      if (!ws) return { handled: false, note: 'workspace not found' };
      await store.updateWorkspace(ws.id, { subscriptionStatus: 'past_due' });
      await store.track('payment_failed', ws.id);
      await store.notifyPaymentFailed(ws.id);
      return { handled: true, note: 'marked past_due' };
    }
    default:
      return { handled: false, note: `ignored ${event.type}` };
  }
}

/** A workspace with a live subscription must change plan via the Billing Portal, never a new Checkout. */
export function hasLiveSubscription(ws: { stripeSubscriptionId: string | null; subscriptionStatus: string | null }): boolean {
  return !!ws.stripeSubscriptionId && ['active', 'trialing', 'past_due', 'incomplete', 'unpaid'].includes(ws.subscriptionStatus ?? '');
}
