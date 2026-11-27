// Round 4 over HTTP (:3200 APP_ENV=test + worker): lifecycle emails through the worker, signed
// preferences / one-click unsubscribe, and /deploy-mistakes double opt-in capture.
import { login, submitForm, q, BASE, FIX, check, summary, waitCrawl, sleep, fixtureReset } from './lib.mjs';

const stamp = Date.now();
const mails = (email, like = '%') => q(`select subject, text, html from dev_emails where "to"=$1 and subject like $2 order by created_at`, [email.toLowerCase(), like]);
const waitMail = async (email, like, ms = 20000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const m = await mails(email, like);
    if (m.length) return m;
    await sleep(300);
  }
  return [];
};

// ---------- lifecycle through the worker
await fixtureReset();
const A = `r4-life-${stamp}@example.com`;
const ca = await login(A);
const welcome = await waitMail(A, 'Welcome to%');
check('day 0: welcome email arrives via the worker', welcome.length === 1, welcome.map((m) => m.subject).join(' | '));
check('welcome nudges the deploy hook', /deploy/i.test(welcome[0]?.text ?? ''));
await login(A); // second sign-in
await sleep(2500);
check('second sign-in: no second welcome', (await mails(A, 'Welcome to%')).length === 1);
const add = await submitForm('/app/sites/new', ca, (f) => f.names.includes('url'), { url: FIX + '/', name: 'r4-first' });
const sid = add.location.match(/sites\/([0-9a-f-]{36})/)[1];
await waitCrawl(sid);
const first = await waitMail(A, 'First check of%');
check('first check email after the first baseline', first.length === 1, first.map((m) => m.subject).join(' | '));
const add2 = await submitForm('/app/sites/new', ca, (f) => f.names.includes('url'), { url: FIX + '/?second', name: 'r4-second' });
await waitCrawl(add2.location.match(/sites\/([0-9a-f-]{36})/)[1]);
await sleep(1500);
check('second site baseline: no second first-check email', (await mails(A, 'First check of%')).length === 1);
// redeliver the welcome job (simulated pg-boss retry): still one email
const [ws] = await q(`select w.id, u.id uid from workspaces w join users u on u.id=w.owner_id where u.email=$1`, [A]);
await q(`insert into pgboss.job (name, data) values ('lifecycle-email', $1::jsonb)`, [JSON.stringify({ kind: 'welcome', workspaceId: ws.id, key: `welcome:${ws.id}` })]).catch((e) => console.log('INFO could not inject job:', e.message));
await sleep(3000);
check('redelivered welcome job: still exactly one welcome', (await mails(A, 'Welcome to%')).length === 1);

// ---------- preferences + unsubscribe
const link = (welcome[0]?.text ?? '').match(/(https?:\/\/[^\s]+\/email\/preferences\?u=([0-9a-f-]{36})&t=([0-9a-f]+))/);
check('welcome contains a signed preferences link', !!link, link?.[1]);
const [, prefsUrl, uid, tok] = link;
const B = `r4-other-${stamp}@example.com`;
await login(B);
const otherWelcome = await waitMail(B, 'Welcome to%');
const [, , uidB, tokB] = (otherWelcome[0]?.text ?? '').match(/(https?:\/\/[^\s]+\/email\/preferences\?u=([0-9a-f-]{36})&t=([0-9a-f]+))/) ?? [];
const g = async (u, t) => (await fetch(`${BASE}/email/preferences?u=${u}&t=${t}`)).status;
check('preferences page opens with the signed link', (await g(uid, tok)) === 200);
check('preferences: tampered token -> 404', (await g(uid, tok.slice(0, -1) + (tok.endsWith('0') ? '1' : '0'))) === 404);
check("preferences: other user's token with my id -> 404", (await g(uid, tokB)) === 404);
check('preferences: my token with other user id -> 404', (await g(uidB, tok)) === 404);
check('preferences: missing token -> 404', (await g(uid, '')) === 404);
const pagehtml = await (await fetch(prefsUrl)).text();
check('preferences page is noindex and shows only this user', /noindex/.test(pagehtml) && pagehtml.includes(A) && !pagehtml.includes(B));
const postPrefs = (u, t, on) => {
  const fd = new URLSearchParams({ u, t });
  if (on) fd.set('lifecycle', 'on');
  return fetch(`${BASE}/api/email/preferences`, { method: 'POST', body: fd, redirect: 'manual' });
};
let r = await postPrefs(uidB, tok, false);
check("POST prefs with someone else's id + my token -> 400, no change", r.status === 400 && (await q(`select lifecycle_emails from users where id=$1`, [uidB]))[0].lifecycle_emails === true, r.status);
r = await postPrefs(uid, tok, false);
check('POST prefs (signed) turns product emails off', r.status === 303 && (await q(`select lifecycle_emails from users where id=$1`, [uid]))[0].lifecycle_emails === false);
r = await postPrefs(uid, tok, true);
check('replaying the signed form toggles back on (link is a standing credential by design)', (await q(`select lifecycle_emails from users where id=$1`, [uid]))[0].lifecycle_emails === true);
const unsub = (u, t, method = 'POST') => fetch(`${BASE}/api/email/unsubscribe?u=${u}&t=${t}`, { method, body: method === 'POST' ? 'List-Unsubscribe=One-Click' : undefined, headers: method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {}, redirect: 'manual' });
r = await unsub(uid, tokB);
check("one-click unsubscribe with other user's token -> 400", r.status === 400);
r = await unsub(uidB, tok);
check('one-click unsubscribe with mismatched id -> 400, other user unaffected', r.status === 400 && (await q(`select lifecycle_emails from users where id=$1`, [uidB]))[0].lifecycle_emails === true);
r = await unsub(uid, tok, 'GET');
check('GET on one-click endpoint does not unsubscribe (link scanners)', (await q(`select lifecycle_emails from users where id=$1`, [uid]))[0].lifecycle_emails === true, `GET status ${r.status}`);
r = await unsub(uid, tok);
check('RFC 8058 one-click POST unsubscribes (200)', r.status === 200 && (await q(`select lifecycle_emails from users where id=$1`, [uid]))[0].lifecycle_emails === false, r.status);
r = await unsub(uid, tok);
check('one-click replay is idempotent (200, still off)', r.status === 200 && (await q(`select lifecycle_emails from users where id=$1`, [uid]))[0].lifecycle_emails === false);
// opted-out: next lifecycle email (first check for a NEW workspace owner is per workspace; use a direct site add on another workspace)
const C = `r4-optout-${stamp}@example.com`;
const cc = await login(C);
const cWelcome = await waitMail(C, 'Welcome to%');
const [, , uidC, tokC] = (cWelcome[0]?.text ?? '').match(/(https?:\/\/[^\s]+\/email\/preferences\?u=([0-9a-f-]{36})&t=([0-9a-f]+))/) ?? [];
await unsub(uidC, tokC);
const addC = await submitForm('/app/sites/new', cc, (f) => f.names.includes('url'), { url: FIX + '/?c', name: 'r4-optout-site' });
await waitCrawl(addC.location.match(/sites\/([0-9a-f-]{36})/)[1]);
await sleep(1500);
check('after one-click unsubscribe: no first-check email', (await mails(C, 'First check of%')).length === 0);
check('after unsubscribe: sign-in links still delivered', (await (async () => { await login(C); return (await mails(C, '%sign-in link%')).length >= 2; })()));

// ---------- /deploy-mistakes double opt-in
const sub = (email, ip, back = '/deploy-mistakes') =>
  fetch(`${BASE}/api/subscribe`, { method: 'POST', body: new URLSearchParams({ email, back }), headers: { 'x-forwarded-for': ip }, redirect: 'manual' }).then((x) => ({ status: x.status, loc: x.headers.get('location') ?? '' }));
const E = `r4-sub-${stamp}@example.com`;
let s = await sub(E, '198.51.100.31');
check('subscribe -> 303 back to page with check-email', s.status === 303 && /subscribed=check-email/.test(s.loc), s.loc);
const conf = await mails(E);
check('exactly one confirmation email', conf.length === 1, conf.map((m) => m.subject).join('|'));
const ctoken = (conf[0]?.text ?? '').match(/subscribe\/confirm\?token=([A-Za-z0-9_-]+)/)?.[1];
const [pending] = await q(`select status from subscribers where email=$1`, [E]);
check('stored as pending before confirmation', pending?.status === 'pending');
const gconf = await fetch(`${BASE}/subscribe/confirm?token=${ctoken}`);
check('GET confirm link renders a button and does NOT confirm (scanner-safe)', gconf.status === 200 && (await q(`select status from subscribers where email=$1`, [E]))[0].status === 'pending');
const pc = (t) => fetch(`${BASE}/api/subscribe/confirm`, { method: 'POST', body: new URLSearchParams({ token: t }), redirect: 'manual' }).then((x) => x.headers.get('location') ?? '');
check('POST confirm -> confirmed', /done=1/.test(await pc(ctoken)) && (await q(`select status from subscribers where email=$1`, [E]))[0].status === 'confirmed');
check('confirm token is single-use', /invalid=1/.test(await pc(ctoken)));
check('garbage confirm token rejected', /invalid=1/.test(await pc('x'.repeat(43))) && /invalid=1/.test(await pc('')));
// enumeration: confirmed vs unknown address
const known = await sub(E, '198.51.100.32');
const fresh = await sub(`r4-unknown-${stamp}@example.com`, '198.51.100.33');
check('no enumeration: response for an already-confirmed address == for a new address', known.loc.replace(/\?.*/, '') === fresh.loc.replace(/\?.*/, '') && known.loc.split('?')[1] === fresh.loc.split('?')[1], `known=${known.loc.split('?')[1]} new=${fresh.loc.split('?')[1]}`);
// unconfirmed never emailed again
const P = `r4-pending-${stamp}@example.com`;
await sub(P, '198.51.100.34');
await sleep(2000);
check('unconfirmed address: only the one confirmation email', (await mails(P)).length === 1);
// per-email cap (3/day) and per-IP cap (5/hour)
for (let i = 0; i < 4; i++) await sub(P, `198.51.100.${40 + i}`);
check('per-email cap: at most 3 confirmation emails/day to one address', (await mails(P)).length <= 3, `${(await mails(P)).length} emails`);
const ipRes = [];
for (let i = 0; i < 7; i++) ipRes.push(await sub(`r4-ip-${stamp}-${i}@example.com`, '198.51.100.99'));
const blocked = ipRes.findIndex((x) => /subscribeError/.test(x.loc));
check('per-IP cap: 6th signup from one IP blocked', blocked === 5, ipRes.map((x) => (/subscribeError/.test(x.loc) ? 'E' : 'ok')).join(','));
// injection / redirect
const inj = await sub(`"><img src=x onerror=alert(1)>@x.co`, '198.51.100.120');
check('HTML in email rejected', /subscribeError/.test(inj.loc), inj.loc);
const ev = await sub(`r4-redir-${stamp}@example.com`, '198.51.100.121', '//evil.example/x');
check('back=//evil -> stays on app origin', new URL(ev.loc).origin === new URL(BASE).origin, ev.loc);
const ev2 = await sub(`r4-redir2-${stamp}@example.com`, '198.51.100.122', 'https://evil.example/');
check('back=https://evil -> stays on app origin', new URL(ev2.loc).origin === new URL(BASE).origin, ev2.loc);
const refl = await (await fetch(`${BASE}/deploy-mistakes?subscribeError=${encodeURIComponent('<script>alert(1)</script>')}`)).text();
check('subscribeError param is not reflected as HTML', !refl.includes('<script>alert(1)</script>'));
const reflText = refl.includes('&lt;script&gt;alert(1)&lt;/script&gt;') || refl.includes('alert(1)');
console.log(`INFO subscribeError query text is ${reflText ? 'reflected (escaped) on the page: arbitrary-message content injection' : 'not reflected'}`);
// subscriber unsubscribe
const [{ id: subId }] = await q(`select id from subscribers where email=$1`, [E]);
const ulink = (conf[0]?.text ?? '').match(/subscribe\/unsubscribe\?s=([0-9a-f-]{36})&t=([0-9a-f]+)/);
const us = (sId, t) => fetch(`${BASE}/api/subscribe/unsubscribe?s=${sId}&t=${t}`, { method: 'POST', redirect: 'manual' }).then((x) => x.headers.get('location') ?? '');
const [{ id: otherSubId }] = await q(`select id from subscribers where email=$1`, [P]);
check('subscriber unsubscribe: other subscriber id with my token -> invalid', /invalid=1/.test(await us(otherSubId, ulink[2])) && (await q(`select status from subscribers where id=$1`, [otherSubId]))[0].status === 'pending');
check('subscriber unsubscribe: signed one-click works', ulink && ulink[1] === subId && /done=1/.test(await us(subId, ulink[2])) && (await q(`select status from subscribers where id=$1`, [subId]))[0].status === 'unsubscribed');
const gu = await fetch(`${BASE}/subscribe/unsubscribe?s=${otherSubId}&t=${ulink[2]}`);
check('GET unsubscribe page does not unsubscribe', (await q(`select status from subscribers where id=$1`, [otherSubId]))[0].status === 'pending', `GET ${gu.status}`);
const evs = await q(`select name, count(*)::int n from events where name like 'subscribe_%' group by 1`);
console.log('INFO subscribe events:', JSON.stringify(evs));
summary();
process.exit(0);
