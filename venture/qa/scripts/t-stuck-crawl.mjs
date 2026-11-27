// Stale "running" crawl blocks a site forever (no recovery): simulates a crawl row left 'running'
// after a worker crash once pg-boss retries are exhausted (retryLimit 1, expireInSeconds 1800).
import { q, check, summary, BASE } from './lib.mjs';

const [site] = await q(`select s.* from sites s join workspaces w on w.id=s.workspace_id where w.plan='agency_trial' and w.trial_ends_at > now() order by s.created_at desc limit 1`);
await q(`delete from rate_limits where key like 'deploy:%'`);
const [stale] = await q(`insert into crawls (site_id, trigger, status, started_at, created_at) values ($1,'deploy','running', now()-interval '2 days', now()-interval '2 days') returning id`, [site.id]);
const r = await fetch(`${BASE}/api/hooks/deploy/${site.id}/${site.deploy_token}`, { method: 'POST' });
const body = await r.json();
check('deploy hook after a 2-day-old stuck crawl starts a new crawl', body.alreadyRunning === false, JSON.stringify(body));
const jobs = await q(`select count(*)::int n from pgboss.job where data->>'crawlId' = $1`, [stale.id]);
console.log(`INFO pg-boss jobs for the stale crawl: ${jobs[0].n} (none -> nothing will ever finish it)`);
await q(`update crawls set status='failed', error='qa cleanup' where id=$1`, [stale.id]);
summary();
process.exit(0);
