// Area 3: auth (magic links, sessions, cookies) and cross-tenant access control (IDOR).
import { login, magicToken, verify, get, submitForm, q, FIX, BASE, check, summary, waitCrawl, sleep } from './lib.mjs';

const stamp = Date.now();
const A = `idor-a-${stamp}@example.com`;
const B = `idor-b-${stamp}@example.com`;

// ---------- magic link
{
  const tok = await magicToken(A);
  // GET of the verify page must not consume the token
  const g = await get(`/auth/verify?token=${tok}`);
  check('GET /auth/verify renders confirm page (200) and does not consume', g.status === 200);
  const [ml] = await q(`select used_at from magic_links where email=$1 order by created_at desc limit 1`, [A]);
  check('token still unused after GET', ml.used_at === null);
  const v1 = await verify(tok);
  check('first POST verify sets session + redirects to onboarding', v1.status === 303 && v1.cookie && /sites\/new\?welcome=1/.test(v1.location), v1.location);
  check('cookie flags: HttpOnly', /HttpOnly/i.test(v1.setCookie), v1.setCookie);
  check('cookie flags: SameSite=Lax', /SameSite=lax/i.test(v1.setCookie));
  check('cookie flags: Path=/', /Path=\//.test(v1.setCookie));
  check('cookie Secure NOT set when APP_URL is http (expected for local)', !/Secure/i.test(v1.setCookie));
  const v2 = await verify(tok);
  check('token is single-use (second POST -> /login?error=expired, no cookie)', v2.status === 303 && /error=expired/.test(v2.location) && !v2.cookie, v2.location);

  // expiry
  const tok2 = await magicToken(A);
  await q(`update magic_links set expires_at = now() - interval '1 second' where email=$1 and used_at is null`, [A]);
  const v3 = await verify(tok2);
  check('expired token rejected', /error=expired/.test(v3.location ?? '') && !v3.cookie, v3.location);

  // garbage token
  const v4 = await verify('x'.repeat(43));
  check('garbage token rejected', /error=expired/.test(v4.location ?? ''));

  // open redirect via next
  for (const nx of ['//evil.example', 'https://evil.example', '/\\evil.example', '/%2f%2fevil.example']) {
    const t = await magicToken(A);
    const v = await verify(t, BASE, nx);
    const loc = new URL(v.location);
    check(`next=${nx} stays on app origin`, loc.origin === new URL(BASE).origin, v.location);
  }

  // logout invalidates server-side
  const c = v1.cookie;
  const before = await get('/app', c);
  check('session works on /app', before.status === 200);
  const lo = await fetch(BASE + '/api/auth/logout', { method: 'POST', headers: { cookie: c }, redirect: 'manual' });
  check('logout returns 303 and clears cookie', lo.status === 303 && /is_session=;/.test(lo.headers.get('set-cookie') ?? ''), lo.headers.get('set-cookie'));
  const after = await get('/app', c);
  check('old session cookie rejected after logout (redirect to /login)', after.status === 307 || after.status === 303 || /\/login/.test(after.location ?? ''), `${after.status} ${after.location}`);

  // unauthenticated
  const un = await get('/app');
  check('unauthenticated /app redirects to /login', /\/login/.test(un.location ?? ''), `${un.status} ${un.location}`);
  const un2 = await get('/app/billing');
  check('unauthenticated /app/billing redirects to /login', /\/login/.test(un2.location ?? ''));

  // email rate limit (5/h per email)
  let last;
  const E = `rl-${stamp}@example.com`;
  for (let i = 0; i < 6; i++) {
    last = await fetch(BASE + '/api/auth/request', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.1.1.${i}` }, body: JSON.stringify({ email: E }) });
  }
  check('magic-link requests rate-limited per email (6th -> 429)', last.status === 429, last.status);

  const bad = await fetch(BASE + '/api/auth/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'not-an-email' }) });
  check('invalid email -> 400', bad.status === 400);
}

// ---------- IDOR
const ca = await login(A);
const cb = await login(B);
// A adds a site
const add = await submitForm('/app/sites/new', ca, (f) => f.names.includes('url'), { url: FIX, name: 'A-site' });
const siteA = add.location.match(/sites\/([0-9a-f-]{36})/)[1];
const addB = await submitForm('/app/sites/new', cb, (f) => f.names.includes('url'), { url: FIX + '/?b=1', name: 'B-site' });
const siteB = addB.location?.match(/sites\/([0-9a-f-]{36})/)?.[1];
check('both users can add a site', siteA && siteB, `${siteA} ${siteB}`);
await waitCrawl(siteA);
await waitCrawl(siteB);
// create an open issue on A's site
await q(
  `insert into issues (site_id, first_crawl_id, last_crawl_id, rule, severity, url, fingerprint, status) select $1, c.id, c.id,'title_removed','warning','${FIX}/about','title_removed|x','open' from crawls c where c.site_id=$1 limit 1`,
  [siteA],
);
const [issueA] = await q(`select id from issues where site_id=$1`, [siteA]);
const [sA0] = await q(`select * from sites where id=$1`, [siteA]);

for (const p of [`/app/sites/${siteA}`, `/app/sites/${siteA}/pages`]) {
  const r = await get(p, cb);
  check(`B GET ${p.replace(siteA, ':A')} -> 404`, r.status === 404, r.status);
  check(`B GET ${p.replace(siteA, ':A')} leaks nothing`, !r.text.includes('A-site') && !r.text.includes(sA0.deploy_token));
}
const dash = await get('/app', cb);
check('B dashboard does not list A site', !dash.text.includes('A-site'));

// Tamper bound args on B's own forms to target A's site
const sp = `/app/sites/${siteB}`;
const tamper = async (label, pick, bound, fields = {}) => {
  const r = await submitForm(sp, cb, pick, fields, bound);
  return r;
};
await tamper('accept baseline', (f) => f.text.includes('Accept current as baseline'), [siteA]);
await tamper('rotate deploy', (f) => f.text.includes('Regenerate secret URL'), [siteA]);
await tamper('settings', (f) => f.names.includes('slackWebhookUrl'), [siteA, '$undefined'], { name: 'PWNED', sitemapUrl: '', alertMinSeverity: 'off', ignorePatterns: '/**' });
await tamper('delete', (f) => f.text.includes('Delete site'), [siteA]);
const [sA1] = await q(`select * from sites where id=$1`, [siteA]);
check('tampered delete did not delete A site', !!sA1);
check('tampered rotate did not change A deploy token', sA1 && sA1.deploy_token === sA0.deploy_token);
check('tampered settings did not rename A site / change alerts', sA1 && sA1.name === 'A-site' && sA1.alert_min_severity === sA0.alert_min_severity);
check('tampered accept-baseline did not resolve A issue', (await q(`select status from issues where id=$1`, [issueA.id]))[0].status === 'open');

// snooze: B's site + A's issue id (requires an issue on B's site page to have the form; we craft from the accept form's action id is different, so inject issue into B)
await q(`insert into issues (site_id, first_crawl_id, last_crawl_id, rule, severity, url, fingerprint, status) select $1, c.id, c.id,'title_removed','warning','${FIX}/about?b','title_removed|y','open' from crawls c where c.site_id=$1 limit 1`, [siteB]);
const snz = await submitForm(sp, cb, (f) => /Snooze/.test(f.text), {}, [siteB, issueA.id, 7]);
check('snooze with B site + A issue id does not touch A issue', (await q(`select status from issues where id=$1`, [issueA.id]))[0].status === 'open', snz.status);
const snz2 = await submitForm(sp, cb, (f) => /Snooze/.test(f.text), {}, [siteA, issueA.id, 7]);
check('snooze with A site id rejected', (await q(`select status from issues where id=$1`, [issueA.id]))[0].status === 'open', snz2.status);

// Deploy hook: B's token on A's site
const hk = await fetch(`${BASE}/api/hooks/deploy/${siteA}/${(await q(`select deploy_token from sites where id=$1`, [siteB]))[0].deploy_token}`, { method: 'POST' });
check("B's deploy token cannot trigger A's site", hk.status === 404, hk.status);

// Checkout action tamper: plan values
const ck = await submitForm('/app/billing', cb, (f) => /Monthly/.test(f.text), {}, ['free', 'monthly'], '/app/billing');
const [wsB] = await q(`select w.* from workspaces w join users u on u.id=w.owner_id where u.email=$1`, [B]);
check('checkout with plan=free tampered is rejected (no plan change)', wsB.plan === 'agency_trial', `${ck.status}`);
const ck2 = await submitForm('/app/billing', cb, (f) => /Monthly/.test(f.text), {}, ['studio', 'weekly'], '/app/billing');
check('checkout with bad interval rejected', ck2.status >= 400 || !/mock-checkout/.test(ck2.location ?? ''), `${ck2.status} ${ck2.location}`);

// report token of A not reachable by B except via token; random token 404
const rnd = await get('/r/' + 'A'.repeat(32));
check('random report token -> 404', rnd.status === 404);

// instant-check result id enumeration
const ic = await get('/api/instant-check/00000000-0000-4000-8000-000000000000');
check('unknown instant check id -> 404', ic.status === 404);

console.log(JSON.stringify({ siteA, siteB, A, B }));
summary();
process.exit(0);
