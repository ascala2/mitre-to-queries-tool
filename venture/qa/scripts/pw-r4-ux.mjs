// Round 4: 375px overflow + broken-link sweep on new pages. node pw-r4-ux.mjs [testBase] [prodBase]
import { chromium } from 'playwright';
import { q, check, summary, login } from './lib.mjs';

const TEST = process.argv[2] ?? 'http://localhost:3200';
const PROD = process.argv[3] ?? 'http://localhost:3900';
const browser = await chromium.launch();

async function sweep(base, label) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const seen = new Map();
  const queue = ['/', '/guides', '/deploy-mistakes', '/pricing', '/bot', '/privacy', '/terms'];
  while (queue.length && seen.size < 120) {
    const p = queue.shift();
    if (seen.has(p)) continue;
    let status;
    try {
      const r = await page.goto(base + p, { waitUntil: 'domcontentloaded' });
      status = r?.status() ?? 0;
    } catch (e) {
      status = 'ERR ' + e.message.slice(0, 60);
    }
    seen.set(p, status);
    if (status !== 200) continue;
    const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
    for (const h of hrefs) {
      if (!h || /^(mailto:|tel:|#)/.test(h)) continue;
      const u = new URL(h, base + p);
      if (u.origin !== new URL(base).origin) continue;
      if (/^\/(app|r|check\/|api|auth|email|subscribe)/.test(u.pathname)) continue;
      queue.push(u.pathname + u.search);
    }
  }
  const broken = [...seen].filter(([, s]) => s !== 200);
  check(`${label}: no broken internal links reachable from marketing/guides pages (${seen.size} pages)`, broken.length === 0, JSON.stringify(broken));
  await ctx.close();
  return [...seen.keys()];
}
const testPages = await sweep(TEST, 'test env');
const prodPages = await sweep(PROD, 'production container');
console.log('INFO prod pages visited:', prodPages.join(' '));

// 375px
const m = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const mp = await m.newPage();
const over = async (url) => {
  await mp.goto(url, { waitUntil: 'networkidle' }).catch(() => {});
  return mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
};
const guidePages = testPages.filter((p) => p.startsWith('/guides/'));
const pages = ['/guides', '/deploy-mistakes', '/deploy-mistakes?subscribed=check-email', '/deploy-mistakes?subscribeError=Too%20many%20requests.%20Please%20try%20again%20later.', '/subscribe/confirm?token=abc', '/subscribe/confirm?done=1', '/subscribe/confirm?invalid=1', '/subscribe/unsubscribe?done=1', '/subscribe/unsubscribe?invalid=1', ...guidePages];
for (const p of pages) {
  const o = await over(TEST + p);
  check(`375px no horizontal scroll: ${p}`, o.sw <= o.cw, `${o.sw}>${o.cw}`);
}
// preferences page + site page with the off-domain banner
const [lf] = await q(`select text from dev_emails where subject like 'Welcome to%' order by created_at desc limit 1`);
const prefs = lf?.text.match(/\/email\/preferences\?u=[^\s]+/)?.[0];
if (prefs) {
  const o = await over(TEST + prefs);
  check('375px no horizontal scroll: /email/preferences', o.sw <= o.cw, `${o.sw}>${o.cw}`);
}
const [ban] = await q(`select s.id, u.email from sites s join crawls c on c.id=s.baseline_crawl_id join workspaces w on w.id=s.workspace_id join users u on u.id=w.owner_id where c.start_final_url is not null and c.effective_url is null and c.start_final_url not like '%127.0.0.1%' order by s.created_at desc limit 1`);
if (ban) {
  const cookie = await login(ban.email);
  await m.addCookies([{ name: 'is_session', value: cookie.split('=')[1], url: TEST }]);
  const o = await over(`${TEST}/app/sites/${ban.id}`);
  check('375px no horizontal scroll: site page with off-domain banner', o.sw <= o.cw, `${o.sw}>${o.cw}`);
  await mp.screenshot({ path: new URL('../screenshots/offsite-banner-375.png', import.meta.url).pathname, fullPage: true });
  const o2 = await over(`${TEST}/app`);
  check('375px no horizontal scroll: dashboard with off-domain badge', o2.sw <= o2.cw, `${o2.sw}>${o2.cw}`);
} else console.log('INFO no off-domain site in DB; banner page not checked');
await mp.goto(TEST + '/deploy-mistakes');
await mp.screenshot({ path: new URL('../screenshots/deploy-mistakes-375.png', import.meta.url).pathname, fullPage: true });
// a11y: subscribe form labelled + keyboard
const unl = await mp.$$eval('input:not([type=hidden])', (els) => els.filter((e) => !(e.id && document.querySelector(`label[for="${e.id}"]`)) && !e.closest('label') && !e.getAttribute('aria-label')).map((e) => e.outerHTML.slice(0, 100)));
check('/deploy-mistakes: form inputs labelled', unl.length === 0, unl.join(' | '));
await browser.close();
summary();
process.exit(0);
