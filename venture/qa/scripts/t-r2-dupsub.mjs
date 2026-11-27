// Round 2, H3 server-side: a workspace with a live subscription calls the Checkout server action directly
// (bypassing the UI). No Stripe Checkout session may be created; the user should be sent to the portal.
import fs from 'node:fs';
import { magicToken, verify, get, parseForms, q, check, summary } from './lib.mjs';

const SB = 'http://localhost:3400';
const LOG = process.env.STRIPE_LOG;
const U = `r2-dupsub-${Date.now()}@example.com`;
const c = (await verify(await magicToken(U, SB), SB)).cookie;
const [ws] = await q(`select w.* from workspaces w join users u on u.id=w.owner_id where u.email=$1`, [U]);
// grab the checkout action id while still on trial (forms visible)
const f = parseForms((await get('/app/billing', c, SB)).text).find((x) => /Monthly/.test(x.text));
const ckId = JSON.parse(f.hidden.find(([k]) => /:0$/.test(k))[1]).id;
// become a paying customer
await q(`update workspaces set plan='freelancer', stripe_customer_id='cus_r2', stripe_subscription_id='sub_r2', subscription_status='active', trial_ends_at=null where id=$1`, [ws.id]);
for (const [plan, interval] of [['agency', 'monthly'], ['studio', 'annual'], ['freelancer', 'annual']]) {
  const before = fs.readFileSync(LOG, 'utf8').trim().split('\n').length;
  const r = await fetch(SB + '/app/billing', { method: 'POST', headers: { 'next-action': ckId, 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component', cookie: c }, body: JSON.stringify([plan, interval]), redirect: 'manual' });
  const lines = fs.readFileSync(LOG, 'utf8').trim().split('\n').slice(before).map((l) => JSON.parse(l));
  const cs = lines.filter((l) => l.url.startsWith('/v1/checkout/sessions'));
  const portal = lines.filter((l) => l.url.startsWith('/v1/billing_portal/sessions'));
  check(`paying workspace: direct checkoutAction(${plan},${interval}) creates NO checkout session, goes to portal`, cs.length === 0 && portal.length === 1, `checkout=${cs.length} portal=${portal.length} redirect=${r.headers.get('x-action-redirect')}`);
}
// past_due also counts as live
await q(`update workspaces set subscription_status='past_due' where id=$1`, [ws.id]);
const before = fs.readFileSync(LOG, 'utf8').trim().split('\n').length;
await fetch(SB + '/app/billing', { method: 'POST', headers: { 'next-action': ckId, 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component', cookie: c }, body: JSON.stringify(['agency', 'monthly']), redirect: 'manual' });
const lines = fs.readFileSync(LOG, 'utf8').trim().split('\n').slice(before).map((l) => JSON.parse(l));
check('past_due workspace: no second checkout session', !lines.some((l) => l.url.startsWith('/v1/checkout/sessions')));
summary();
process.exit(0);
