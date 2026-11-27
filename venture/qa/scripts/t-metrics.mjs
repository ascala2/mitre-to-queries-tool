// Area 13: analytics events + scripts/metrics.ts output vs independent SQL.
import { execFileSync } from 'node:child_process';
import { q, check, summary, DB } from './lib.mjs';

// Seed a known paying set: 1 freelancer monthly, 1 agency annual, 1 studio past_due
const mk = async (plan, interval, status) => {
  const [u] = await q(`insert into users (email) values ($1) returning id`, [`metrics-${plan}-${Date.now()}-${Math.random()}@example.com`]);
  await q(`insert into workspaces (name, owner_id, plan, billing_interval, subscription_status) values ('m',$1,$2,$3,$4)`, [u.id, plan, interval, status]);
};
await mk('freelancer', 'monthly', 'active');
await mk('agency', 'annual', 'active');
await mk('studio', 'monthly', 'past_due');

const appDir = new URL('../../app', import.meta.url).pathname;
const out = execFileSync('npx', ['tsx', 'scripts/metrics.ts', '30'], { cwd: appDir, env: { ...process.env, DATABASE_URL: DB }, encoding: 'utf8' });
console.log(out);
const names = ['instant_check_run', 'signup', 'site_added', 'crawl_completed', 'checkout_started', 'subscription_active', 'subscription_canceled', 'payment_failed', 'trial_expired'];
const totalLine = out.split('\n').find((l) => l.startsWith('| **total**'));
const totals = totalLine.split('|').slice(2, -1).map((s) => Number(s.trim()));
const sqlTotals = await q(`select name, count(*)::int n from events where created_at >= now() - interval '30 days' group by 1`);
const m = Object.fromEntries(sqlTotals.map((r) => [r.name, r.n]));
names.forEach((n, i) => check(`metrics total ${n} = ${m[n] ?? 0}`, totals[i] === (m[n] ?? 0), `script=${totals[i]}`));

const [{ mrr, paying }] = await q(
  `select coalesce(sum(case plan when 'freelancer' then 19 when 'agency' then 49 when 'studio' then 99 else 0 end * case when billing_interval='annual' then 10.0/12 else 1 end),0)::float mrr, count(*)::int paying from workspaces where subscription_status='active'`,
);
const mm = out.match(/Paying workspaces: (\d+) · MRR ≈ \$([\d.]+)/);
check('paying + MRR match SQL (active only; annual = 10/12 of monthly)', Number(mm[1]) === paying && Math.abs(Number(mm[2]) - mrr) < 0.01, `script ${mm[1]}/$${mm[2]} vs sql ${paying}/$${mrr.toFixed(2)}`);
const [{ pd }] = await q(`select count(*)::int pd from workspaces where subscription_status='past_due' and plan in ('freelancer','agency','studio')`);
console.log(`INFO past_due paid workspaces excluded from MRR/paying: ${pd}`);

const ev = await q(`select name, count(*)::int n from events group by 1 order by 1`);
console.log('INFO all events in QA DB:', ev.map((e) => `${e.name}=${e.n}`).join(' '));
for (const n of ['signup', 'login', 'site_added', 'crawl_completed', 'checkout_started', 'subscription_active', 'subscription_canceled', 'payment_failed', 'instant_check_run', 'trial_expired'])
  check(`event recorded at least once: ${n}`, ev.some((e) => e.name === n));
const sample = await q(`select props from events where name='instant_check_run' limit 2`);
console.log('INFO instant_check_run props sample:', JSON.stringify(sample));
summary();
process.exit(0);
