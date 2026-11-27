// Positive control for t-auth-idor plus RSC-style (JS client) action calls with tampered args.
import { login, get, parseForms, callAction, q, check, summary } from './lib.mjs';
const [{ email, site_id }] = await q(`select u.email, s.id as site_id from sites s join workspaces w on w.id=s.workspace_id join users u on u.id=w.owner_id where s.name like 'B-%' order by s.created_at desc limit 1`);
const [{ id: siteA }] = await q(`select id from sites where name='A-site' order by created_at desc limit 1`);
const c = await login(email);
const sp = `/app/sites/${site_id}`;
const forms = parseForms((await get(sp, c)).text);
const idOf = (re) => JSON.parse(forms.find((f) => re.test(f.text)).hidden.find(([k]) => /:0$/.test(k))[1]).id;
const ROT = idOf(/Regenerate secret URL/), SNZ = idOf(/Snooze/), DEL = idOf(/Delete site/), ACC = idOf(/Accept current/);
const [s0] = await q(`select * from sites where id=$1`, [site_id]);
const [sa0] = await q(`select * from sites where id=$1`, [siteA]);
const origin = { }; // no Origin header => Next warns but allows (same as curl)
// tampered (A's site) via RSC call
let r = await callAction(ROT, [siteA], c, sp);
const [sa1] = await q(`select * from sites where id=$1`, [siteA]);
check('RSC call rotate on A site rejected', sa1.deploy_token === sa0.deploy_token, r.status);
r = await callAction(DEL, [siteA], c, sp);
check('RSC call delete on A site rejected', (await q(`select 1 from sites where id=$1`, [siteA])).length === 1, r.status);
// own site works
r = await callAction(ROT, [site_id], c, sp);
const [s1] = await q(`select * from sites where id=$1`, [site_id]);
check('control: own rotate works via RSC call', s1.deploy_token !== s0.deploy_token, r.status);
const [issue] = await q(`select id from issues where site_id=$1 and status='open'`, [site_id]);
r = await callAction(SNZ, [site_id, issue.id, 7], c, sp);
check('control: own snooze works via RSC call', (await q(`select status from issues where id=$1`, [issue.id]))[0].status === 'snoozed', r.status);
// snooze with NaN / huge days
await q(`update issues set status='open', snoozed_until=null where id=$1`, [issue.id]);
r = await callAction(SNZ, [site_id, issue.id, 'abc'], c, sp);
const [iss] = await q(`select status, snoozed_until from issues where id=$1`, [issue.id]);
check('snooze with non-numeric days handled gracefully (no 500)', r.status < 500, `${r.status} status=${iss.status}`);
r = await callAction(SNZ, [site_id, issue.id, 1e9], c, sp);
const [iss2] = await q(`select status, snoozed_until from issues where id=$1`, [issue.id]);
check('snooze days clamped to <=90', !iss2.snoozed_until || iss2.snoozed_until.getTime() - Date.now() <= 91 * 86400e3, String(iss2.snoozed_until));
// cross-site Origin (CSRF) on a server action
const cs = await fetch(`http://localhost:3200${sp}`, { method: 'POST', headers: { 'next-action': ROT, 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component', cookie: c, origin: 'https://evil.example' }, body: JSON.stringify([site_id]) });
const [s2] = await q(`select * from sites where id=$1`, [site_id]);
check('server action with cross-site Origin rejected (Next CSRF check)', s2.deploy_token === s1.deploy_token || false, cs.status);
summary();
process.exit(0);
