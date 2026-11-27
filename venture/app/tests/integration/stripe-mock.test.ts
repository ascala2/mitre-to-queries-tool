/**
 * Integration tests against Stripe's official stripe-mock server.
 * Start it with: docker run --rm -p 12111:12111 stripe/stripe-mock:latest
 * Skipped automatically when stripe-mock is not reachable (override URL with STRIPE_MOCK_URL).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { StripeBilling } from '@/lib/billing';

const MOCK = process.env.STRIPE_MOCK_URL ?? 'http://localhost:12111';

async function reachable() {
  try {
    const r = await fetch(`${MOCK}/v1/prices?limit=1`, { headers: { authorization: 'Bearer sk_test_123' }, signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

const up = await reachable();

describe.skipIf(!up)('StripeBilling against stripe-mock', () => {
  const saved = { ...process.env };
  beforeAll(() => {
    process.env.STRIPE_API_BASE = MOCK;
    process.env.STRIPE_PRICE_AGENCY_MONTHLY = 'price_agency_m';
    process.env.APP_URL = 'http://localhost:3000';
  });
  afterAll(() => {
    process.env = saved;
  });

  it('creates a subscription checkout session', async () => {
    const b = new StripeBilling('sk_test_123');
    const s = await b.createCheckout({ workspaceId: '00000000-0000-0000-0000-000000000001', email: 'a@b.example', plan: 'agency', interval: 'monthly' });
    expect(s.id).toMatch(/^cs_/);
    expect(typeof s.url).toBe('string');
  });

  it('fails clearly when the price env var is missing', async () => {
    const b = new StripeBilling('sk_test_123');
    await expect(b.createCheckout({ workspaceId: 'w', email: 'a@b.example', plan: 'studio', interval: 'annual' })).rejects.toThrow(/Missing Stripe price/);
  });

  it('creates a billing portal session', async () => {
    const b = new StripeBilling('sk_test_123');
    const p = await b.createPortal('cus_123');
    expect(p.url).toMatch(/^https?:\/\//);
  });
});
