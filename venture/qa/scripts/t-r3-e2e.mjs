// Round 3 end-to-end through the real worker: a monitored site starts redirecting everything to another
// domain. Expect one CRITICAL site_redirects_offsite, one digest, dedup on the next crawl, no pages
// stored for the other domain, and auto-resolve when the redirect is removed.
// Needs: fixture on :4501, hosts entry redirector.qa-ssrf.test, worker SSRF_TEST_ALLOW_HOSTS incl. that host.
import { login, submitForm, q, BASE, check, summary, waitCrawl, digestsFor } from './lib.mjs';

const FIX = 'http://127.0.0.1:4501';
const st = (p) => fetch(FIX + '/__state', { method: 'POST', body: JSON.stringify(p) });
await fetch(FIX + '/__reset');
const U = `r3-${Date.now()}@example.com`;
const c = await login(U);
const add = await submitForm('/app/sites/new', c, (f) => f.names.includes('url'), { url: FIX + '/', name: 'r3-site' });
const sid = add.location.match(/sites\/([0-9a-f-]{36})/)[1];
let n = 0;
await waitCrawl(sid, n++);
const [{ deploy_token: tok }] = await q(`select deploy_token from sites where id=$1`, [sid]);
// Round 4: only real digests (subject format from buildDigest); lifecycle emails are excluded.
const digests = async () => digestsFor(U, 'r3-site');
const deploy = async () => {
  const r = await fetch(`${BASE}/api/hooks/deploy/${sid}/${tok}`, { method: 'POST' });
  if (r.status !== 202) throw new Error('deploy ' + r.status + ' ' + (await r.text()));
  return waitCrawl(sid, n++);
};
await st({ hostRedirectAllTo: 'http://redirector.qa-ssrf.test:4501' });
const cr = await deploy();
const fresh = await q(`select rule, severity, url, after from issues where first_crawl_id=$1`, [cr.id]);
const off = fresh.filter((i) => i.rule === 'site_redirects_offsite');
check('one CRITICAL site_redirects_offsite issue', off.length === 1 && off[0].severity === 'critical', JSON.stringify(off));
console.log('INFO new issues:', fresh.map((i) => `${i.severity}:${i.rule}`).join(' '));
const otherHostPages = await q(`select count(*)::int n from pages where crawl_id=$1 and url like '%redirector.qa-ssrf.test%'`, [cr.id]);
check('no silent re-home: no pages stored for the other domain', otherHostPages[0].n === 0, `${otherHostPages[0].n}`);
let d = await digests();
check('exactly one digest, flagged critical, names the new host', d.length === 1 && /^\[Critical\]/.test(d[0].subject) && d[0].text.includes('redirector.qa-ssrf.test'), d.map((x) => x.subject).join(' | '));
console.log('INFO digest first lines:\n' + (d[0]?.text ?? '').split('\n').slice(0, 5).join('\n'));
await deploy();
check('second crawl with same redirect: no new digest (deduped)', (await digests()).length === 1);
await st({ hostRedirectAllTo: null });
await deploy();
const open = await q(`select rule from issues where site_id=$1 and status<>'resolved'`, [sid]);
check('redirect removed: site_redirects_offsite auto-resolves', !open.some((i) => i.rule === 'site_redirects_offsite'), open.map((i) => i.rule).join(','));
const sp = await (await fetch(`${BASE}/app/sites/${sid}`, { headers: { cookie: c } })).text();
summary();
process.exit(0);
