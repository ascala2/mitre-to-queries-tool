import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import Stripe from 'stripe';
import pg from 'pg';
import path from 'node:path';
import fs from 'node:fs';
import { testEnv } from '../../playwright.config';
import { BAD_DEPLOY } from '../fixtures/site';

const FIXTURE = `http://127.0.0.1:${testEnv.FIXTURE_PORT}`;
// Committed screenshots are only rewritten by `npm run screenshots` (E2E_SCREENSHOTS=1).
const SHOTS = process.env.E2E_SCREENSHOTS === '1' ? path.resolve(import.meta.dirname, '../../../screenshots') : path.resolve(import.meta.dirname, '../../test-results/screenshots');
const EMAIL = `owner+${Date.now()}@agency.example`;

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
test.describe.configure({ mode: 'serial' });

fs.mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });

async function setFixture(request: APIRequestContext, state: object, reset = true) {
  const r = await request.post(`${FIXTURE}/__fixture/state`, { data: { reset, state } });
  expect(r.ok()).toBeTruthy();
}

async function latestEmail(request: APIRequestContext, to: string, match: RegExp, timeoutMs = 30_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const r = await request.get(`/api/dev/emails?to=${encodeURIComponent(to)}`);
    const rows = (await r.json()) as { subject: string; text: string }[];
    const m = rows.find((e) => match.test(e.subject));
    if (m) return m;
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error(`No email matching ${match} for ${to}`);
}

async function waitForText(page: Page, locatorText: string | RegExp, timeoutMs = 60_000) {
  await expect(page.getByText(locatorText).first()).toBeVisible({ timeout: timeoutMs });
}

let siteUrl = '';

test('landing and pricing render', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Catch the deploy that breaks your client’s SEO');
  await expect(page.getByText('Monitored by', { exact: false })).toHaveCount(0);
  await shot(page, 'landing');
  await page.goto('/pricing');
  await expect(page.locator('[data-plan="agency"]')).toContainText('$49');
  await expect(page.locator('[data-plan="freelancer"]')).toContainText('$19');
  await expect(page.locator('[data-plan="studio"]')).toContainText('$99');
  await shot(page, 'pricing');
  await page.goto('/bot');
  await expect(page.getByText('IndexSirenBot/1.0 (+https://indexsiren.com/bot)')).toBeVisible();
});

test('free instant check finds current problems', async ({ page, request }) => {
  await setFixture(request, { noindexPricing: true, contact404: true, canonicalAboutToStaging: true, removeTitleBlogPost: true });
  await page.goto('/');
  await page.getByLabel('Website URL').first().fill(FIXTURE);
  await page.getByRole('button', { name: 'Run free check' }).first().click();
  await page.waitForURL(/\/check\//);
  await expect(page.getByTestId('check-result')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/declares a canonical on a different host/)).toBeVisible();
  await expect(page.getByText(/linked internally returns 4xx/)).toBeVisible();
  await expect(page.getByText(/has no <title>/)).toBeVisible();
  await shot(page, 'instant-check-result');
});

test('instant check refuses internal addresses (SSRF guard)', async ({ request }) => {
  const r = await request.post('/api/instant-check', { data: { url: 'http://169.254.169.254/latest/meta-data/' } });
  expect(r.status()).toBe(400);
  expect((await r.json()).error).toMatch(/private|reserved/);
});

test('H4: spoofed X-Forwarded-For hops do not bypass the instant-check rate limit', async ({ request }) => {
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) {
    const r = await request.post('/api/instant-check', {
      data: { url: FIXTURE },
      headers: { 'x-forwarded-for': `203.0.113.${i + 10}` },
    });
    statuses.push(r.status());
  }
  expect(statuses).toContain(429);
});

test('guides render; checklist page captures email with double opt-in', async ({ page, request }) => {
  await page.goto('/guides');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Guides');
  await page.goto('/guides/noindex-after-deploy');
  await expect(page.getByTestId('draft-banner')).toBeVisible();
  expect(await page.locator('meta[name="robots"]').getAttribute('content')).toMatch(/noindex/);
  expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toBe(`${testEnv.APP_URL}/guides/noindex-after-deploy`);
  // internal links from drafts' /blog/ URLs are rewritten
  expect(await page.locator('.prose-guide a[href^="/blog/"]').count()).toBe(0);

  const subEmail = `reader+${Date.now()}@example.com`;
  await page.goto('/deploy-mistakes');
  await page.getByLabel('Email address').first().fill(subEmail);
  await page.getByRole('button', { name: 'Send me the checklist' }).first().click();
  await expect(page.getByTestId('subscribe-status').first()).toContainText('Check your inbox');
  const mail = await latestEmail(request, subEmail, /Confirm/);
  expect(mail.text).toContain('Unsubscribe:');
  const link = mail.text.match(/https?:\/\/\S+\/subscribe\/confirm\?token=\S+/)![0];
  await page.goto(link);
  await page.getByRole('button', { name: 'Confirm subscription' }).click();
  await expect(page.getByTestId('subscribe-confirm')).toContainText('You’re subscribed');
  const db = new pg.Client({ connectionString: testEnv.DATABASE_URL });
  await db.connect();
  const { rows } = await db.query('select status from subscribers where email = $1', [subEmail]);
  expect(rows[0].status).toBe('confirmed');
  await db.end();
  // R4-L1: an already-confirmed address gets the identical response and no new email
  await page.goto('/deploy-mistakes');
  await page.getByLabel('Email address').first().fill(subEmail);
  await page.getByRole('button', { name: 'Send me the checklist' }).first().click();
  await expect(page.getByTestId('subscribe-status').first()).toContainText('Check your inbox');
  // R4-L2: arbitrary text in the URL is never shown; only fixed messages
  await page.goto('/deploy-mistakes?subscribeError=Your%20account%20is%20locked%2C%20call%20555');
  await expect(page.getByText('Your account is locked')).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: 'Something went wrong' }).first()).toBeVisible();
  // re-using the confirm link does nothing
  await page.goto(link);
  await page.getByRole('button', { name: 'Confirm subscription' }).click();
  await expect(page.getByTestId('subscribe-confirm')).toContainText('expired or was already used');
});

test('own SEO: sitemap, robots, OG image, structured data', async ({ page, request }) => {
  const sm = await (await request.get('/sitemap.xml')).text();
  expect(sm).toContain(`${testEnv.APP_URL}/pricing`);
  expect(sm).not.toContain('/privacy');
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toMatch(/Disallow: \/app/);
  const og = await request.get('/og');
  expect(og.headers()['content-type']).toBe('image/png');
  await page.goto('/');
  const types = await page.locator('script[type="application/ld+json"]').evaluateAll((els) => els.map((e) => JSON.parse(e.textContent || '{}')['@type']));
  expect(types).toEqual(expect.arrayContaining(['SoftwareApplication', 'FAQPage']));
  expect(await page.locator('meta[property="og:image"]').getAttribute('content')).toContain('/og');
  expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toMatch(new RegExp(`^${testEnv.APP_URL}/?$`));
});

test('signup, add site, baseline, bad deploy, alerts, report, billing', async ({ page, request }) => {
  await setFixture(request, {});

  // --- sign up via magic link (DevMailer)
  await page.goto('/login');
  await page.getByLabel('Work email').fill(EMAIL);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByTestId('link-sent')).toBeVisible();
  const mail = await latestEmail(request, EMAIL, /sign-in link/);
  const link = mail.text.match(/https?:\/\/\S+\/auth\/verify\?\S+/)![0];
  await page.goto(link);
  await page.getByRole('button', { name: 'Continue to dashboard' }).click();
  await page.waitForURL(/\/app\/sites\/new\?welcome=1/);
  await expect(page.getByText('Your 14-day Agency trial has started')).toBeVisible();
  await expect(page.getByTestId('plan-pill')).toContainText('Agency (trial)');

  // --- SSRF guard on add-site
  await page.getByLabel('Site URL').fill('http://10.0.0.1/');
  await page.getByRole('button', { name: /Add site/ }).click();
  await expect(page.getByText(/private or reserved/)).toBeVisible();

  // --- add fixture site, wait for baseline
  await page.getByLabel('Site URL').fill(FIXTURE + '/');
  await page.getByLabel(/^Name/).fill('Acme Widgets');
  await page.getByRole('button', { name: /Add site/ }).click();
  await page.waitForURL(/\/app\/sites\/[0-9a-f-]{36}/);
  siteUrl = page.url().split('?')[0];
  await waitForText(page, 'No open issues', 90_000);
  await expect(page.getByTestId('status-badge').first()).toHaveText('OK');

  // a second client site (same fixture under another hostname) to populate the multi-client view
  await page.goto('/app/sites/new');
  await page.getByLabel('Site URL').fill(`http://localhost:${testEnv.FIXTURE_PORT}/`);
  await page.getByLabel(/^Name/).fill('Northwind Bakery');
  await page.getByRole('button', { name: /Add site/ }).click();
  await page.waitForURL(/\/app\/sites\/[0-9a-f-]{36}/);
  await waitForText(page, 'No open issues', 90_000);

  // --- bad deploy: mutate fixture, hit deploy webhook
  await page.goto(siteUrl);
  const deployUrl = await page.getByTestId('deploy-url').inputValue();
  expect(deployUrl).toContain('/api/hooks/deploy/');
  await setFixture(request, BAD_DEPLOY);
  const bad = await request.post(deployUrl.replace(/\/[^/]+$/, '/wrong-token'));
  expect(bad.status()).toBe(404);
  const hook = await request.post(deployUrl);
  expect(hook.status()).toBe(202);

  await page.goto(siteUrl);
  await expect(page.locator('[data-rule="noindex_added"]')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('[data-rule="canonical_host_changed"]')).toBeVisible();
  await expect(page.locator('[data-rule="page_404"]')).toBeVisible();
  await expect(page.locator('[data-rule="title_removed"]')).toBeVisible();
  await expect(page.locator('[data-rule="noindex_added"]')).toContainText('CRITICAL');
  await expect(page.locator('[data-rule="page_404"]')).toContainText('WARNING');
  await expect(page.getByTestId('status-badge').first()).toHaveText('Critical');
  await shot(page, 'site-issues');

  // --- dashboard
  await page.goto('/app');
  await expect(page.getByTestId('sites-table')).toContainText('Acme Widgets');
  await expect(page.getByText('All client sites')).toBeVisible();
  await shot(page, 'dashboard');

  // --- digest email
  const digest = await latestEmail(request, EMAIL, /\[Critical\] Acme Widgets/);
  expect(digest.text).toContain('CRITICAL: 1 page became noindex — Google will drop the affected pages from search results');
  expect(digest.text).toContain('1 page now declares a canonical on a different host');
  expect(digest.text).toContain('after a deploy');

  // --- client report (trial = agency: unbranded)
  await page.goto(siteUrl);
  const reportUrl = (await page.getByTestId('report-url').textContent())!.trim();
  await page.goto(reportUrl);
  await expect(page.getByTestId('report-summary')).toContainText('potential SEO problems were detected');
  await expect(page.getByTestId('report-branding')).toHaveCount(0);
  // M3: unbranded means no product name in the title or meta description either
  expect(await page.title()).not.toMatch(/IndexSiren/i);
  expect(await page.locator('meta[name="description"]').getAttribute('content')).not.toMatch(/IndexSiren/i);
  expect(await page.content()).not.toMatch(/IndexSiren/i);

  // --- noise controls: snooze one issue
  await page.goto(siteUrl);
  await page.locator('[data-rule="title_removed"]').getByRole('button', { name: 'Snooze 7d' }).click();
  await expect(page.locator('[data-rule="title_removed"]')).toHaveCount(0);
  await expect(page.getByText('1 snoozed')).toBeVisible();

  // --- L3: settings save works without JavaScript (plain form POST + redirect)
  {
    const noJs = await page.context().browser()!.newContext({ javaScriptEnabled: false, baseURL: testEnv.APP_URL });
    await noJs.addCookies(await page.context().cookies());
    const p2 = await noJs.newPage();
    await p2.goto(siteUrl);
    await p2.locator('#settings input[name=name]').fill('Acme Widgets Ltd');
    await Promise.all([p2.waitForURL(/saved=1/, { timeout: 15_000 }), p2.locator('#settings button').click()]);
    await expect(p2.getByText('Settings saved.')).toBeVisible();
    await p2.locator('#settings input[name=sitemapUrl]').fill('https://elsewhere.example/sitemap.xml');
    await Promise.all([p2.waitForURL(/settingsError=/, { timeout: 15_000 }), p2.locator('#settings button').click()]);
    await expect(p2.locator('#settings [role=alert]')).toContainText('same host');
    await noJs.close();
    await page.goto(siteUrl);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Acme Widgets Ltd');
  }

  // --- billing: start checkout (mock provider)
  await page.goto('/app/billing');
  await page.getByTestId('checkout-freelancer-monthly').click();
  await page.waitForURL(/\/billing\/mock-checkout/);
  await expect(page.getByTestId('mock-checkout')).toContainText('freelancer');

  // --- signed webhook fixture upgrades the plan
  const db = new pg.Client({ connectionString: testEnv.DATABASE_URL });
  await db.connect();
  const { rows } = await db.query(
    'select w.id from workspaces w join users u on u.id = w.owner_id where u.email = $1',
    [EMAIL],
  );
  const workspaceId = rows[0].id as string;
  const checkoutEvt = await db.query("select count(*)::int as n from events where name = 'checkout_started' and workspace_id = $1", [workspaceId]);
  expect(checkoutEvt.rows[0].n).toBe(1);

  const payload = JSON.stringify({
    id: `evt_e2e_${Date.now()}`,
    object: 'event',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test_e2e',
        object: 'checkout.session',
        mode: 'subscription',
        client_reference_id: workspaceId,
        customer: 'cus_e2e',
        subscription: 'sub_e2e',
        metadata: { workspace_id: workspaceId, plan: 'freelancer', interval: 'monthly' },
      },
    },
  });
  const stripe = new Stripe('sk_test_placeholder');
  const badSig = await request.post('/api/stripe/webhook', {
    data: payload,
    headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=deadbeef' },
  });
  expect(badSig.status()).toBe(400);
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret: testEnv.STRIPE_WEBHOOK_SECRET });
  const ok = await request.post('/api/stripe/webhook', { data: payload, headers: { 'content-type': 'application/json', 'stripe-signature': header } });
  expect(ok.status()).toBe(200);
  expect((await ok.json()).note).toBe('upgraded to freelancer');
  const dup = await request.post('/api/stripe/webhook', { data: payload, headers: { 'content-type': 'application/json', 'stripe-signature': header } });
  expect((await dup.json()).note).toBe('duplicate');

  await page.goto('/app/billing');
  await expect(page.getByTestId('current-plan')).toContainText('Freelancer');
  await expect(page.getByTestId('plan-pill')).toHaveText('Freelancer');
  // H3: a paying workspace is never offered a second Checkout, only the billing portal
  await expect(page.getByTestId('checkout-agency-monthly')).toHaveCount(0);
  await expect(page.getByTestId('change-agency')).toBeVisible();

  // Freelancer reports carry branding
  await page.goto(reportUrl);
  await expect(page.getByTestId('report-branding')).toContainText('Monitored by IndexSiren');
  await shot(page, 'client-report');

  // M5: the report link can be rotated from the UI; the old link stops working
  await page.goto(siteUrl);
  await page.getByTestId('rotate-report').click();
  await expect(page.getByTestId('report-url')).not.toHaveText(reportUrl);
  const old = await request.get(reportUrl);
  expect(old.status()).toBe(404);

  const active = await db.query("select count(*)::int as n from events where name = 'subscription_active' and workspace_id = $1", [workspaceId]);
  expect(active.rows[0].n).toBe(1);

  // --- site whose start URL already redirects to another domain at baseline
  const ins = await db.query(
    "insert into sites (workspace_id, name, url, host, deploy_token, report_token, status, last_crawl_at) values ($1, 'Old Brand', 'https://old-brand.example/', 'old-brand.example', $2, $3, 'ok', now()) returning id",
    [workspaceId, 'd'.repeat(24), 'r'.repeat(24) + Date.now()],
  );
  const oldId = ins.rows[0].id as string;
  const cr = await db.query(
    "insert into crawls (site_id, trigger, status, page_count, start_final_url, finished_at) values ($1, 'initial', 'done', 1, $2, now()) returning id",
    [oldId, `http://localhost:${testEnv.FIXTURE_PORT}/`],
  );
  await db.query('update sites set baseline_crawl_id = $1 where id = $2', [cr.rows[0].id, oldId]);
  await page.goto('/app');
  await expect(page.getByTestId('offsite-badge')).toContainText(`Redirects to localhost:${testEnv.FIXTURE_PORT}`);
  await page.goto(`/app/sites/${oldId}`);
  await expect(page.getByTestId('offsite-banner')).toContainText('We’re monitoring the redirect only');
  await page.getByTestId('add-redirect-target').click();
  await page.waitForURL(/\/app\/sites\/[0-9a-f-]{36}\?added=1&replaced=1/);
  await expect(page.getByTestId('replaced-notice')).toContainText('deploy-hook URL and client-report link are');
  expect(await page.getByTestId('deploy-url').inputValue()).toMatch(new RegExp(`/${'d'.repeat(24)}$`));
  expect(page.url()).not.toContain(oldId);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Old Brand');
  const gone = await db.query('select count(*)::int as n from sites where id = $1', [oldId]);
  expect(gone.rows[0].n).toBe(0);
  await db.end();
});
