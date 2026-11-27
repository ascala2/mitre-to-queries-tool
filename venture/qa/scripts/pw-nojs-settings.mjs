// Does saving site settings work in a browser (JS on and JS off)?
import { chromium } from 'playwright';
import { login, q, BASE } from './lib.mjs';
const [{ email, site_id }] = await q(`select u.email, s.id as site_id from sites s join workspaces w on w.id=s.workspace_id join users u on u.id=w.owner_id where s.name like 'B-%' order by s.created_at desc limit 1`);
const cookie = await login(email);
const browser = await chromium.launch();
for (const js of [true, false]) {
  const ctx = await browser.newContext({ javaScriptEnabled: js });
  await ctx.addCookies([{ name: 'is_session', value: cookie.split('=')[1], url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/app/sites/${site_id}`);
  await page.fill('input[name=name]', `B-js-${js}`);
  const t = Date.now();
  let err = null;
  await Promise.all([js ? page.waitForTimeout(3000) : page.waitForNavigation({ timeout: 20000 }).catch((e) => (err = e.message)), page.click('form:has(input[name=slackWebhookUrl]) button[type=submit], form:has(input[name=slackWebhookUrl]) button')]);
  const [s] = await q(`select name from sites where id=$1`, [site_id]);
  console.log(`js=${js} saved name=${s.name} elapsed=${Date.now() - t}ms err=${err}`);
  await ctx.close();
}
await browser.close();
process.exit(0);
