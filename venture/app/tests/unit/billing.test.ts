import { describe, it, expect, beforeEach } from 'vitest';
import Stripe from 'stripe';
import { applyStripeEvent, verifyWebhook, planFromPriceId, priceIdFor, hasLiveSubscription, type BillingStore, type BillingWorkspace } from '@/lib/billing';

const SECRET = 'whsec_unit_test';
const stripe = new Stripe('sk_test_placeholder');

function signed(obj: object) {
  const payload = JSON.stringify(obj);
  return { payload, header: stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET }) };
}

function memStore(ws: BillingWorkspace[]) {
  const seen = new Set<string>();
  const tracked: string[] = [];
  const notified: string[] = [];
  const store: BillingStore = {
    async claimEvent(id) {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    },
    async findWorkspace(q) {
      return ws.find((w) => (q.id && w.id === q.id) || (q.subscriptionId && w.stripeSubscriptionId === q.subscriptionId) || (q.customerId && w.stripeCustomerId === q.customerId)) ?? null;
    },
    async updateWorkspace(id, patch) {
      Object.assign(ws.find((w) => w.id === id)!, patch);
    },
    async track(name) {
      tracked.push(name);
    },
    async notifyPaymentFailed(id) {
      notified.push(id);
    },
  };
  return { store, tracked, notified };
}

const evt = (type: string, object: object, id = 'evt_' + Math.random().toString(36).slice(2)) => ({ id, object: 'event', type, data: { object } });

describe('webhook signature', () => {
  it('accepts a correctly signed payload', () => {
    const { payload, header } = signed(evt('ping', {}));
    expect(verifyWebhook(payload, header, SECRET).type).toBe('ping');
  });
  it('rejects tampered payloads, wrong secrets and missing headers', () => {
    const { payload, header } = signed(evt('ping', {}));
    expect(() => verifyWebhook(payload.replace('ping', 'pong'), header, SECRET)).toThrow();
    expect(() => verifyWebhook(payload, header, 'whsec_other')).toThrow();
    expect(() => verifyWebhook(payload, null, SECRET)).toThrow(/Missing/);
    expect(() => verifyWebhook(payload, header, '')).toThrow(/not configured/);
  });
});

describe('applyStripeEvent', () => {
  let ws: BillingWorkspace[];
  beforeEach(() => {
    ws = [{ id: 'w1', plan: 'agency_trial', stripeCustomerId: null, stripeSubscriptionId: null }];
    process.env.STRIPE_PRICE_AGENCY_ANNUAL = 'price_agency_y';
    process.env.STRIPE_PRICE_STUDIO_MONTHLY = 'price_studio_m';
  });

  it('checkout.session.completed upgrades and is idempotent', async () => {
    const { store, tracked } = memStore(ws);
    const e = evt('checkout.session.completed', { mode: 'subscription', client_reference_id: 'w1', customer: 'cus_1', subscription: 'sub_1', metadata: { plan: 'agency', interval: 'annual' } }, 'evt_1');
    expect((await applyStripeEvent(e as never, store)).handled).toBe(true);
    expect(ws[0]).toMatchObject({ plan: 'agency', stripeCustomerId: 'cus_1', stripeSubscriptionId: 'sub_1', billingInterval: 'annual', trialEndsAt: null });
    expect((await applyStripeEvent(e as never, store)).note).toBe('duplicate');
    expect(tracked).toEqual(['subscription_active']);
  });

  it('rejects unknown plans in metadata', async () => {
    const { store } = memStore(ws);
    const r = await applyStripeEvent(evt('checkout.session.completed', { mode: 'subscription', client_reference_id: 'w1', metadata: { plan: 'enterprise' } }) as never, store);
    expect(r.handled).toBe(false);
    expect(ws[0].plan).toBe('agency_trial');
  });

  it('subscription.updated maps price IDs to plans', async () => {
    ws[0].stripeSubscriptionId = 'sub_1';
    const { store } = memStore(ws);
    await applyStripeEvent(evt('customer.subscription.updated', { id: 'sub_1', customer: 'cus_1', status: 'active', metadata: {}, items: { data: [{ price: { id: 'price_studio_m' } }] } }) as never, store);
    expect(ws[0].plan).toBe('studio');
  });

  it('subscription.updated to canceled/unpaid downgrades', async () => {
    ws[0] = { ...ws[0], plan: 'agency', stripeSubscriptionId: 'sub_1' };
    const { store } = memStore(ws);
    await applyStripeEvent(evt('customer.subscription.updated', { id: 'sub_1', status: 'unpaid', metadata: {}, items: { data: [] } }) as never, store);
    expect(ws[0].plan).toBe('free');
  });

  it('subscription.deleted downgrades to free', async () => {
    ws[0] = { ...ws[0], plan: 'agency', stripeCustomerId: 'cus_1', stripeSubscriptionId: 'sub_1' };
    const { store, tracked } = memStore(ws);
    await applyStripeEvent(evt('customer.subscription.deleted', { id: 'sub_1', customer: 'cus_1', status: 'canceled', metadata: {} }) as never, store);
    expect(ws[0].plan).toBe('free');
    expect(tracked).toContain('subscription_canceled');
  });

  it('invoice.payment_failed marks past_due and notifies', async () => {
    ws[0] = { ...ws[0], plan: 'agency', stripeCustomerId: 'cus_1' };
    const { store, notified } = memStore(ws);
    await applyStripeEvent(evt('invoice.payment_failed', { customer: 'cus_1' }) as never, store);
    expect((ws[0] as unknown as { subscriptionStatus: string }).subscriptionStatus).toBe('past_due');
    expect(ws[0].plan).toBe('agency');
    expect(notified).toEqual(['w1']);
  });

  it('H3: deleting a NON-current subscription does not downgrade', async () => {
    ws[0] = { ...ws[0], plan: 'studio', stripeCustomerId: 'cus_1', stripeSubscriptionId: 'sub_new' };
    const { store } = memStore(ws);
    const r = await applyStripeEvent(evt('customer.subscription.deleted', { id: 'sub_old', customer: 'cus_1', status: 'canceled', metadata: { workspace_id: 'w1' } }) as never, store);
    expect(r.handled).toBe(false);
    expect(ws[0]).toMatchObject({ plan: 'studio', stripeSubscriptionId: 'sub_new' });
    const r2 = await applyStripeEvent(evt('customer.subscription.updated', { id: 'sub_old', customer: 'cus_1', status: 'unpaid', metadata: { workspace_id: 'w1' }, items: { data: [] } }) as never, store);
    expect(r2.handled).toBe(false);
    expect(ws[0].plan).toBe('studio');
  });

  it('H3: paying workspaces are detected so Checkout is never offered again', () => {
    expect(hasLiveSubscription({ stripeSubscriptionId: 'sub_1', subscriptionStatus: 'active' })).toBe(true);
    expect(hasLiveSubscription({ stripeSubscriptionId: 'sub_1', subscriptionStatus: 'past_due' })).toBe(true);
    expect(hasLiveSubscription({ stripeSubscriptionId: null, subscriptionStatus: 'canceled' })).toBe(false);
    expect(hasLiveSubscription({ stripeSubscriptionId: 'sub_1', subscriptionStatus: 'canceled' })).toBe(false);
  });

  it('ignores unrelated events', async () => {
    const { store } = memStore(ws);
    expect((await applyStripeEvent(evt('charge.refunded', {}) as never, store)).handled).toBe(false);
  });

  it('price helpers', () => {
    expect(priceIdFor('agency', 'annual')).toBe('price_agency_y');
    expect(planFromPriceId('price_agency_y')).toEqual({ plan: 'agency', interval: 'annual' });
    expect(planFromPriceId('nope')).toBeNull();
  });
});
