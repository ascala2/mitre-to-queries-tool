// Area 12: links, 375px overflow, pricing vs BRIEF, claims, basic a11y (labels, contrast, keyboard).
import { chromium } from 'playwright';
import fs from 'node:fs';
import { login, q, check, summary, BASE } from './lib.mjs';

const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
const SHOTS = new URL('../screenshots/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

// ---- crawl marketing links
const start = ['/', '/pricing', '/login', '/privacy', '/terms', '/bot']; // note: /check alone is not a route (only /check/:id)
const seen = new Map();
const queue = [...start];
while (queue.length) {
  const p = queue.shift();
  if (seen.has(p)) continue;
  const r = await page.goto(BASE + p);
  seen.set(p, r.status());
  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
  for (const h of hrefs) {
    if (!h || h.startsWith('mailto:') || h.startsWith('#')) continue;
    const u = new URL(h, BASE + p);
    if (u.origin !== new URL(BASE).origin) {
      seen.set(h, 'external');
      continue;
    }
    if (u.pathname.startsWith('/app') || u.pathname.startsWith('/r/') || u.pathname.startsWith('/check/')) continue;
    queue.push(u.pathname + u.search);
  }
}
const broken = [...seen].filter(([, s]) => typeof s === 'number' && s >= 400);
check('no broken internal links on marketing pages', broken.length === 0, JSON.stringify(broken));
console.log('INFO links visited:', JSON.stringify([...seen]));
for (const [p, s] of [['/sitemap.xml', 0], ['/robots.txt', 0]]) {
  const r = await page.request.get(BASE + p);
  check(`${p} served`, r.status() === 200, String(r.status()));
}
const sm = await (await page.request.get(BASE + '/sitemap.xml')).text();
const smUrls = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
for (const u of smUrls) {
  const r = await page.request.get(BASE + new URL(u).pathname);
  check(`sitemap URL ${new URL(u).pathname} -> 200`, r.status() === 200);
}

// ---- pricing vs BRIEF
await page.goto(BASE + '/pricing');
const pricing = await page.innerText('main').catch(() => page.innerText('body'));
const expectStr = ['$0', '$19', '$49', '$99', '1 site', '5 sites', '25 sites', '75 sites', '100 pages', '500 pages', '2,000 pages', '5,000 pages', '14-day', 'weekly', 'daily'];
for (const s of expectStr) check(`pricing page mentions "${s}"`, pricing.toLowerCase().includes(s.toLowerCase()));
await page.getByText('Annual', { exact: false }).first().click();
await page.waitForTimeout(300);
const annualText = await page.innerText('body');
fs.writeFileSync(SHOTS + 'pricing-annual.txt', annualText);
check('pricing: annual toggle shows 10x monthly ($190/$490/$990)', /\$190/.test(annualText) && /\$490/.test(annualText) && /\$990/.test(annualText), (annualText.match(/\$[\d,.]+(\/\w+)?/g) ?? []).join(' '));
check('pricing: free has 1 deploy-webhook crawl/day', /1 deploy[- ]?(webhook )?crawl/i.test(pricing), (pricing.match(/.{30}deploy.{40}/i) ?? [''])[0]);
check('pricing: Slack + branded reports on Freelancer; unbranded on Agency', /unbranded/i.test(pricing) && /slack/i.test(pricing));
fs.writeFileSync(SHOTS + 'pricing.txt', pricing);
// landing pricing section vs /pricing
await page.goto(BASE + '/');
const landing = await page.innerText('body');
fs.writeFileSync(SHOTS + 'landing.txt', landing);
const claimWords = /(testimonial|trusted by|customers love|\d{2,}[,\d]* (agencies|customers|users)|★|5 stars|as seen on|loved by)/i;
check('no testimonial / social-proof claims on landing', !claimWords.test(landing), (landing.match(claimWords) ?? [''])[0]);
check('no testimonial / social-proof claims on pricing', !claimWords.test(pricing));
check('landing says "no card" for trial consistently with BRIEF', /no card/i.test(landing) || /no credit card/i.test(landing));

// ---- 375px overflow
const mobile = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const mp = await mobile.newPage();
const overflow = async (p) => {
  await mp.goto(BASE + p);
  await mp.waitForTimeout(200);
  return mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
};
for (const p of ['/', '/pricing', '/check', '/login', '/privacy', '/terms', '/bot']) {
  const o = await overflow(p);
  check(`375px no horizontal scroll: ${p}`, o.sw <= o.cw, `${o.sw}>${o.cw}`);
}
await mp.goto(BASE + '/');
await mp.screenshot({ path: SHOTS + 'landing-375.png', fullPage: true });
// app pages at 375 (logged in)
const email = `ux-${Date.now()}@example.com`;
const cookie = await login(email);
await mobile.addCookies([{ name: 'is_session', value: cookie.split('=')[1], url: BASE }]);
const [{ id: anySite }] = await q(`select s.id from sites s order by s.created_at limit 1`);
// give the UX user a site via DB copy so app pages have content
const [ws] = await q(`select w.id from workspaces w join users u on u.id=w.owner_id where u.email=$1`, [email]);
const [src] = await q(`select * from sites where id=$1`, [anySite]);
const [mine] = await q(`insert into sites (workspace_id,name,url,host,deploy_token,report_token,baseline_crawl_id,status,last_crawl_at) values ($1,'ux-site-with-a-rather-long-name.example.com',$2,$3,$4,$5,null,'pending',null) returning id`, [ws.id, src.url, src.host, 'uxdt' + Date.now() + 'xxxxxxxxxxxxxxx', 'uxrt' + Date.now() + 'xxxxxxxxxxxxxxxxxxxx']);
for (const p of ['/app', '/app/sites/new', '/app/billing', `/app/sites/${mine.id}`, `/app/sites/${mine.id}/pages`]) {
  const o = await overflow(p);
  check(`375px no horizontal scroll: ${p.replace(mine.id, ':id')}`, o.sw <= o.cw, `${o.sw}>${o.cw}`);
}
await mp.goto(BASE + `/app/sites/${mine.id}`);
await mp.screenshot({ path: SHOTS + 'site-375.png', fullPage: true });

// ---- a11y: labels for inputs
const labelAudit = async (p, ctxPage = page) => {
  await ctxPage.goto(BASE + p);
  return ctxPage.$$eval('input:not([type=hidden]), select, textarea', (els) =>
    els
      .filter((e) => {
        const id = e.id;
        const hasFor = id && document.querySelector(`label[for="${id}"]`);
        const wrapped = e.closest('label');
        return !(hasFor || wrapped || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby'));
      })
      .map((e) => e.outerHTML.slice(0, 120)),
  );
};
for (const p of ['/', '/check', '/login']) {
  const unl = await labelAudit(p);
  check(`all form controls labelled on ${p}`, unl.length === 0, unl.join(' | '));
}
const appPage = await mobile.newPage();
for (const p of ['/app/sites/new', `/app/sites/${mine.id}`, `/app/sites/${mine.id}/pages`]) {
  const unl = await labelAudit(p, appPage);
  check(`all form controls labelled on ${p.replace(mine.id, ':id')}`, unl.length === 0, unl.join(' | '));
}

// ---- contrast (WCAG AA 4.5:1 for normal text)
const contrastAudit = async (p, pg = page) => {
  await pg.goto(BASE + p);
  return pg.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const parse = (c) => {
      // Resolve any CSS color (oklch, color(), rgb) to sRGB via canvas; returns [r,g,b,a]
      cx.clearRect(0, 0, 1, 1);
      cx.fillStyle = '#000';
      cx.fillStyle = c;
      cx.fillRect(0, 0, 1, 1);
      const d = cx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const bgOf = (el) => {
      while (el) {
        const c = parse(getComputedStyle(el).backgroundColor);
        if (c[3] > 0.5) return c;
        el = el.parentElement;
      }
      return [255, 255, 255];
    };
    const bad = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    while (walker.nextNode()) {
      const t = walker.currentNode;
      const el = t.parentElement;
      if (!el || seen.has(el) || !t.textContent.trim()) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || el.offsetParent === null) continue;
      const fg = parse(cs.color);
      const bg = bgOf(el);
      const L1 = lum(fg), L2 = lum(bg);
      const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const large = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && Number(cs.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) bad.push(`${ratio.toFixed(2)} "${t.textContent.trim().slice(0, 40)}" ${cs.color} on rgb(${bg.slice(0, 3)})`);
    }
    return bad;
  });
};
for (const p of ['/', '/pricing', '/check', '/login']) {
  const bad = await contrastAudit(p);
  check(`text contrast >= AA on ${p}`, bad.length === 0, `${bad.length} low-contrast: ${bad.slice(0, 4).join(' ; ')}`);
}

// ---- keyboard: login form reachable by Tab and submittable by Enter
await page.goto(BASE + '/login');
let focusedEmail = false;
for (let i = 0; i < 15; i++) {
  await page.keyboard.press('Tab');
  const t = await page.evaluate(() => document.activeElement?.getAttribute('type') || document.activeElement?.tagName);
  if (t === 'email') {
    focusedEmail = true;
    break;
  }
}
check('login email field reachable by keyboard', focusedEmail);
await page.keyboard.type(`kbd-${Date.now()}@example.com`);
await page.keyboard.press('Enter');
await page.waitForTimeout(1500);
check('login submits with Enter and shows confirmation', /check your (email|inbox)|sent/i.test(await page.innerText('body')), (await page.innerText('body')).slice(0, 200));
const focusVisible = await page.evaluate(() => {
  const b = document.querySelector('button');
  b?.focus();
  const cs = b ? getComputedStyle(b) : null;
  return cs ? `${cs.outlineStyle} ${cs.outlineWidth} ${cs.boxShadow}` : 'no button';
});
console.log('INFO focused button style:', focusVisible);
// instant check form keyboard
await page.goto(BASE + '/');
const hasLang = await page.evaluate(() => document.documentElement.lang);
check('html lang set', hasLang === 'en');
const imgsNoAlt = await page.$$eval('img:not([alt])', (x) => x.length);
check('no <img> without alt on landing', imgsNoAlt === 0, imgsNoAlt);
const h1s = await page.$$eval('h1', (x) => x.length);
check('landing has exactly one h1', h1s === 1, h1s);

await browser.close();
summary();
process.exit(0);
