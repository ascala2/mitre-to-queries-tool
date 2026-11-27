// Shared helpers for QA scripts. Targets the QA instance (APP_ENV=test) at QA_BASE.
import pg from 'pg';

export const BASE = process.env.QA_BASE ?? 'http://localhost:3200';
export const DEV_BASE = process.env.QA_DEV_BASE ?? 'http://localhost:3300';
export const FIX = process.env.QA_FIX ?? 'http://127.0.0.1:4500';
export const DB = process.env.QA_DB ?? 'postgres://indexsiren:indexsiren@localhost:5432/indexsiren_qa_test';

let pool;
export function db() {
  pool ??= new pg.Pool({ connectionString: DB, max: 3 });
  return pool;
}
export async function q(sql, params = []) {
  return (await db().query(sql, params)).rows;
}
export async function end() {
  await pool?.end();
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
export function check(name, ok, evidence = '') {
  results.push({ name, ok: !!ok, evidence });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${evidence ? '  -- ' + String(evidence).slice(0, 300) : ''}`);
}
export function summary() {
  const f = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - f}/${results.length} checks passed`);
  return results;
}

export async function fixture(patch) {
  const r = await fetch(`${FIX}/__state`, { method: 'POST', body: JSON.stringify(patch) });
  return r.json();
}
export async function fixtureReset() {
  await fetch(`${FIX}/__reset`);
}

/** Request a magic link and return the raw token from dev_emails. */
export async function magicToken(email, base = BASE) {
  await q(`delete from rate_limits where key like 'login:%'`); // harness: avoid tripping the per-email limit
  const r = await fetch(`${base}/api/auth/request`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify({ email }),
  });
  if (!r.ok) throw new Error(`auth/request ${r.status} ${await r.text()}`);
  const [row] = await q(`select text from dev_emails where "to"=$1 order by created_at desc limit 1`, [email.toLowerCase()]);
  const m = row.text.match(/token=([A-Za-z0-9_-]+)/);
  return m[1];
}

/** POST the verify form; returns {status, location, cookie, setCookie}. */
export async function verify(token, base = BASE, next = '') {
  const fd = new URLSearchParams({ token, next });
  const r = await fetch(`${base}/api/auth/verify`, { method: 'POST', body: fd, redirect: 'manual' });
  const sc = r.headers.get('set-cookie') ?? '';
  const m = sc.match(/is_session=([^;]+)/);
  return { status: r.status, location: r.headers.get('location'), cookie: m ? `is_session=${m[1]}` : null, setCookie: sc };
}

export async function login(email, base = BASE) {
  const t = await magicToken(email, base);
  const v = await verify(t, base);
  if (!v.cookie) throw new Error('login failed ' + JSON.stringify(v));
  return v.cookie;
}

export async function get(path, cookie, base = BASE) {
  const r = await fetch(base + path, { headers: cookie ? { cookie } : {}, redirect: 'manual' });
  return { status: r.status, location: r.headers.get('location'), text: await r.text(), headers: r.headers };
}

/**
 * Extract server-action forms from rendered HTML. Returns [{actionId, boundArgs, raw}].
 * Next renders bound server-action forms as hidden inputs: $ACTION_REF_n, $ACTION_n:0 (JSON {id,bound}), $ACTION_n:1 (bound args JSON).
 */
export function actionForms(html) {
  const out = [];
  const inputs = [...html.matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?/g)].map((m) => [m[1], decode(m[2] ?? '')]);
  const map = new Map(inputs);
  for (const [name] of inputs) {
    const m = name.match(/^\$ACTION_REF_(\d+)$/);
    if (m) {
      const meta = JSON.parse(map.get(`$ACTION_${m[1]}:0`) ?? '{}');
      let bound = null;
      try {
        bound = JSON.parse(map.get(`$ACTION_${m[1]}:1`) ?? 'null');
      } catch {}
      out.push({ actionId: meta.id, bound });
    }
    const m2 = name.match(/^\$ACTION_ID_(.+)$/);
    if (m2) out.push({ actionId: m2[1], bound: null });
  }
  return out;
}
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x27;/g, "'");

/** Call a server action directly with arbitrary args (what an attacker can do). */
export async function callAction(actionId, args, cookie, path = '/app', base = BASE) {
  const r = await fetch(base + path, {
    method: 'POST',
    headers: { 'next-action': actionId, 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component', cookie: cookie ?? '' },
    body: JSON.stringify(args),
    redirect: 'manual',
  });
  return { status: r.status, text: await r.text(), headers: r.headers };
}

/** Wait until a crawl for the site is done/failed; returns the latest crawl row. */
export async function waitCrawl(siteId, afterCount = 0, timeoutMs = 120_000) {
  const t = Date.now();
  while (Date.now() - t < timeoutMs) {
    const rows = await q(`select * from crawls where site_id=$1 order by created_at`, [siteId]);
    const done = rows.filter((r) => r.status === 'done' || r.status === 'failed');
    if (done.length > afterCount && !rows.some((r) => r.status === 'queued' || r.status === 'running')) return done[done.length - 1];
    await sleep(500);
  }
  throw new Error('crawl timeout for site ' + siteId);
}

/** Call a (prevState, FormData) server action the way React's encodeReply does. */
export async function callFormAction(actionId, fields, cookie, path = '/app', base = BASE, prefixArgs = ['$undefined']) {
  const fd = new FormData();
  const n = prefixArgs.length;
  for (const [k, v] of Object.entries(fields)) fd.append(`${n}_${k}`, v);
  fd.append('0', JSON.stringify([...prefixArgs, `$K${n}`]));
  const r = await fetch(base + path, {
    method: 'POST',
    headers: { 'next-action': actionId, accept: 'text/x-component', cookie: cookie ?? '' },
    body: fd,
    redirect: 'manual',
  });
  return { status: r.status, text: await r.text(), headers: r.headers };
}

/** Parse forms on a page: [{attrs, hidden: [[name,value]], text}] */
export function parseForms(html) {
  return [...html.matchAll(/<form([^>]*)>([\s\S]*?)<\/form>/g)].map((m) => ({
    attrs: m[1],
    text: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    hidden: [...m[2].matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?/g)].map((h) => [h[1], decode(h[2] ?? '')]),
    names: [...m[2].matchAll(/name="([^"]+)"/g)].map((h) => h[1]),
  }));
}

/**
 * Submit a server-action form the way a no-JS browser does (multipart POST to the page).
 * pick: function(form) => boolean selecting the form. boundOverride: replaces bound args JSON.
 */
export async function submitForm(path, cookie, pick, fields = {}, boundOverride = null, postPath = null) {
  const page = await get(path, cookie);
  const form = parseForms(page.text).find(pick);
  if (!form) throw new Error('form not found on ' + path);
  const fd = new FormData();
  for (const [k, v] of form.hidden) {
    if (boundOverride && /^\$ACTION_\d+:1$/.test(k)) fd.append(k, JSON.stringify(boundOverride));
    else fd.append(k, v);
  }
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 15_000);
  const r = await fetch(BASE + (postPath ?? path), { method: 'POST', body: fd, headers: { cookie: cookie ?? '' }, redirect: 'manual', signal: ac.signal });
  // Successful no-JS action responses re-render the page as a stream that may not close; don't block on it.
  const text = await r.text().catch(() => '');
  clearTimeout(timer);
  return { status: r.status, location: r.headers.get('location'), text, form };
}

/**
 * Round 4: lifecycle emails (welcome, first check, trial, payment) now exist, so "any non-sign-in
 * email" is no longer a digest. A digest subject is exactly `[Critical] <site>: <counts>` or
 * `<site>: <counts>` (src/lib/alerts/digest.ts buildDigest). Returns only those rows.
 */
export async function digestsFor(email, siteName) {
  const esc = siteName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^(\\[Critical\\] )?${esc}: (\\d+ critical|\\d+ warnings?|changes detected)`);
  const rows = await q(`select subject, text, created_at from dev_emails where "to"=$1 order by created_at`, [email.toLowerCase()]);
  return rows.filter((r) => re.test(r.subject));
}
