// Area 7 + 8: diff rules end-to-end through the worker, digests, noise controls, deploy webhook.
import { login, get, parseForms, callAction, submitForm, q, FIX, BASE, fixture, fixtureReset, check, summary, waitCrawl, sleep, digestsFor } from './lib.mjs';

const stamp = Date.now();
const U = `diff-${stamp}@example.com`;
const c = await login(U);
const [ws] = await q(`select w.* from workspaces w join users u on u.id=w.owner_id where u.email=$1`, [U]);

// Round 4: only real digests (subject format from buildDigest); lifecycle emails are excluded.
const digests = async () => digestsFor(U, 'diff-site');
const openIssues = async (sid) => q(`select rule, severity, url, status from issues where site_id=$1 and status<>'resolved' order by severity, rule, url`, [sid]);
const newIssuesOf = async (crawlId) => q(`select rule, severity, url from issues where first_crawl_id=$1 order by severity, rule, url`, [crawlId]);
const fmt = (rows) => rows.map((r) => `${r.severity}:${r.rule}${r.url ? '@' + new URL(r.url).pathname : ''}`).join(' ');

// Baseline: /about already noindex (X-Robots-Tag), /blog/post-1 already 404, 3 extra pages.
await fixtureReset();
await fixture({ noindexHeader: true, status404: true, extraPages: 3 });
const add = await submitForm('/app/sites/new', c, (f) => f.names.includes('url'), { url: FIX + '/', name: 'diff-site' });
const sid = add.location.match(/sites\/([0-9a-f-]{36})/)[1];
let crawl = await waitCrawl(sid, 0);
let n = 1;
check('baseline crawl done', crawl.status === 'done', `${crawl.status} pages=${crawl.page_count}`);
check('no issues on first crawl', (await openIssues(sid)).length === 0);
check('no digest on first crawl', (await digests()).length === 0);

const [site] = await q(`select * from sites where id=$1`, [sid]);
let token = site.deploy_token;
const deploy = async () => {
  const r = await fetch(`${BASE}/api/hooks/deploy/${sid}/${token}`, { method: 'POST' });
  const body = await r.json();
  if (r.status !== 202) return { status: r.status, body };
  const cr = await waitCrawl(sid, n++);
  return { status: r.status, body, crawl: cr };
};

// Re-crawl with unchanged state: pre-existing noindex/404 must not alert.
let d = await deploy();
check('deploy hook accepted (202)', d.status === 202, JSON.stringify(d.body));
check('unchanged site: no new issues (baseline noindex/404 pages do not alert)', (await newIssuesOf(d.crawl.id)).length === 0, fmt(await newIssuesOf(d.crawl.id)));
check('unchanged site: no digest', (await digests()).length === 0);

// Round 1: many regressions at once
await fixture({
  noindexMeta: true,
  status5xx: true,
  metaRemoved: true,
  hreflangRemoved: true,
  redirectContact: true,
  sitemap: false,
  robots: 'User-agent: *\nDisallow: /private/\nDisallow: /product\n',
  override: { '/extra/0': 404, '/extra/1': 500, '/extra/2': 403 },
});
d = await deploy();
const r1 = await newIssuesOf(d.crawl.id);
console.log('INFO round1 new issues:', fmt(r1));
const has = (rows, sev, rule, path) => rows.some((r) => r.severity === sev && r.rule === rule && (path === undefined ? r.url === null : r.url && new URL(r.url).pathname === path));
check('CRITICAL noindex_added on / (meta robots)', has(r1, 'critical', 'noindex_added', '/'));
check('CRITICAL page_5xx on /pricing', has(r1, 'critical', 'page_5xx', '/pricing'));
check('CRITICAL page_5xx on /extra/1', has(r1, 'critical', 'page_5xx', '/extra/1'));
check('CRITICAL robots_blocks_page on /product', has(r1, 'critical', 'robots_blocks_page', '/product'));
check('CRITICAL sitemap_disappeared', has(r1, 'critical', 'sitemap_disappeared'));
check('WARNING page_404 on /extra/0 (previously 200)', has(r1, 'warning', 'page_404', '/extra/0'));
check('WARNING page_4xx on /extra/2 (403)', has(r1, 'warning', 'page_4xx', '/extra/2'));
check('WARNING meta_description_removed on /', has(r1, 'warning', 'meta_description_removed', '/'));
check('WARNING hreflang_removed on /', has(r1, 'warning', 'hreflang_removed', '/'));
check('WARNING page_redirects on /contact', has(r1, 'warning', 'page_redirects', '/contact'));
check('no alert for /about (already noindex at baseline)', !r1.some((r) => r.url?.endsWith('/about')));
check('no alert for /blog/post-1 (already 404 at baseline)', !r1.some((r) => r.url?.endsWith('/blog/post-1')));
let dg = await digests();
check('exactly one digest for the crawl', dg.length === 1, dg.map((x) => x.subject).join(' | '));
check('digest subject flags critical', /^\[Critical\]/.test(dg[0]?.subject ?? ''), dg[0]?.subject);
console.log('INFO digest text:\n' + (dg[0]?.text ?? '').split('\n').slice(0, 30).join('\n'));

// Round 1b: same state -> deduped, no new digest
d = await deploy();
check('same regressions again: no new issues (deduped)', (await newIssuesOf(d.crawl.id)).length === 0, fmt(await newIssuesOf(d.crawl.id)));
check('same regressions again: still one digest total', (await digests()).length === 1);

// Round 2: revert round 1, introduce canonical host change, JSON-LD invalid, title removal on an indexable page, X-Robots-Tag on an indexable page
await fixtureReset();
await fixture({ noindexHeader: true, status404: true, extraPages: 3, canonicalOtherHost: true, jsonldBroken: true, override: { '/extra/0': { xrobots: 'noindex' }, '/extra/1': { title: null } } });
d = await deploy();
const r2 = await newIssuesOf(d.crawl.id);
console.log('INFO round2 new issues:', fmt(r2));
check('round-1 issues auto-resolved', !(await openIssues(sid)).some((r) => ['page_5xx', 'sitemap_disappeared', 'robots_blocks_page', 'noindex_added'].includes(r.rule) && r.url?.endsWith('/pricing')));
check('CRITICAL canonical_host_changed on /pricing', has(r2, 'critical', 'canonical_host_changed', '/pricing'));
check('CRITICAL noindex_added via X-Robots-Tag on /extra/0', has(r2, 'critical', 'noindex_added', '/extra/0'));
check('WARNING jsonld_invalid on /product', has(r2, 'warning', 'jsonld_invalid', '/product'));
check('WARNING title_removed on /extra/1', has(r2, 'warning', 'title_removed', '/extra/1'));
check('second digest sent', (await digests()).length === 2);

// Round 3: robots Disallow: /
await fixture({ robots: 'User-agent: *\nDisallow: /\n' });
d = await deploy();
const r3 = await newIssuesOf(d.crawl.id);
console.log('INFO round3 new issues:', fmt(r3));
check('CRITICAL robots_blocks_root', has(r3, 'critical', 'robots_blocks_root'));
const open3 = await openIssues(sid);
console.log('INFO open issues while site blocked:', fmt(open3));
check('robots-blocked pages: earlier page issues are not silently auto-resolved while unverifiable', open3.some((r) => r.rule === 'canonical_host_changed'), 'canonical_host_changed still open? ' + open3.some((r) => r.rule === 'canonical_host_changed'));
await fixture({ robots: 'User-agent: *\nDisallow: /private/\n\nSitemap: /sitemap.xml\n' });
d = await deploy();
const r3b = await newIssuesOf(d.crawl.id);
console.log('INFO after unblocking robots, new issues:', fmt(r3b));

// --- Noise controls
const sp = `/app/sites/${sid}`;
const forms = parseForms((await get(sp, c)).text);
const aid = (re) => JSON.parse(forms.find((f) => re.test(f.text)).hidden.find(([k]) => /:0$/.test(k))[1]).id;
const issuesNow = await q(`select id, rule, url from issues where site_id=$1 and status='open'`, [sid]);
// snooze canonical issue
const canon = issuesNow.find((i) => i.rule === 'canonical_host_changed');
await callAction(aid(/Snooze/), [sid, canon.id, 7], c, sp);
const before = (await digests()).length;
d = await deploy();
const [canonAfter] = await q(`select status from issues where id=$1`, [canon.id]);
check('snoozed issue stays snoozed while problem persists', canonAfter.status === 'snoozed', canonAfter.status);
check('snoozed issue does not re-alert', (await digests()).length === before);
// expire snooze -> should reopen without a fresh digest
await q(`update issues set snoozed_until=now()-interval '1 minute' where id=$1`, [canon.id]);
d = await deploy();
const [canonExp] = await q(`select status from issues where id=$1`, [canon.id]);
check('expired snooze reopens the issue', canonExp.status === 'open', canonExp.status);

// ignore pattern: /extra/** -> extra issues resolve and don't come back
const ign = await submitForm(sp, c, (f) => f.names.includes('ignorePatterns'), { name: 'diff-site', sitemapUrl: '', alertMinSeverity: 'warning', alertEmail: 'on', slackWebhookUrl: '', ignorePatterns: '/extra/**' }).catch((e) => ({ err: e.message }));
const [s2] = await q(`select ignore_patterns from sites where id=$1`, [sid]);
check('ignore pattern saved', JSON.stringify(s2.ignore_patterns) === '["/extra/**"]', JSON.stringify(s2.ignore_patterns));
d = await deploy();
const extraOpen = (await openIssues(sid)).filter((r) => r.url?.includes('/extra/'));
check('ignored URLs produce no open issues', extraOpen.length === 0, fmt(extraOpen));
await fixture({ override: { '/extra/0': { xrobots: 'noindex' }, '/extra/1': { title: null }, '/extra/2': 500 } });
const bd = (await digests()).length;
d = await deploy();
check('new problem on an ignored URL does not alert', (await newIssuesOf(d.crawl.id)).filter((r) => r.url?.includes('/extra/')).length === 0 && (await digests()).length === bd);

// accept baseline
await callAction(aid(/Accept current as baseline/), [sid], c, sp);
const [s3] = await q(`select baseline_crawl_id from sites where id=$1`, [sid]);
check('accept baseline switches baseline to latest crawl', s3.baseline_crawl_id === d.crawl.id);
check('accept baseline resolves open issues', (await openIssues(sid)).length === 0);
d = await deploy();
check('after accept: unchanged site yields no issues', (await newIssuesOf(d.crawl.id)).length === 0, fmt(await newIssuesOf(d.crawl.id)));

// alert threshold critical: a warning-only change must not email
await submitForm(sp, c, (f) => f.names.includes('ignorePatterns'), { name: 'diff-site', sitemapUrl: '', alertMinSeverity: 'critical', alertEmail: 'on', slackWebhookUrl: '', ignorePatterns: '/extra/**' }).catch(() => {});
await fixture({ redirectContact: true });
const bd2 = (await digests()).length;
d = await deploy();
check('threshold=critical: warning-only crawl sends no digest', (await digests()).length === bd2 && (await newIssuesOf(d.crawl.id)).some((r) => r.rule === 'page_redirects'));

// ---- Deploy webhook security
const wrong = await fetch(`${BASE}/api/hooks/deploy/${sid}/${token.slice(0, -1)}${token.endsWith('x') ? 'y' : 'x'}`, { method: 'POST' });
check('wrong deploy token -> 404', wrong.status === 404);
const shortTok = await fetch(`${BASE}/api/hooks/deploy/${sid}/a`, { method: 'POST' });
check('short token -> 404 (no length-mismatch crash)', shortTok.status === 404);
const getHook = await fetch(`${BASE}/api/hooks/deploy/${sid}/${token}`);
check('GET on hook -> 405', getHook.status === 405);
// rotate
await callAction(aid(/Regenerate secret URL/), [sid], c, sp);
const [s4] = await q(`select deploy_token from sites where id=$1`, [sid]);
const old = await fetch(`${BASE}/api/hooks/deploy/${sid}/${token}`, { method: 'POST' });
check('regenerated token: old URL rejected', old.status === 404 && s4.deploy_token !== token, old.status);
token = s4.deploy_token;
// rate cap on free: 1/day
await q(`update workspaces set plan='free', trial_ends_at=null where id=$1`, [ws.id]);
await q(`delete from rate_limits where key like 'deploy:%'`);
const a1 = await fetch(`${BASE}/api/hooks/deploy/${sid}/${token}`, { method: 'POST' });
await waitCrawl(sid, n++);
const a2 = await fetch(`${BASE}/api/hooks/deploy/${sid}/${token}`, { method: 'POST' });
check('free plan: 1 deploy crawl/day, 2nd -> 429', a1.status === 202 && a2.status === 429, `${a1.status},${a2.status} ${a2.headers.get('retry-after')}`);
// manual "run check now" cap shares? (informational)
console.log(JSON.stringify({ U, sid }));
summary();
process.exit(0);
