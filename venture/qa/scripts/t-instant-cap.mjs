// Area 11: 25-page cap and graceful failure modes for the instant check (test instance, fixture allowed).
import { q, check, summary, fixture, fixtureReset, sleep, BASE, FIX } from './lib.mjs';

const run = async (url, ip) => {
  const r = await fetch(BASE + '/api/instant-check', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ url }) });
  const b = await r.json();
  if (r.status !== 202) return { status: r.status, body: b };
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    const row = await fetch(`${BASE}/api/instant-check/${b.id}`).then((x) => x.json());
    if (row.status === 'done' || row.status === 'failed') {
      const html = await fetch(`${BASE}/check/${b.id}`).then((x) => x.text());
      return { status: r.status, row, html };
    }
  }
  return { status: r.status, row: { status: 'timeout' } };
};

await fixtureReset();
await fixture({ extraPages: 80, noindexMeta: true, titleRemoved: true });
let r = await run(FIX + '/', '192.0.2.10');
check('instant check completes on fixture', r.row.status === 'done', r.row.status);
check('instant check caps at 25 pages', r.row.result?.pagesChecked <= 25 && r.row.result?.pagesChecked >= 20, `pagesChecked=${r.row.result?.pagesChecked}`);
console.log('INFO findings:', r.row.result?.findings.map((f) => `${f.severity}:${f.rule}(${f.urls.length})`).join(' '));
check('instant check flags homepage noindex as critical', r.row.result?.findings.some((f) => f.severity === 'critical' && /noindex/.test(f.rule)));
check('instant check result page renders findings', /noindex/i.test(r.html ?? ''));

await fixtureReset();
await fixture({ robotsStatus: 503 });
r = await run(FIX + '/', '192.0.2.11');
console.log('INFO robots 503 result:', JSON.stringify(r.row.result ?? r.row.error).slice(0, 400));
check('robots.txt 503: completes and explains (not a crash)', r.row.status === 'done' && JSON.stringify(r.row.result).match(/robots/i), r.row.status);

r = await run('http://127.0.0.1:4599/', '192.0.2.12'); // nothing listening
console.log('INFO connection-refused result:', JSON.stringify(r.row).slice(0, 400));
check('unreachable site: graceful result/error message, no 500', (r.row.status === 'done' || r.row.status === 'failed') && !/Internal Server Error/.test(r.html ?? ''), r.row.status);
check('/check/:id for unknown id -> 404', (await fetch(`${BASE}/check/00000000-0000-4000-8000-000000000000`)).status === 404);
check('/check/not-a-uuid -> 404', (await fetch(`${BASE}/check/zzz`)).status === 404);
await fixtureReset();
summary();
process.exit(0);
