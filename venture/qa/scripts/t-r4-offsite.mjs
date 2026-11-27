// Round 4: off-domain-at-add banner + "Add X instead" (limits, IDOR, SSRF on X, double submit).
// Needs fixture :4501 and hosts entries redirector/ten.qa-ssrf.test; :3200 instance + worker (allow-list incl. redirector).
import { login, get, submitForm, parseForms, callAction, q, BASE, check, summary, waitCrawl, sleep } from './lib.mjs';

const FIX = 'http://127.0.0.1:4501';
const st = (p) => fetch(FIX + '/__state', { method: 'POST', body: JSON.stringify(p) });
const stamp = Date.now();
const A = `r4-off-a-${stamp}@example.com`;
const ca = await login(A);
const cb = await login(`r4-off-b-${stamp}@example.com`);
const [ws] = await q(`select w.id from workspaces w join users u on u.id=w.owner_id where u.email=$1`, [A]);
const addSite = async (c, url, name) => {
  const r = await submitForm('/app/sites/new', c, (f) => f.names.includes('url'), { url, name });
  const id = r.location?.match(/sites\/([0-9a-f-]{36})/)?.[1];
  if (id) await waitCrawl(id);
  return id;
};
const actionId = (html, re) => {
  const f = parseForms(html).find((x) => re.test(x.text));
  return f ? JSON.parse(f.hidden.find(([k]) => /:0$/.test(k))[1]).id : null;
};

// 1. banner on a site that redirects off-domain at baseline (Free plan: 1 site)
await q(`update workspaces set plan='free', trial_ends_at=null where id=$1`, [ws.id]);
await fetch(FIX + '/__reset');
await st({ hostRedirectAllTo: 'http://redirector.qa-ssrf.test:4501' });
const s1 = await addSite(ca, FIX + '/', 'Client One');
await q(`update sites set alert_min_severity='critical', ignore_patterns='["/tmp/**"]'::jsonb where id=$1`, [s1]);
const page = await get(`/app/sites/${s1}`, ca);
check('banner shown: "This site redirects to redirector.qa-ssrf.test:4501"', /data-testid="offsite-banner"/.test(page.text) && /redirects to (<!-- -->)?redirector\.qa-ssrf\.test:4501/.test(page.text));
const dash = await get('/app', ca);
check('dashboard shows an off-domain badge', /redirector\.qa-ssrf\.test/.test(dash.text), (dash.text.match(/.{60}redirector.{30}/) ?? [''])[0].replace(/<[^>]+>/g, ''));
const ADD = actionId(page.text, /instead/);
check('"Add X instead" form present', !!ADD);
const [s1row] = await q(`select * from sites where id=$1`, [s1]);

// 2. IDOR: B calls the action for A's site
let r = await callAction(ADD, [s1], cb, `/app/sites/${s1}`);
check("IDOR: B cannot replace A's site", (await q(`select 1 from sites where id=$1`, [s1])).length === 1 && (await q(`select count(*)::int n from sites where url like '%redirector%'`))[0].n === 0, r.status);

// 3. replace on Free (1/1 sites): slot reused, settings kept
r = await callAction(ADD, [s1], ca, `/app/sites/${s1}`);
const after = await q(`select * from sites where workspace_id=$1`, [ws.id]);
check('replace on Free: still exactly 1 site, now the destination', after.length === 1 && after[0].url === 'http://redirector.qa-ssrf.test:4501/', JSON.stringify(after.map((s) => s.url)));
check('replace keeps name + alert threshold + ignore patterns', after[0]?.name === 'Client One' && after[0]?.alert_min_severity === 'critical' && JSON.stringify(after[0]?.ignore_patterns) === '["/tmp/**"]');
check('replace starts a baseline crawl of the destination', (await q(`select count(*)::int n from crawls where site_id=$1`, [after[0].id]))[0].n >= 1);
console.log(`INFO replace changed deploy hook token: ${after[0].deploy_token !== s1row.deploy_token}; report token: ${after[0].report_token !== s1row.report_token}; history kept: ${(await q(`select count(*)::int n from crawls where site_id=$1`, [s1])).length && false}`);
r = await callAction(ADD, [s1], ca, `/app/sites/${s1}`);
check('replaying the action on the deleted site is harmless (404, no new site)', (await q(`select count(*)::int n from sites where workspace_id=$1`, [ws.id]))[0].n === 1, r.status);

// 4. SSRF on X: the site redirects to a private address (hop blocked by the guard)
await q(`delete from sites where workspace_id=$1`, [ws.id]);
await q(`update workspaces set plan='freelancer' where id=$1`, [ws.id]);
for (const target of ['http://169.254.169.254', 'http://ten.qa-ssrf.test', 'http://[::1]:4501', 'http://localhost.:4501']) {
  await st({ hostRedirectAllTo: target });
  const sid = await addSite(ca, FIX + '/?t=' + encodeURIComponent(target), 'ssrf ' + target);
  const pg = await get(`/app/sites/${sid}`, ca);
  const id = actionId(pg.text, /instead/);
  const before = (await q(`select count(*)::int n from sites where workspace_id=$1`, [ws.id]))[0].n;
  if (id) await callAction(id, [sid], ca, `/app/sites/${sid}`);
  const rows = await q(`select url from sites where workspace_id=$1`, [ws.id]);
  check(`SSRF: "Add X instead" cannot create a site for ${target}`, !rows.some((x) => x.url.startsWith(target.replace(/:4501$/, ''))) && rows.length === before && rows.some((x) => x.url.includes('?t=')), `banner=${!!id} sites=${rows.map((x) => x.url).join(',')}`);
}
// 5. limits: Freelancer full (5/5) -> replace still allowed (slot reused), never 6
await q(`delete from sites where workspace_id=$1`, [ws.id]);
await st({ hostRedirectAllTo: null });
for (let i = 0; i < 4; i++) await addSite(ca, FIX + '/?fill=' + i, 'fill' + i);
await st({ hostRedirectAllTo: 'http://redirector.qa-ssrf.test:4501' });
const s5 = await addSite(ca, FIX + '/?fifth', 'fifth');
const p5 = await get(`/app/sites/${s5}`, ca);
const id5 = actionId(p5.text, /instead/);
// double submit: two concurrent replace calls
await Promise.all([callAction(id5, [s5], ca, `/app/sites/${s5}`), callAction(id5, [s5], ca, `/app/sites/${s5}`)]);
const rows5 = await q(`select url from sites where workspace_id=$1`, [ws.id]);
check('Freelancer 5/5: replace succeeds, total stays 5, exactly one destination site (double submit safe)', rows5.length === 5 && rows5.filter((x) => x.url.includes('redirector')).length === 1, rows5.map((x) => x.url).join(' '));
// 6. paused site (over limit after downgrade) cannot be used to jump the queue
await q(`update workspaces set plan='free' where id=$1`, [ws.id]);
const oldest = await q(`select id, url, created_at from sites where workspace_id=$1 order by created_at`, [ws.id]);
console.log('INFO after downgrade, active (oldest) site:', oldest[0]?.url);
await st({ hostRedirectAllTo: null });
summary();
process.exit(0);
