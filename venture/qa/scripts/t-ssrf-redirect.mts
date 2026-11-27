// Redirect hops to private addresses must be blocked even when the first host is allowed.
// Run from venture/app with APP_ENV=test SSRF_TEST_ALLOW_HOSTS=redirector.qa-ssrf.test
import { safeFetch } from '../../app/src/lib/crawler/fetcher';
let pass = 0, fail = 0;
const base = 'http://redirector.qa-ssrf.test:4500';
const ok = await safeFetch(base + '/about');
console.log(`${ok.status === 200 ? 'PASS' : 'FAIL'}  allow-listed host fetch works (control) -- ${ok.status} ${ok.error}`);
for (const to of ['http://127.0.0.1:4500/about', 'http://localhost:4500/about', 'http://[::1]:4500/', 'http://169.254.169.254/latest/meta-data/', 'http://ten.qa-ssrf.test/', 'http://2130706433:4500/about', 'file:///etc/passwd', 'http://loopback.qa-ssrf.test:4500/about']) {
  const r = await safeFetch(`${base}/redir?to=${encodeURIComponent(to)}`);
  const blocked = r.status === 0 || r.status === 302 ? !!r.error : false;
  blocked ? pass++ : fail++;
  console.log(`${blocked ? 'PASS' : 'FAIL'}  redirect to ${to} blocked -- status=${r.status} error=${r.error} chain=${JSON.stringify(r.redirectChain)}`);
}
console.log(`\n${pass}/${pass + fail} redirect checks passed`);
process.exit(0);
