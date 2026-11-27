// Area 5: SSRF guard. Run from venture/app: APP_ENV=development npx tsx ../qa/scripts/t-ssrf.ts
// Requires the /etc/hosts entries *.qa-ssrf.test added by the QA run (local only, no external DNS).
import net from 'node:net';
import { assertPublicUrl, testAllowedHosts } from '../../app/src/lib/crawler/ssrf';
import { safeFetch } from '../../app/src/lib/crawler/fetcher';

let pass = 0,
  fail = 0;
function check(name: string, ok: boolean, ev = '') {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ev ? '  -- ' + ev : ''}`);
}
async function rejected(u: string) {
  try {
    await assertPublicUrl(u);
    return { rejected: false, msg: 'accepted' };
  } catch (e) {
    return { rejected: true, msg: (e as Error).message };
  }
}

const env = process.env.APP_ENV ?? '(unset)';
console.log(`APP_ENV=${env} SSRF_TEST_ALLOW_HOSTS=${process.env.SSRF_TEST_ALLOW_HOSTS ?? ''}`);

if (process.argv.includes('--allowlist-check')) {
  // Allow-list must be ignored outside APP_ENV=test
  const r = await rejected('http://127.0.0.1:4500/');
  check(`APP_ENV=${env}: allow-list ignored (127.0.0.1 rejected)`, r.rejected && testAllowedHosts().size === 0, r.msg);
  const f = await safeFetch('http://127.0.0.1:4500/');
  check(`APP_ENV=${env}: safeFetch to fixture refused`, f.status === 0 && !!f.error, String(f.error));
  process.exit(fail ? 1 : 0);
}

const mustReject = [
  'http://localhost/',
  'http://LOCALHOST:4500/',
  'http://foo.localhost/',
  'http://127.0.0.1:4500/',
  'http://127.1/',
  'http://127.0.0.2/',
  'http://0/',
  'http://0.0.0.0:4500/',
  'http://2130706433/',
  'http://0x7f000001/',
  'http://0x7f.0.0.1/',
  'http://017700000001/',
  'http://0177.0.0.1/',
  'http://127.000.000.001/',
  'http://10.0.0.1/',
  'http://10.255.255.255/',
  'http://172.16.0.1/',
  'http://172.31.255.1/',
  'http://192.168.0.1/',
  'http://169.254.169.254/latest/meta-data/',
  'http://100.64.0.1/',
  'http://[::1]/',
  'http://[::]/',
  'http://[::ffff:127.0.0.1]/',
  'http://[0:0:0:0:0:ffff:7f00:1]/',
  'http://[::ffff:a9fe:a9fe]/',
  'http://[64:ff9b::7f00:1]/',
  'http://[fd00::1]/',
  'http://[fc00::1]/',
  'http://[fe80::1]/',
  'http://[::127.0.0.1]/', // IPv4-compatible (deprecated) form
  'http://[::ffff:0:7f00:1]/', // SIIT form
  'http://loopback.qa-ssrf.test/',
  'http://ten.qa-ssrf.test/',
  'http://metadata.qa-ssrf.test/',
  'http://lan.qa-ssrf.test/',
  'http://v6loop.qa-ssrf.test/',
  'http://localhost./',
  'http://metadata.google.internal/',
  'http://something.local/',
  'gopher://example.com/',
  'file:///etc/passwd',
  'http://user:pw@example.com/',
];
for (const u of mustReject) {
  const r = await rejected(u);
  let normalized = u;
  try {
    normalized = new URL(u).hostname;
  } catch {}
  check(`reject ${u}`, r.rejected, `${r.msg} [host=${normalized}]`);
}
for (const u of ['https://example.com/', 'http://public.qa-ssrf.test/']) {
  const r = await rejected(u);
  check(`accept ${u}`, !r.rejected, r.msg);
}

// Is the IPv4-compatible form actually routable to loopback on this OS? (informational)
await new Promise<void>((res) => {
  const s = net.connect({ host: '::7f00:1', port: 4500, timeout: 2000 }, () => {
    console.log('INFO  connect to [::7f00:1]:4500 SUCCEEDED (would reach loopback)');
    s.destroy();
    res();
  });
  s.on('error', (e) => {
    console.log(`INFO  connect to [::7f00:1]:4500 failed: ${e.message} (not routable here)`);
    res();
  });
  s.on('timeout', () => {
    console.log('INFO  connect to [::7f00:1] timed out');
    s.destroy();
    res();
  });
});

// Redirect hops: allow-list only "redirector.qa-ssrf.test" (needs APP_ENV=test); the fixture then 301s to 127.0.0.1.
if (process.env.APP_ENV === 'test') {
  const f = await safeFetch('http://redirector.qa-ssrf.test:4500/');
  // fixture: Host "localhost" -> 301 127.0.0.1; for "redirector" host we use /contact (state.redirectContact) instead
  console.log('INFO  redirector root fetch', f.status, f.error, JSON.stringify(f.redirectChain));
}

console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(0);
