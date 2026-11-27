/**
 * Print daily counts of product events (for STATUS.md).
 * Usage: npm run metrics -- [days=14]
 */
import '../src/lib/loadenv';
import pg from 'pg';
import { databaseUrl } from '../src/lib/env';

const NAMES = [
  'instant_check_run',
  'signup',
  'site_added',
  'crawl_completed',
  'checkout_started',
  'subscription_active',
  'subscription_canceled',
  'payment_failed',
  'trial_expired',
];
const PRICES: Record<string, number> = { freelancer: 19, agency: 49, studio: 99 };

async function main() {
  const days = Math.max(1, Math.min(365, Number(process.argv[2] ?? 14)));
  const c = new pg.Client({ connectionString: databaseUrl() });
  await c.connect();
  const { rows } = await c.query<{ day: string; name: string; n: number }>(
    `select to_char(date_trunc('day', created_at at time zone 'UTC'), 'YYYY-MM-DD') as day, name, count(*)::int as n
       from events where created_at >= now() - ($1::int * interval '1 day')
      group by 1, 2 order by 1`,
    [days],
  );
  const byDay = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const m = byDay.get(r.day) ?? {};
    m[r.name] = r.n;
    byDay.set(r.day, m);
  }
  const header = ['day', ...NAMES];
  console.log(`Events, last ${days} days (UTC)`);
  console.log('| ' + header.join(' | ') + ' |');
  console.log('|' + header.map(() => '---').join('|') + '|');
  const totals: Record<string, number> = {};
  for (const [day, m] of byDay) {
    console.log('| ' + [day, ...NAMES.map((n) => String(m[n] ?? 0))].join(' | ') + ' |');
    for (const n of NAMES) totals[n] = (totals[n] ?? 0) + (m[n] ?? 0);
  }
  console.log('| **total** | ' + NAMES.map((n) => String(totals[n] ?? 0)).join(' | ') + ' |');

  const ws = await c.query<{ plan: string; billing_interval: string | null; n: number }>(
    `select plan, billing_interval, count(*)::int as n from workspaces where subscription_status = 'active' group by 1, 2`,
  );
  const mrr = ws.rows.reduce((a, r) => a + (PRICES[r.plan] ?? 0) * (r.billing_interval === 'annual' ? 10 / 12 : 1) * r.n, 0);
  const paying = ws.rows.reduce((a, r) => a + r.n, 0);
  const trials = await c.query<{ n: number }>(`select count(*)::int as n from workspaces where plan = 'agency_trial' and trial_ends_at > now()`);
  console.log(`\nPaying workspaces: ${paying} · MRR ≈ $${mrr.toFixed(2)} · active trials: ${trials.rows[0].n}`);
  await c.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
