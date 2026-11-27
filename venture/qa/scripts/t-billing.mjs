// Area 10: billing against the Stripe-configured instance (:3400 -> logging proxy -> stripe-mock).
// Webhooks are signed locally with the instance's STRIPE_WEBHOOK_SECRET (whsec_qa_secret), exactly as Stripe does.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { login, get, parseForms, callAction, q, check, summary } from './lib.mjs';

const SB = 'http://localhost:3400';
const SECRET = 'whsec_qa_secret';
const LOG = process.env.STRIPE_LOG ?? '/tmp/claude-0/-home-user-mitre-to-queries-tool/4703520e-b4a7-5e5d-b8e7-c9ecddeed722/scratchpad/stripe-req.jsonl';

const sign = (payload, secret = SECRET, ts = Math.floor(Date.now() / 1000)) => {
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.${payload}`).digest('hex');
  return `t=${ts},v1=${sig}`;
};
const hook = async (event, sigHeader) => {
  const payload = JSON.stringify(event);
  const r = await fetch(SB + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', ...(sigHeader === null ? {} : { 'stripe-signature': sigHeader ?? sign(payload) }) }, body: payload });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
let evn = 0;
const ev = (type, object) => ({ id: `evt_qa_${Date.now()}_${evn++}`, object: 'event', type, created: Math.floor(Date.now() / 1000), data: { object } });

const U = `bill-${Date.now()}@example.com`;
const ctok = await (async () => {
  // login against :3400 (same DB)
  const { magicToken, verify } = await import('./lib.mjs');
  const t = await magicToken(U, SB);
  return (await verify(t, SB)).cookie;
})();
const [ws] = await q(`select w.* from workspaces w join users u on u.id=w.owner_id where u.email=$1`, [U]);
const W = async () => (await q(`select * from workspaces where id=$1`, [ws.id]))[0];

// ---- checkout sessions per plan/interval
const forms = parseForms((await get('/app/billing', ctok, SB)).text);
const ckId = JSON.parse(forms.find((f) => /Monthly/.test(f.text)).hidden.find(([k]) => /:0$/.test(k))[1]).id;
const expected = { freelancer: { monthly: 'price_fm', annual: 'price_fa' }, agency: { monthly: 'price_am', annual: 'price_aa' }, studio: { monthly: 'price_sm', annual: 'price_sa' } };
for (const plan of Object.keys(expected)) {
  for (const interval of ['monthly', 'annual']) {
    const before = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').length : 0;
    const r = await fetch(SB + '/app/billing', { method: 'POST', headers: { 'next-action': ckId, 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component', cookie: ctok }, body: JSON.stringify([plan, interval]), redirect: 'manual' });
    const lines = fs.readFileSync(LOG, 'utf8').trim().split('\n').slice(before).map((l) => JSON.parse(l));
    const cs = lines.find((l) => l.url.startsWith('/v1/checkout/sessions'));
    const priceOk = cs && cs.body.includes(`line_items[0][price]=${expected[plan][interval]}`);
    const meta = cs && cs.body.includes(`metadata[workspace_id]=${ws.id}`) && cs.body.includes(`client_reference_id=${ws.id}`);
    check(`checkout ${plan}/${interval} uses ${expected[plan][interval]} + workspace metadata, redirects`, priceOk && meta && (r.headers.get('x-action-redirect') || r.status === 303), `${r.status} redirect=${r.headers.get('x-action-redirect')}`);
  }
}
const evs = await q(`select count(*)::int n from events where name='checkout_started' and workspace_id=$1`, [ws.id]);
check('checkout_started events recorded (6)', evs[0].n === 6, evs[0].n);

// ---- webhook signature
const e0 = ev('checkout.session.completed', { id: 'cs_x', object: 'checkout.session', mode: 'subscription', client_reference_id: ws.id, customer: 'cus_qa1', subscription: 'sub_qa1', metadata: { workspace_id: ws.id, plan: 'agency', interval: 'monthly' } });
check('unsigned webhook rejected (400)', (await hook(e0, null)).status === 400);
check('forged signature (wrong secret) rejected', (await hook(e0, sign(JSON.stringify(e0), 'whsec_wrong'))).status === 400);
check('stale timestamp (1h old) rejected', (await hook(e0, sign(JSON.stringify(e0), SECRET, Math.floor(Date.now() / 1000) - 3600))).status === 400);
check('garbage signature header rejected', (await hook(e0, 'nonsense')).status === 400);
check('workspace unchanged after rejected webhooks', (await W()).plan === 'agency_trial');

// ---- valid events
let r = await hook(e0);
check('signed checkout.session.completed upgrades to agency', r.status === 200 && (await W()).plan === 'agency', JSON.stringify(r.body));
const w1 = await W();
check('customer/subscription ids + trial cleared', w1.stripe_customer_id === 'cus_qa1' && w1.stripe_subscription_id === 'sub_qa1' && w1.trial_ends_at === null);
r = await hook(e0);
check('replayed event id is idempotent (duplicate)', r.body.note === 'duplicate', JSON.stringify(r.body));

// plan change via portal: subscription.updated with studio annual price
r = await hook(ev('customer.subscription.updated', { id: 'sub_qa1', object: 'subscription', status: 'active', customer: 'cus_qa1', metadata: { workspace_id: ws.id, plan: 'agency', interval: 'monthly' }, items: { data: [{ price: { id: 'price_sa' } }] } }));
const w2 = await W();
check('subscription.updated with studio annual price -> studio/annual', w2.plan === 'studio' && w2.billing_interval === 'annual', `${w2.plan}/${w2.billing_interval} ${JSON.stringify(r.body)}`);

// payment failed
r = await hook(ev('invoice.payment_failed', { id: 'in_1', object: 'invoice', customer: 'cus_qa1' }));
const w3 = await W();
check('invoice.payment_failed -> past_due, plan kept', w3.subscription_status === 'past_due' && w3.plan === 'studio');
const mail = await q(`select subject from dev_emails where "to"=$1 and subject like '%payment failed%'`, [U]);
check('payment failed email sent to owner', mail.length === 1);
const bill = await get('/app/billing', ctok, SB);
check('billing page shows past-due banner', /last payment failed/i.test(bill.text));

// portal link
const pforms = parseForms(bill.text);
const pf = pforms.find((f) => /Manage subscription/.test(f.text));
const pid = JSON.parse(pf.hidden.find(([k]) => /:0$/.test(k))?.[1] ?? '{}').id ?? pf.hidden.find(([k]) => k.startsWith('$ACTION_ID_'))?.[0].replace('$ACTION_ID_', '');
const pr = await fetch(SB + '/app/billing', { method: 'POST', headers: { 'next-action': pid, 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component', cookie: ctok }, body: '[]', redirect: 'manual' });
const plog = fs.readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.url.startsWith('/v1/billing_portal/sessions'));
check('portal session created for the workspace customer and user redirected', plog.at(-1)?.body.includes('customer=cus_qa1') && !!pr.headers.get('x-action-redirect'), `${pr.status} ${pr.headers.get('x-action-redirect')}`);

// ---- second subscription scenario: buttons for other plans are still offered while subscribed
const bill2 = await get('/app/billing', ctok, SB);
const offers = parseForms(bill2.text).filter((f) => /Monthly|Annual/.test(f.text)).length;
check('while subscribed, billing page does not offer a second Checkout (would create a 2nd subscription)', offers === 0, `${offers} checkout forms shown to a paying customer`);
// simulate: user bought a 2nd subscription (sub_qa2, agency), then cancels the old one (sub_qa1) in the portal
await hook(ev('checkout.session.completed', { id: 'cs_y', object: 'checkout.session', mode: 'subscription', client_reference_id: ws.id, customer: 'cus_qa1', subscription: 'sub_qa2', metadata: { workspace_id: ws.id, plan: 'agency', interval: 'monthly' } }));
r = await hook(ev('customer.subscription.deleted', { id: 'sub_qa1', object: 'subscription', status: 'canceled', customer: 'cus_qa1', metadata: { workspace_id: ws.id, plan: 'studio' }, items: { data: [{ price: { id: 'price_sa' } }] } }));
const w4 = await W();
check('deleting an OLD subscription does not downgrade a workspace with another active subscription', w4.plan !== 'free', `plan=${w4.plan} sub=${w4.stripe_subscription_id} note=${r.body.note}`);

// subscription deleted (current one) -> free
await q(`update workspaces set plan='agency', stripe_subscription_id='sub_qa2', subscription_status='active' where id=$1`, [ws.id]);
r = await hook(ev('customer.subscription.deleted', { id: 'sub_qa2', object: 'subscription', status: 'canceled', customer: 'cus_qa1', metadata: { workspace_id: ws.id } }));
check('customer.subscription.deleted -> free', (await W()).plan === 'free', JSON.stringify(r.body));
// updated to unpaid -> free
await q(`update workspaces set plan='agency', stripe_subscription_id='sub_qa3', subscription_status='active' where id=$1`, [ws.id]);
r = await hook(ev('customer.subscription.updated', { id: 'sub_qa3', object: 'subscription', status: 'unpaid', customer: 'cus_qa1', metadata: { workspace_id: ws.id }, items: { data: [{ price: { id: 'price_am' } }] } }));
check('subscription.updated status=unpaid -> free', (await W()).plan === 'free');
// unknown workspace / unknown event types do not 500
r = await hook(ev('customer.subscription.updated', { id: 'sub_unknown', object: 'subscription', status: 'active', customer: 'cus_unknown', metadata: {} }));
check('event for unknown workspace -> 200 handled:false', r.status === 200 && r.body.handled === false, JSON.stringify(r.body));
r = await hook(ev('charge.refunded', { id: 'ch_1', object: 'charge' }));
check('unhandled event type -> 200 ignored', r.status === 200);
// forged metadata in a validly signed event cannot be produced by an attacker (needs secret) - covered above.

const subEv = await q(`select name from events where workspace_id=$1 and name in ('subscription_active','subscription_canceled','payment_failed')`, [ws.id]);
check('billing analytics events recorded', subEv.length >= 4, subEv.map((x) => x.name).join(','));
summary();
process.exit(0);
