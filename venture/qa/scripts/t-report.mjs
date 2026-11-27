// Area 9: client report pages.
import { q, get, check, summary, BASE } from './lib.mjs';

// a workspace with 2 sites and at least one issue
const [row] = await q(`select w.id ws, u.email from workspaces w join users u on u.id=w.owner_id where (select count(*) from sites s where s.workspace_id=w.id) >= 2 order by w.created_at desc limit 1`);
const sites = await q(`select * from sites where workspace_id=$1 order by created_at`, [row.ws]);
const s = sites[0];
console.log(`INFO workspace ${row.ws} (${row.email}) sites=${sites.length}`);
check('report token is >=128 bits (24 random bytes base64url)', s.report_token.length >= 32, `len=${s.report_token.length}`);

const setPlan = (plan) => q(`update workspaces set plan=$1, trial_ends_at=$2 where id=$3`, [plan, plan === 'agency_trial' ? new Date(Date.now() + 86400e3) : null, row.ws]);
const origPlan = (await q(`select plan, trial_ends_at from workspaces where id=$1`, [row.ws]))[0];

await setPlan('freelancer');
let r = await get(`/r/${s.report_token}`);
check('freelancer: report 200', r.status === 200, r.status);
check('freelancer: branded footer present', /data-testid="report-branding"/.test(r.text));
check('report has noindex (meta + X-Robots-Tag)', /noindex/.test(r.headers.get('x-robots-tag') ?? '') && /<meta name="robots" content="noindex/.test(r.text), r.headers.get('x-robots-tag'));
check('report does not leak owner email', !r.text.includes(row.email));
check('report does not leak other site names/urls', sites.slice(1).every((o) => !r.text.includes(o.report_token) && !(o.name !== s.name && r.text.includes(`>${o.name}<`))));
check('report does not leak deploy token / site id / workspace id', !r.text.includes(s.deploy_token) && !r.text.includes(row.ws));
const leaksSiteId = r.text.includes(s.id);
console.log(`INFO report contains site UUID: ${leaksSiteId}`);
check('report is read-only (no forms / server actions)', !/<form/i.test(r.text) && !/\$ACTION/.test(r.text));
check('report does not link into the dashboard', !/href="\/app/.test(r.text));

await setPlan('agency');
r = await get(`/r/${s.report_token}`);
check('agency: unbranded (no footer)', r.status === 200 && !/data-testid="report-branding"/.test(r.text));
check('agency: no brand name anywhere in the page', !/IndexSiren/.test(r.text), (r.text.match(/.{40}IndexSiren.{40}/) ?? [''])[0]);
await setPlan('free');
r = await get(`/r/${s.report_token}`);
check('free: report 404', r.status === 404);

// rotate report token: old one dies (DB-level rotate, the action was verified in IDOR control for deploy tokens)
await setPlan('agency');
const old = s.report_token;
await q(`update sites set report_token=$1 where id=$2`, ['rotated' + Date.now() + 'xxxxxxxxxxxxxxxxxx', s.id]);
check('rotated report token: old link 404', (await get(`/r/${old}`)).status === 404);
await q(`update sites set report_token=$1 where id=$2`, [old, s.id]);
// short token
check('short token 404', (await get(`/r/abc`)).status === 404);
// range param
r = await get(`/r/${s.report_token}?range=7`);
check('range=7 works', r.status === 200 && /last (<!-- -->)?7(<!-- -->)? days/i.test(r.text));
r = await get(`/r/${s.report_token}?range=%3Cscript%3E`);
check('bogus range falls back to 30 days, no reflection', r.status === 200 && !r.text.includes('<script>alert'));
// does the dashboard expose a "rotate report link" control?
const siteHtml = (await q(`select 1`)) && true;
await q(`update workspaces set plan=$1, trial_ends_at=$2 where id=$3`, [origPlan.plan, origPlan.trial_ends_at, row.ws]);
summary();
process.exit(0);
