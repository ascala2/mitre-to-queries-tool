// Areas 5 + 11 over HTTP against the APP_ENV=development instance (allow-list not active).
import { DEV_BASE, q, check, summary, sleep, login, submitForm, parseForms, get } from './lib.mjs';

const post = (url, xff) =>
  fetch(DEV_BASE + '/api/instant-check', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(xff ? { 'x-forwarded-for': xff } : {}) },
    body: JSON.stringify({ url }),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

let ipn = 0;
const freshIp = () => `203.0.113.${++ipn}`; // each probe from a "different" client so the rate limit doesn't interfere

for (const u of ['http://127.0.0.1:4500/', 'localhost:4500', 'http://169.254.169.254/latest/meta-data/', 'http://2130706433/', 'http://0x7f000001/', 'http://[::1]/', 'http://[fd00::1]/', 'http://ten.qa-ssrf.test/', 'http://metadata.qa-ssrf.test/', 'http://10.0.0.1/', 'http://172.16.0.1/', 'http://192.168.1.1/']) {
  const r = await post(u, freshIp());
  check(`instant-check (dev env) rejects ${u}`, r.status === 400, `${r.status} ${r.body.error}`);
}

// add-site on dev env
const c = await login(`ssrf-dev-${Date.now()}@example.com`, DEV_BASE);
const form = parseForms((await get('/app/sites/new', c, DEV_BASE)).text).find((f) => f.names.includes('url'));
for (const u of ['http://127.0.0.1:4500/', 'http://169.254.169.254/', 'http://lan.qa-ssrf.test/', 'http://[::ffff:7f00:1]/']) {
  const fd = new FormData();
  for (const [k, v] of form.hidden) fd.append(k, v);
  fd.append('url', u);
  fd.append('name', '');
  const r = await fetch(DEV_BASE + '/app/sites/new', { method: 'POST', body: fd, headers: { cookie: c }, redirect: 'manual' });
  const loc = r.headers.get('location');
  // rejected = no redirect, or (after the L3 fix) a redirect back to the form with ?error=
  // QA round 2: rejected = did NOT redirect to a created site (and the error is surfaced)
  check(`add-site (dev env) rejects ${u}`, !(loc && /\/app\/sites\/[0-9a-f-]{36}/.test(loc)) && (!loc || /[?&]error=/.test(loc)), `${r.status} ${loc ?? ''}`);
}

// ---- Instant check on a real public site (example.com) - one run, harmless
const ex = await post('https://example.com/', freshIp());
check('instant-check accepts https://example.com', ex.status === 202, JSON.stringify(ex.body));
let row;
for (let i = 0; i < 60; i++) {
  await sleep(1000);
  row = await fetch(DEV_BASE + '/api/instant-check/' + ex.body.id).then((r) => r.json());
  if (row.status === 'done' || row.status === 'failed') break;
}
check('example.com instant check completes', row?.status === 'done', `${row?.status} ${row?.error ?? ''}`);
console.log('INFO example.com result:', JSON.stringify(row?.result).slice(0, 1200));
const page = await fetch(DEV_BASE + '/check/' + ex.body.id).then((r) => r.text());
check('/check/:id renders', page.includes('example.com'));

// unresolvable host -> graceful
const nx = await post('https://no-such-host-qa.invalid/', freshIp());
check('unresolvable host gives a friendly 400', nx.status === 400, `${nx.status} ${nx.body.error}`);
const junk = await fetch(DEV_BASE + '/api/instant-check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad json' });
check('malformed JSON -> 400', junk.status === 400);

// ---- Rate limit: 5/hour per IP
const ip = '198.51.100.77';
const statuses = [];
for (let i = 0; i < 7; i++) statuses.push((await post('https://example.com/?rl=' + i, ip)).status);
check('rate limit: 6th request from same IP -> 429', statuses.slice(0, 5).every((s) => s === 202 || s === 400) && statuses[5] === 429, statuses.join(','));
// spoofed XFF: same real client, new X-Forwarded-For first hop each time
const spoof = [];
for (let i = 0; i < 7; i++) spoof.push((await post('https://example.com/?sp=' + i, `1.2.3.${100 + i}, ${ip}`)).status);
check('rate limit cannot be bypassed by prepending a spoofed X-Forwarded-For hop', spoof.filter((s) => s === 202).length <= 0, `statuses with spoofed first hop: ${spoof.join(',')}`);
// invalid URLs still count against the rate limit? (informational)
const ip2 = '198.51.100.78';
const bad = [];
for (let i = 0; i < 6; i++) bad.push((await post('http://127.0.0.1/', ip2)).status);
console.log('INFO invalid-URL submissions from one IP:', bad.join(','), '(400s count toward the limit)');

// cancel queued example.com jobs we created only for the rate-limit test to avoid hammering example.com
await q(`update instant_checks set status='done' where status='queued' and url like 'https://example.com/?%'`);
summary();
process.exit(0);
