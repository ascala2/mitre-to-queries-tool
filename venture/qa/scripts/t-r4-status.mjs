// Round 4: `npm run status -- --stdout` numbers vs independent SQL on the QA DB.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { q, check, summary, DB } from './lib.mjs';

const appDir = new URL('../../app', import.meta.url).pathname;
// seed a known paying mix (incl. past_due and trialing) so MRR/paying are non-trivial
const mk = async (plan, interval, status) => {
  const [u] = await q(`insert into users (email) values ($1) returning id`, [`r4-status-${plan}-${status}-${Date.now()}-${Math.random()}@example.com`]);
  await q(`insert into workspaces (name, owner_id, plan, billing_interval, subscription_status) values ('s',$1,$2,$3,$4)`, [u.id, plan, interval, status]);
};
await mk('studio', 'monthly', 'active');
await mk('agency', 'annual', 'trialing');
await mk('freelancer', 'monthly', 'past_due');
await mk('agency', 'monthly', 'canceled');
const out = execFileSync('npm', ['run', '-s', 'status', '--', '--stdout'], { cwd: appDir, env: { ...process.env, DATABASE_URL: DB }, encoding: 'utf8' });
fs.writeFileSync(new URL('../screenshots/status-sample.md', import.meta.url), out);
const num = (re) => Number((out.match(re) ?? [])[1]?.replace(/[$,]/g, ''));
const one = async (sql, p = []) => (await q(sql, p))[0];
const { n: paying } = await one(`select count(*)::int n from workspaces where plan in ('freelancer','agency','studio') and subscription_status in ('active','trialing','past_due')`);
const { n: pastDue } = await one(`select count(*)::int n from workspaces where plan in ('freelancer','agency','studio') and subscription_status='past_due'`);
const { mrr } = await one(`select coalesce(sum(case plan when 'freelancer' then 19 when 'agency' then 49 when 'studio' then 99 end * case when billing_interval='annual' then 10.0/12 else 1 end),0)::float mrr from workspaces where plan in ('freelancer','agency','studio') and subscription_status in ('active','trialing')`);
const { n: trials } = await one(`select count(*)::int n from workspaces where plan='agency_trial' and trial_ends_at > now()`);
const { n: free } = await one(`select count(*)::int n from workspaces where plan='free'`);
const ev = async (name, days) => (await one(`select count(*)::int n from events where name=$1 and created_at >= now() - make_interval(days => $2)`, [name, days])).n;
const { n: confirmedSubs } = await one(`select count(*)::int n from subscribers where status in ('confirmed','unsubscribed') and confirmed_at >= now() - interval '30 days'`);
check('Paying customers matches SQL (active+trialing+past_due)', num(/\| Paying customers \| (\d+)/) === paying, `${num(/\| Paying customers \| (\d+)/)} vs ${paying}`);
check('MRR matches SQL (past_due excluded, annual /12)', Math.abs(num(/\| MRR \| \$([\d,.]+)/) - mrr) < 0.01, `${num(/\| MRR \| \$([\d,.]+)/)} vs ${mrr.toFixed(2)}`);
check('past due count shown', pastDue === 0 || new RegExp(`${pastDue} past due`).test(out), `${pastDue}`);
check('Active trials matches SQL', num(/Active trials: \*\*(\d+)/) === trials, `${num(/Active trials: \*\*(\d+)/)} vs ${trials}`);
check('Free workspaces matches SQL', num(/Free workspaces: (\d+)/) === free, `${num(/Free workspaces: (\d+)/)} vs ${free}`);
check('Signups (30d) matches events', num(/\| Signups, last 30 days \| (\d+)/) === (await ev('signup', 30)));
check('Instant checks (7d) matches events', num(/\| Instant checks, last 7 days \| (\d+)/) === (await ev('instant_check_run', 7)));
check('Confirmed subscribers (30d) matches subscribers table', num(/Confirmed checklist subscribers \(30 days\): (\d+)/) === confirmedSubs, `${num(/Confirmed checklist subscribers \(30 days\): (\d+)/)} vs table ${confirmedSubs}`);
const spend = JSON.parse(fs.readFileSync(new URL('../../spend.json', import.meta.url)));
const total = spend.entries.reduce((a, e) => a + e.amount, 0);
check('Spend total matches spend.json', out.includes(`**$${total.toFixed(2)}**`) || out.includes(`**$${total}**`), `total=${total}`);
const caps = Object.entries(spend.budgets ?? {});
console.log('INFO spend.json budgets:', JSON.stringify(spend.budgets), 'entries:', spend.entries.length);
check('status does not write STATUS.md in --stdout mode', !out.includes('[status] wrote'));
summary();
process.exit(0);
