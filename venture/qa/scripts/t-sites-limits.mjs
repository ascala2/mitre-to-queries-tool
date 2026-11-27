// Area 4: add/edit/delete sites, server-side plan limits (sites, pages), invalid URLs, slack validation.
import { login, get, submitForm, parseForms, callAction, q, FIX, fixture, fixtureReset, check, summary, waitCrawl, BASE } from './lib.mjs';

const stamp = Date.now();
const U = `limits-${stamp}@example.com`;
const c = await login(U);
const [ws] = await q(`select w.* from workspaces w join users u on u.id=w.owner_id where u.email=$1`, [U]);
check('new workspace starts on agency_trial with 14-day trial', ws.plan === 'agency_trial' && Math.round((ws.trial_ends_at - Date.now()) / 86400e3) === 14, `${ws.plan} ${ws.trial_ends_at}`);

// Cache the add-site form once: the UI hides it at the limit, but an attacker can still POST it.
const addForm = parseForms((await get('/app/sites/new', c)).text).find((f) => f.names.includes('url'));
const addSite = async (url, extra = {}) => {
  const fd = new FormData();
  for (const [k, v] of addForm.hidden) fd.append(k, v);
  for (const [k, v] of Object.entries({ url, name: '', ...extra })) fd.append(k, v);
  const r = await fetch(BASE + '/app/sites/new', { method: 'POST', body: fd, headers: { cookie: c }, redirect: 'manual' });
  // App change after QA (L3 fix): rejected no-JS submissions now redirect back to the form with
  // ?error=<message> instead of returning state. Only a redirect to the new site counts as success.
  const loc = r.headers.get('location');
  const errMsg = loc && /[?&]error=/.test(loc) ? decodeURIComponent(new URL(loc, BASE).searchParams.get('error') ?? '') : '';
  // QA round 2: only a redirect to a newly created site counts as success (stricter than 'any redirect without ?error=').
  const created = loc && !errMsg && /\/app\/sites\/[0-9a-f-]{36}/.test(loc) ? loc : null;
  return { status: r.status, location: created, text: errMsg ? `role="alert">${errMsg}<` : await r.text() };
};
const errText = (r) => (r.text.match(/role="alert"[^>]*>([^<]+)/) ?? r.text.match(/"error":"([^"]+)"/) ?? [])[1] ?? '';

// invalid URLs (dev/test allow-list only allows localhost/127.0.0.1)
for (const bad of ['', 'ftp://example.com', 'javascript:alert(1)', 'http://', 'not a url at all', 'http://user:pass@127.0.0.1:4500/', 'file:///etc/passwd', 'http://exa mple.com']) {
  const r = await addSite(bad);
  check(`invalid URL rejected: ${JSON.stringify(bad)}`, !r.location, `${r.status} ${r.location ?? ''} ${errText(r)}`);
}

// sitemap on a different host
{
  const r = await addSite(FIX, { sitemapUrl: 'https://other.example.com/sitemap.xml' });
  check('sitemap on another host rejected', !r.location, errText(r));
}

// ---- site limit on Free: downgrade and try to add 2 sites
await q(`update workspaces set plan='free', trial_ends_at=null where id=$1`, [ws.id]);
const r1 = await addSite(FIX + '/?s=1');
check('free: first site allowed', !!r1.location, r1.location);
const r2 = await addSite(FIX + '/?s=2');
check('free: second site rejected server-side', !r2.location, errText(r2));
const [{ n: n1 }] = await q(`select count(*)::int n from sites where workspace_id=$1`, [ws.id]);
check('free: exactly 1 site in DB', n1 === 1, n1);

// race: delete and fire 6 parallel adds on free
await q(`delete from sites where workspace_id=$1`, [ws.id]);
const form = addForm;
const fire = (i) => {
  const fd = new FormData();
  for (const [k, v] of form.hidden) fd.append(k, v);
  fd.append('url', FIX + '/?race=' + i);
  fd.append('name', 'race' + i);
  return fetch(BASE + '/app/sites/new', { method: 'POST', body: fd, headers: { cookie: c }, redirect: 'manual' }).then((r) => r.status);
};
await Promise.all([0, 1, 2, 3, 4, 5].map(fire));
const [{ n: nRace }] = await q(`select count(*)::int n from sites where workspace_id=$1`, [ws.id]);
check('free: 6 concurrent add-site requests create at most 1 site (race)', nRace <= 1, `created ${nRace}`);

// ---- page cap: free = 100 pages
await q(`delete from sites where workspace_id=$1`, [ws.id]);
await fixtureReset();
await fixture({ extraPages: 180 });
const r3 = await addSite(FIX + '/');
const sid = r3.location.match(/sites\/([0-9a-f-]{36})/)[1];
const cr = await waitCrawl(sid, 0, 180_000);
const [{ fetched }] = await q(`select count(*)::int fetched from pages where crawl_id=$1 and status <> -1`, [cr.id]);
check('free: page cap of 100 enforced by crawler', fetched <= 100 && fetched >= 95, `fetched=${fetched} page_count=${cr.page_count} notes=${JSON.stringify(cr.notes)}`);
await fixture({ extraPages: 0 });

// ---- slack gating on free + validation on paid
const sp = `/app/sites/${sid}`;
const forms = parseForms((await get(sp, c)).text);
const settingsForm = forms.find((f) => f.names.includes('slackWebhookUrl'));
const settingsId = JSON.parse(settingsForm.hidden.find(([k]) => /:0$/.test(k))[1]).id;
const saveSettings = async (slack) => {
  const r = await submitForm(sp, c, (f) => f.names.includes('slackWebhookUrl'), { name: 'n', sitemapUrl: '', alertMinSeverity: 'warning', alertEmail: 'on', ignorePatterns: '', slackWebhookUrl: slack }, null).catch((e) => ({ err: e.message }));
  const [s] = await q(`select slack_webhook_url from sites where id=$1`, [sid]);
  return s.slack_webhook_url;
};
check('free: Slack webhook refused server-side', (await saveSettings('https://hooks.slack.com/services/T000/B000/XXXX')) === null);
await q(`update workspaces set plan='freelancer' where id=$1`, [ws.id]);
for (const bad of [
  'http://hooks.slack.com/services/T/B/X',
  'https://hooks.slack.com.evil.example/services/T/B/X',
  'https://evil.example/?https://hooks.slack.com/services/',
  'https://hooks.slack.com@evil.example/services/x',
  'https://hooks.slack.com:8443/services/T/B/X',
  'https://hooks.slack.com/api/x',
  'https://127.0.0.1/services/x',
]) {
  const v = await saveSettings(bad);
  check(`slack URL rejected: ${bad}`, v === null, v);
}
check('slack URL accepted: https://hooks.slack.com/services/T0/B0/abc', (await saveSettings('https://hooks.slack.com/services/T0/B0/abc')) === 'https://hooks.slack.com/services/T0/B0/abc');

// ---- freelancer: 5 sites
await q(`delete from sites where workspace_id=$1`, [ws.id]);
let okCount = 0;
for (let i = 0; i < 6; i++) if ((await addSite(FIX + '/?fl=' + i)).location) okCount++;
check('freelancer: 5 sites allowed, 6th rejected', okCount === 5, okCount);

// ---- delete
const [one] = await q(`select id from sites where workspace_id=$1 limit 1`, [ws.id]);
const dforms = parseForms((await get(`/app/sites/${one.id}`, c)).text);
const delId = JSON.parse(dforms.find((f) => /Delete site/.test(f.text)).hidden.find(([k]) => /:0$/.test(k))[1]).id;
await callAction(delId, [one.id], c, `/app/sites/${one.id}`);
check('delete removes the site and cascades', (await q(`select 1 from sites where id=$1`, [one.id])).length === 0 && (await q(`select 1 from crawls where site_id=$1`, [one.id])).length === 0);

// ---- downgrade with sites over limit: oldest stays active, others paused
await q(`update workspaces set plan='free' where id=$1`, [ws.id]);
const list = await q(`select id, created_at from sites where workspace_id=$1 order by created_at`, [ws.id]);
const dash = await get('/app', c);
const pausedShown = (dash.text.match(/[Pp]aused/g) ?? []).length;
check('dashboard indicates paused sites after downgrade', pausedShown > 0, `paused mentions=${pausedShown} sites=${list.length}`);
const hookRes = [];
for (const s of list) {
  const [t] = await q(`select deploy_token from sites where id=$1`, [s.id]);
  const r = await fetch(`${BASE}/api/hooks/deploy/${s.id}/${t.deploy_token}`, { method: 'POST' });
  hookRes.push(r.status);
}
check('deploy hook: oldest site accepted (202), others paused (402)', hookRes[0] === 202 && hookRes.slice(1).every((s) => s === 402), hookRes.join(','));
const add6 = await addSite(FIX + '/?after-downgrade');
check('cannot add a new site while over the Free limit', !add6.location);

console.log(JSON.stringify({ U, ws: ws.id }));
summary();
process.exit(0);
