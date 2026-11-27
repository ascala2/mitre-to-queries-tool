/**
 * Create IndexSiren products and prices in Stripe TEST mode and print the env lines.
 * Idempotent via price lookup_keys. Refuses to run with a live key.
 * Usage: STRIPE_SECRET_KEY=sk_test_... npm run stripe:setup
 */
import '../src/lib/loadenv';
import Stripe from 'stripe';
import { PLANS, PAID_PLANS } from '../src/lib/plans';
import { BRAND } from '../src/lib/brand';

async function main() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error('Set STRIPE_SECRET_KEY (test mode) first.');
  if (!key.startsWith('sk_test_') && !key.startsWith('rk_test_')) throw new Error('Refusing to run with a non-test key.');
  const base = process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : null;
  const stripe = base
    ? new Stripe(key, { host: base.hostname, port: Number(base.port), protocol: base.protocol.replace(':', '') as 'http' })
    : new Stripe(key);

  const lines: string[] = [];
  for (const id of PAID_PLANS) {
    const plan = PLANS[id];
    const lookupMonthly = `indexsiren_${id}_monthly`;
    const lookupAnnual = `indexsiren_${id}_annual`;
    const existing = await stripe.prices.list({ lookup_keys: [lookupMonthly, lookupAnnual], limit: 10 });
    const found = new Map(existing.data.map((p) => [p.lookup_key, p.id]));
    const first = existing.data[0];
    let productId = first ? (typeof first.product === 'string' ? first.product : first.product.id) : null;
    if (!productId) {
      const product = await stripe.products.create({
        name: `${BRAND.name} ${plan.name}`,
        description: `${plan.sites} sites, ${plan.pagesPerSite} pages per site, daily checks`,
        metadata: { plan: id },
      });
      productId = product.id;
    }
    const variants = [
      ['monthly', lookupMonthly, plan.priceMonthly * 100],
      ['annual', lookupAnnual, plan.priceAnnual * 100],
    ] as const;
    for (const [interval, lookup, amount] of variants) {
      let priceId = found.get(lookup);
      if (!priceId) {
        const price = await stripe.prices.create({
          product: productId,
          currency: 'usd',
          unit_amount: amount,
          recurring: { interval: interval === 'monthly' ? 'month' : 'year' },
          lookup_key: lookup,
          metadata: { plan: id, interval },
        });
        priceId = price.id;
      }
      lines.push(`STRIPE_PRICE_${id.toUpperCase()}_${interval.toUpperCase()}=${priceId}`);
    }
  }
  console.log('# Add these to .env');
  console.log(lines.join('\n'));
  console.log('\n# Forward webhooks locally with the Stripe CLI: stripe listen --forward-to localhost:3000/api/stripe/webhook');
  console.log('# then set STRIPE_WEBHOOK_SECRET to the whsec_... value it prints.');
}

main().catch((e) => {
  console.error((e as Error).message ?? e);
  process.exit(1);
});
