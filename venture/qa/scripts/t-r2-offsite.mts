// Round 2 (new): after the H2 fix, does a monitored site that starts redirecting EVERYTHING to a
// different domain (botched migration, expired/hijacked domain) still raise an alert?
// Run from venture/app: APP_ENV=test SSRF_TEST_ALLOW_HOSTS=127.0.0.1,localhost,redirector.qa-ssrf.test CRAWL_RPS=50 \
//   npx tsx ../qa/scripts/t-r2-offsite.mts   (needs a QA fixture on :4501 and the /etc/hosts entry redirector.qa-ssrf.test)
import { crawlSite } from '../../app/src/lib/crawler/crawl';
import { diffCrawls } from '../../app/src/lib/diff/engine';

const FIX = 'http://127.0.0.1:4501';
const state = (p: object) => fetch(FIX + '/__state', { method: 'POST', body: JSON.stringify(p) });
const VARIANT_APEX = process.argv.includes('--apex'); // site added as bare domain: start URL already redirects (localhost -> 127.0.0.1)
const START = VARIANT_APEX ? 'http://localhost:4501/' : FIX + '/';
await fetch(FIX + '/__reset');
if (VARIANT_APEX) await state({ apexRedirectAll: true });
const base = await crawlSite({ startUrl: START, maxPages: 50 });
await state({ hostRedirectAllTo: 'http://redirector.qa-ssrf.test:4501' });
const cur = await crawlSite({ startUrl: START, maxPages: 50, seedUrls: base.pages.map((p) => p.url) });
const changes = diffCrawls(base, cur);
console.log('INFO notes:', JSON.stringify(cur.notes));
console.log('INFO current crawl hosts:', [...new Set(cur.pages.map((p) => new URL(p.finalUrl ?? p.url).host))].join(','));
console.log('INFO changes:', changes.map((c) => `${c.severity}:${c.rule}@${c.url ? new URL(c.url).pathname : '*'}`).join(' ') || '(none)');
const alerting = changes.filter((c) => c.severity !== 'info');
console.log(`${alerting.length ? 'PASS' : 'FAIL'}  [${VARIANT_APEX ? 'added as bare domain' : 'added as final host'}] whole site redirected to another domain raises a WARNING/CRITICAL alert (${alerting.length} alerting changes)`);
await fetch(FIX + '/__reset');
process.exit(0);
