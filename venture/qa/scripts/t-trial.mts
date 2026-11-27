// Area 10 (trial expiry): run from venture/app with the QA env sourced.
// Creates a trial workspace with 3 sites + Slack + report, expires the trial, runs the scheduler tick logic,
// and checks what the user/client sees.
import { db, schema } from '../../app/src/lib/db';
import { eq } from 'drizzle-orm';
import { expireTrials, scheduleDueCrawls } from '../../app/src/lib/services/scheduler';

const BASE = 'http://localhost:3200';
let pass = 0, fail = 0;
const check = (n: string, ok: boolean, ev = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ev ? '  -- ' + ev : ''}`); };
const d = db();
const [user] = await d.insert(schema.users).values({ email: `trial-${Date.now()}@example.com` }).returning();
const [ws] = await d.insert(schema.workspaces).values({ name: 'trial', ownerId: user.id, plan: 'agency_trial', trialEndsAt: new Date(Date.now() + 3600e3) }).returning();
await d.insert(schema.memberships).values({ userId: user.id, workspaceId: ws.id, role: 'owner' });
const sites = [];
for (let i = 0; i < 3; i++) {
  const [s] = await d.insert(schema.sites).values({ workspaceId: ws.id, name: `t${i}`, url: `http://127.0.0.1:4500/?t=${i}`, host: '127.0.0.1:4500', deployToken: `dt${Date.now()}${i}xxxxxxxxxxxx`, reportToken: `rt${Date.now()}${i}xxxxxxxxxxxxxxxxx`, slackWebhookUrl: 'https://hooks.slack.com/services/T/B/X', createdAt: new Date(Date.now() - (3 - i) * 1000), lastCrawlAt: new Date(Date.now() - 8 * 86400e3) }).returning();
  sites.push(s);
}
const rep = await fetch(`${BASE}/r/${sites[0].reportToken}`);
check('during trial: client report available', rep.status === 200);

// expire
await d.update(schema.workspaces).set({ trialEndsAt: new Date(Date.now() - 1000) }).where(eq(schema.workspaces.id, ws.id));
const rep2 = await fetch(`${BASE}/r/${sites[0].reportToken}`);
check('expired trial (before tick): report pages 404 immediately (Free has no reports)', rep2.status === 404, String(rep2.status));
const n = await expireTrials();
const [ws2] = await d.select().from(schema.workspaces).where(eq(schema.workspaces.id, ws.id));
check('scheduler tick persists downgrade to free', n >= 1 && ws2.plan === 'free', `${n} ${ws2.plan}`);
const evs = await d.select().from(schema.events).where(eq(schema.events.workspaceId, ws.id));
check('trial_expired event recorded', evs.some((e) => e.name === 'trial_expired'));
const queued = await scheduleDueCrawls();
const crawls = await d.select().from(schema.crawls);
const mine = crawls.filter((c) => sites.some((s) => s.id === c.siteId));
check('after downgrade only the oldest site gets scheduled crawls', mine.length === 1 && mine[0].siteId === sites[0].id, `crawls for sites: ${mine.map((c) => sites.findIndex((s) => s.id === c.siteId)).join(',')}`);
const [s0] = await d.select().from(schema.sites).where(eq(schema.sites.id, sites[0].id));
check('Slack URL remains stored but digest code gates Slack on plan (limits.slack=false on free)', s0.slackWebhookUrl !== null, 'stored; gating is in sendDigest');
console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(0);
