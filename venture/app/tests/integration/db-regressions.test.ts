/**
 * DB-backed regression tests for QA findings H5 (stuck/duplicate crawls), M2 (resolve only
 * re-checked pages) and M4 (site-limit race). Uses a dedicated database (IT_DATABASE_URL,
 * default postgres://indexsiren:indexsiren@localhost:5432/indexsiren_it) which is wiped.
 * Skipped automatically if that database is unreachable.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';

const URL_ = process.env.IT_DATABASE_URL ?? 'postgres://indexsiren:indexsiren@localhost:5432/indexsiren_it';

async function reachable() {
  const c = new pg.Client({ connectionString: URL_, connectionTimeoutMillis: 1500 });
  try {
    await c.connect();
    await c.end();
    return true;
  } catch {
    return false;
  }
}
const up = await reachable();

describe.skipIf(!up)('DB regressions', () => {
  const env = { ...process.env };
  // Loaded lazily after DATABASE_URL points at the IT database.
  let m: {
    db: typeof import('@/lib/db');
    crawls: typeof import('@/lib/services/crawls');
    sites: typeof import('@/lib/services/sites');
    ws: typeof import('@/lib/services/workspace');
  };
  let wsId = '';
  let siteId = '';

  beforeAll(async () => {
    process.env.DATABASE_URL = URL_;
    process.env.APP_ENV = 'test';
    process.env.SSRF_TEST_ALLOW_HOSTS = '127.0.0.1,localhost';
    const c = new pg.Client({ connectionString: URL_ });
    await c.connect();
    await c.query('drop schema if exists public cascade; create schema public; drop schema if exists pgboss cascade; drop schema if exists drizzle cascade;');
    await c.end();
    const { drizzle } = await import('drizzle-orm/node-postgres');
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    const pool = new pg.Pool({ connectionString: URL_ });
    await migrate(drizzle(pool), { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
    await pool.end();
    m = {
      db: await import('@/lib/db'),
      crawls: await import('@/lib/services/crawls'),
      sites: await import('@/lib/services/sites'),
      ws: await import('@/lib/services/workspace'),
    };
    const d = m.db.db();
    const S = m.db.schema;
    const [u] = await d.insert(S.users).values({ email: 'it@example.test' }).returning();
    const [w] = await d.insert(S.workspaces).values({ name: 'it', ownerId: u.id, plan: 'free' }).returning();
    wsId = w.id;
    const [s] = await d
      .insert(S.sites)
      .values({ workspaceId: w.id, name: 's', url: 'http://127.0.0.1:1/', host: '127.0.0.1:1', deployToken: 'd'.repeat(24), reportToken: 'r'.repeat(24) })
      .returning();
    siteId = s.id;
  }, 60_000);

  afterAll(async () => {
    const { producer } = await import('@/lib/queue');
    await (await producer()).stop({ graceful: false }).catch(() => {});
    await m?.db.pool().end().catch(() => {});
    process.env = env;
  });

  it('H5: concurrent requests create exactly one active crawl per site (DB guard)', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => m.crawls.requestCrawl(siteId, 'deploy')));
    const ids = new Set(results.map((r) => r.crawl.id));
    expect(ids.size).toBe(1);
    expect(results.filter((r) => !r.reused)).toHaveLength(1);
  });

  it('H5: a crawl can only be claimed once (no duplicate concurrent runs)', async () => {
    const d = m.db.db();
    const S = m.db.schema;
    const { eq } = await import('drizzle-orm');
    const [active] = await m.crawls.activeCrawl(siteId);
    // Two workers race to run the same crawl id; the target is unreachable so it ends quickly.
    await Promise.all([m.crawls.runCrawl(active.id), m.crawls.runCrawl(active.id)]);
    const [row] = await d.select().from(S.crawls).where(eq(S.crawls.id, active.id));
    expect(['done', 'failed']).toContain(row.status);
    const pages = await d.select().from(S.pages).where(eq(S.pages.crawlId, active.id));
    // Pages would be duplicated (or the unique index would throw) if both runs had executed.
    expect(new Set(pages.map((p) => p.url)).size).toBe(pages.length);
  });

  it('H5: a running crawl with a stale heartbeat is reaped and no longer blocks new crawls', async () => {
    const d = m.db.db();
    const S = m.db.schema;
    const { eq, and, inArray } = await import('drizzle-orm');
    await d.delete(S.crawls).where(and(eq(S.crawls.siteId, siteId), inArray(S.crawls.status, ['queued', 'running'])));
    const old = new Date(Date.now() - 2 * 86_400_000);
    const [stuck] = await d.insert(S.crawls).values({ siteId, trigger: 'deploy', status: 'running', startedAt: old, heartbeatAt: old, createdAt: old }).returning();
    const r = await m.crawls.requestCrawl(siteId, 'deploy');
    expect(r.reused).toBe(false);
    expect(r.crawl.id).not.toBe(stuck.id);
    const [after] = await d.select().from(S.crawls).where(eq(S.crawls.id, stuck.id));
    expect(after.status).toBe('failed');
    expect(after.error).toMatch(/Stopped responding/);
    // A fresh running crawl (recent heartbeat) is NOT reaped.
    await d.delete(S.crawls).where(eq(S.crawls.id, r.crawl.id));
    const [live] = await d.insert(S.crawls).values({ siteId, trigger: 'manual', status: 'running', startedAt: new Date(), heartbeatAt: new Date() }).returning();
    expect(await m.crawls.reapStaleCrawls(siteId)).toBe(0);
    const again = await m.crawls.requestCrawl(siteId, 'deploy');
    expect(again.reused).toBe(true);
    expect(again.crawl.id).toBe(live.id);
    await d.update(S.crawls).set({ status: 'done' }).where(eq(S.crawls.id, live.id));
  });

  it('M2: issues on pages not re-checked stay open (no resolve -> re-alert loop)', async () => {
    const d = m.db.db();
    const S = m.db.schema;
    const { eq } = await import('drizzle-orm');
    const [c1] = await d.insert(S.crawls).values({ siteId, trigger: 'manual', status: 'done' }).returning();
    const change = (url: string) => ({ rule: 'noindex_added' as const, severity: 'critical' as const, url, before: 'index', after: 'noindex', fingerprint: `noindex_added|${url}` });
    const a = 'http://127.0.0.1:1/a';
    const b = 'http://127.0.0.1:1/b';
    const first = await m.crawls.persistIssues(siteId, c1.id, [change(a), change(b)], new Set([a, b]));
    expect(first).toHaveLength(2);
    // Next crawl: /a was not fetched (robots block / page cap), /b was fetched and is fixed.
    const [c2] = await d.insert(S.crawls).values({ siteId, trigger: 'manual', status: 'done' }).returning();
    const second = await m.crawls.persistIssues(siteId, c2.id, [], new Set([b]));
    expect(second).toHaveLength(0);
    const rows = await d.select().from(S.issues).where(eq(S.issues.siteId, siteId));
    expect(rows.find((r) => r.url === a)!.status).toBe('open');
    expect(rows.find((r) => r.url === b)!.status).toBe('resolved');
    // Third crawl sees /a still broken: NOT a new issue, so no second digest.
    const [c3] = await d.insert(S.crawls).values({ siteId, trigger: 'manual', status: 'done' }).returning();
    const third = await m.crawls.persistIssues(siteId, c3.id, [change(a)], new Set([a]));
    expect(third).toHaveLength(0);
  });

  it('lifecycle: idempotent per key, respects opt-out, transactional ignores opt-out', async () => {
    const lc = await import('@/lib/mail/lifecycle');
    const d = m.db.db();
    const S = m.db.schema;
    const { eq } = await import('drizzle-orm');
    const before = (await d.select().from(S.devEmails)).length;
    expect((await lc.sendLifecycle('welcome', wsId, `welcome:${wsId}`)).sent).toBe(true);
    expect((await lc.sendLifecycle('welcome', wsId, `welcome:${wsId}`)).reason).toBe('duplicate');
    const mails = await d.select().from(S.devEmails);
    expect(mails.length).toBe(before + 1);
    const welcome = mails.find((x) => x.subject.startsWith('Welcome'))!;
    expect(welcome.text).toContain('deploy hook');
    expect(welcome.text).toMatch(/Email preferences \/ unsubscribe: http.*\/email\/preferences\?u=/);
    expect(welcome.text).toContain('[Postal address');
    // opt out: lifecycle suppressed, payment_failed still sent
    const [ws] = await d.select().from(S.workspaces).where(eq(S.workspaces.id, wsId));
    await lc.setLifecycleEmails(ws.ownerId, false);
    expect((await lc.sendLifecycle('trial_ending', wsId, `trial_ending:${wsId}`)).reason).toBe('opted_out');
    expect((await lc.sendLifecycle('payment_failed', wsId, `payment_failed:${wsId}:x`)).sent).toBe(true);
    await lc.setLifecycleEmails(ws.ownerId, true);
    expect(lc.verifyPrefsToken(ws.ownerId, lc.prefsToken(ws.ownerId))).toBe(true);
    expect(lc.verifyPrefsToken(ws.ownerId, 'x'.repeat(32))).toBe(false);
  });

  it('lifecycle: day-11 trial reminder once; trial end email on downgrade', async () => {
    const lc = await import('@/lib/mail/lifecycle');
    const { expireTrials } = await import('@/lib/services/scheduler');
    const d = m.db.db();
    const S = m.db.schema;
    const { eq } = await import('drizzle-orm');
    const [u] = await d.insert(S.users).values({ email: 'trial@example.test' }).returning();
    const [w] = await d.insert(S.workspaces).values({ name: 't', ownerId: u.id, plan: 'agency_trial', trialEndsAt: new Date(Date.now() + 2.5 * 86_400_000) }).returning();
    const [w2] = await d.insert(S.workspaces).values({ name: 't2', ownerId: u.id, plan: 'agency_trial', trialEndsAt: new Date(Date.now() + 9 * 86_400_000) }).returning();
    expect(await lc.sendTrialEndingReminders()).toBe(1);
    expect(await lc.sendTrialEndingReminders()).toBe(0);
    const sent = await d.select().from(S.devEmails).where(eq(S.devEmails.to, 'trial@example.test'));
    expect(sent.map((x) => x.subject)).toEqual([expect.stringMatching(/trial ends on/)]);
    await d.update(S.workspaces).set({ trialEndsAt: new Date(Date.now() - 1000) }).where(eq(S.workspaces.id, w.id));
    expect(await expireTrials()).toBeGreaterThanOrEqual(1);
    const after = await d.select().from(S.devEmails).where(eq(S.devEmails.to, 'trial@example.test'));
    expect(after.some((x) => /trial has ended/.test(x.subject))).toBe(true);
    expect(w2.plan).toBe('agency_trial');
  });

  it('R4-L4: transactional emails carry no List-Unsubscribe; lifecycle ones do', async () => {
    const lc = await import('@/lib/mail/lifecycle');
    const mailer = await import('@/lib/mail/mailer');
    const sent: { subject: string; headers?: Record<string, string> }[] = [];
    mailer.setMailerForTests({ send: async (msg) => void sent.push(msg) });
    try {
      await lc.sendLifecycle('payment_failed', wsId, `payment_failed:${wsId}:hdr`);
      await lc.sendLifecycle('trial_ending', wsId, `trial_ending:${wsId}:hdr`);
    } finally {
      mailer.setMailerForTests(null);
    }
    expect(sent[0].headers?.['List-Unsubscribe']).toBeUndefined();
    expect(sent[1].headers?.['List-Unsubscribe']).toMatch(/api\/email\/unsubscribe/);
  });

  it('R4-L1: subscribing an already-confirmed address looks identical and sends nothing', async () => {
    const subs = await import('@/lib/services/subscribers');
    const d = m.db.db();
    const S = m.db.schema;
    const { eq } = await import('drizzle-orm');
    expect(await subs.requestSubscription('reader@example.test', '1.1.1.1')).toBe('sent');
    const [row] = await d.select().from(S.subscribers).where(eq(S.subscribers.email, 'reader@example.test'));
    await d.update(S.subscribers).set({ status: 'confirmed', confirmTokenHash: null }).where(eq(S.subscribers.id, row.id));
    const before = (await d.select().from(S.devEmails).where(eq(S.devEmails.to, 'reader@example.test'))).length;
    expect(await subs.requestSubscription('reader@example.test', '1.1.1.2')).toBe('sent');
    expect((await d.select().from(S.devEmails).where(eq(S.devEmails.to, 'reader@example.test'))).length).toBe(before);
    await expect(subs.requestSubscription('not-an-email', '1.1.1.3')).rejects.toMatchObject({ code: 'invalid_email' });
  });

  it('R4-L3: "Add X instead" keeps the deploy-hook and report secrets', async () => {
    const d = m.db.db();
    const S = m.db.schema;
    const { eq } = await import('drizzle-orm');
    await d.delete(S.sites).where(eq(S.sites.workspaceId, wsId));
    await d.update(S.workspaces).set({ plan: 'agency', trialEndsAt: null }).where(eq(S.workspaces.id, wsId));
    const [old] = await d
      .insert(S.sites)
      .values({ workspaceId: wsId, name: 'Old', url: 'https://old-brand.example/', host: 'old-brand.example', deployToken: 'D'.repeat(32), reportToken: 'R'.repeat(32) })
      .returning();
    const [c] = await d.insert(S.crawls).values({ siteId: old.id, trigger: 'initial', status: 'done', startFinalUrl: 'http://localhost:4999/' }).returning();
    await d.update(S.sites).set({ baselineCrawlId: c.id }).where(eq(S.sites.id, old.id));
    const ws = (await m.ws.getWorkspace(wsId))!;
    const [fresh] = await d.select().from(S.sites).where(eq(S.sites.id, old.id));
    const created = await m.sites.replaceWithRedirectTarget(ws, fresh);
    const [row] = await d.select().from(S.sites).where(eq(S.sites.id, created.id));
    expect(row.host).toBe('localhost:4999');
    expect(row.deployToken).toBe('D'.repeat(32));
    expect(row.reportToken).toBe('R'.repeat(32));
    expect(row.name).toBe('Old');
    await d.update(S.workspaces).set({ plan: 'free' }).where(eq(S.workspaces.id, wsId));
  });

  it('M4: parallel add-site requests cannot exceed the plan limit', async () => {
    const d = m.db.db();
    const S = m.db.schema;
    const { eq } = await import('drizzle-orm');
    await d.delete(S.sites).where(eq(S.sites.workspaceId, wsId));
    const ws = (await m.ws.getWorkspace(wsId))!;
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) => m.sites.createSite(ws, { url: `http://127.0.0.1:${4600 + i}/` })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(rejected.every((r) => /plan includes 1 site/.test(String(r.reason?.message)))).toBe(true);
    expect(await m.sites.siteCount(wsId)).toBe(1);
  });
});
