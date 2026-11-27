import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { enqueue, QUEUES } from '../queue';
import { crawlSite } from '../crawler/crawl';
import type { CrawlResult, PageSnapshot, SiteSnapshot } from '../crawler/types';
import { diffCrawls, SEVERITY_RANK, type Change, type Severity } from '../diff/engine';
import { activeSiteIds, crawlBudgetSeconds, crawlJobExpirySeconds, PLANS, STALE_HEARTBEAT_SECONDS, STALE_QUEUED_SECONDS } from '../plans';
import { limitsFor, getWorkspace } from './workspace';
import { refreshSiteStatus } from './sites';
import { sendDigest } from '../alerts/digest';
import { auditCrawl } from '../diff/audit';
import { sendLifecycle } from '../mail/lifecycle';
import { track } from '../events';

export type CrawlTrigger = 'initial' | 'scheduled' | 'deploy' | 'manual';
type Crawl = typeof schema.crawls.$inferSelect;

/** Mark crawls that stopped heart-beating (worker crash/restart) or never started as failed. */
export async function reapStaleCrawls(siteId?: string): Promise<number> {
  const rows = await db().execute<{ id: string }>(sql`
    update crawls set status = 'failed', finished_at = now(),
      error = case when status = 'running' then 'Stopped responding (worker restarted or crashed); a new check can run'
                   else 'Never started (job lost); a new check can run' end
    where (${siteId ?? null}::uuid is null or site_id = ${siteId ?? null}::uuid)
      and ((status = 'running' and coalesce(heartbeat_at, started_at, created_at) < now() - make_interval(secs => ${STALE_HEARTBEAT_SECONDS}))
        or (status = 'queued' and created_at < now() - make_interval(secs => ${STALE_QUEUED_SECONDS})))
    returning id`);
  return rows.rows.length;
}

/**
 * Create (or reuse the in-flight) crawl for a site and enqueue it. A partial unique index
 * guarantees at most one queued/running crawl per site, even under concurrent requests.
 */
export async function requestCrawl(siteId: string, trigger: CrawlTrigger): Promise<{ crawl: Crawl; reused: boolean }> {
  const d = db();
  await reapStaleCrawls(siteId);
  const [inserted] = await d.insert(schema.crawls).values({ siteId, trigger }).onConflictDoNothing().returning();
  if (!inserted) {
    const [active] = await activeCrawl(siteId);
    if (active) return { crawl: active, reused: true };
    throw new Error('Could not create crawl');
  }
  const [site] = await d.select().from(schema.sites).where(eq(schema.sites.id, siteId));
  const ws = site ? await getWorkspace(site.workspaceId) : null;
  const limits = ws ? limitsFor(ws) : PLANS.free;
  const priority = limits.priorityCrawl ? 10 : trigger === 'deploy' || trigger === 'initial' ? 5 : 0;
  await enqueue(QUEUES.crawl, { crawlId: inserted.id }, { priority, expireInSeconds: crawlJobExpirySeconds(limits) });
  return { crawl: inserted, reused: false };
}

export function activeCrawl(siteId: string) {
  return db()
    .select()
    .from(schema.crawls)
    .where(and(eq(schema.crawls.siteId, siteId), inArray(schema.crawls.status, ['queued', 'running'])))
    .limit(1);
}

function toSnapshot(p: typeof schema.pages.$inferSelect): PageSnapshot {
  return {
    url: p.url,
    finalUrl: p.finalUrl,
    status: p.status,
    redirectChain: p.redirectChain,
    contentType: p.contentType,
    title: p.title,
    metaDescription: p.metaDescription,
    h1: p.h1,
    canonical: p.canonical,
    metaRobots: p.metaRobots,
    xRobotsTag: p.xRobotsTag,
    hreflang: p.hreflang,
    jsonld: p.jsonld ?? null,
    internalLinkCount: p.internalLinkCount,
    contentHash: p.contentHash,
    error: p.error,
  };
}

export async function loadSnapshot(crawlId: string): Promise<{ site: SiteSnapshot; pages: PageSnapshot[] } | null> {
  const d = db();
  const [c] = await d.select().from(schema.crawls).where(eq(schema.crawls.id, crawlId));
  if (!c) return null;
  const pages = await d.select().from(schema.pages).where(eq(schema.pages.crawlId, crawlId));
  return {
    site: {
      robotsStatus: c.robotsStatus,
      robotsTxt: c.robotsTxt,
      sitemapUrl: c.sitemapUrl,
      sitemapFound: c.sitemapFound ?? false,
      sitemapUrlCount: c.sitemapUrlCount ?? 0,
      effectiveUrl: c.effectiveUrl,
      startFinalUrl: c.startFinalUrl,
    },
    pages: pages.map(toSnapshot),
  };
}

async function storeResult(crawlId: string, r: CrawlResult) {
  const d = db();
  const rows = r.pages.map((p) => ({ crawlId, ...p, jsonld: p.jsonld ?? null }));
  for (let i = 0; i < rows.length; i += 200) {
    await d.insert(schema.pages).values(rows.slice(i, i + 200)).onConflictDoNothing();
  }
  await d
    .update(schema.crawls)
    .set({
      // status stays 'running' until issues and alerts are processed (see runCrawl), so anyone
      // waiting for 'done' sees the digest already sent.
      pageCount: r.pages.filter((p) => p.status !== -1).length,
      robotsStatus: r.site.robotsStatus,
      robotsTxt: r.site.robotsTxt,
      sitemapUrl: r.site.sitemapUrl,
      sitemapFound: r.site.sitemapFound,
      sitemapUrlCount: r.site.sitemapUrlCount,
      notes: r.notes,
      effectiveUrl: r.site.effectiveUrl ?? null,
      startFinalUrl: r.site.startFinalUrl ?? null,
    })
    .where(eq(schema.crawls.id, crawlId));
}

/**
 * Reconcile diff output with stored issues. Returns the issues that are new this crawl.
 * - Same fingerprint already open/snoozed -> keep (update last crawl); not "new".
 * - Open/snoozed issue no longer produced -> resolved, but ONLY if its page was actually
 *   re-fetched this crawl (or it is site-level). Pages skipped because of robots, the page cap
 *   or discovery give no signal, so their issues stay as they are (no resolve -> re-alert loop).
 * - Expired snoozes are reopened.
 */
export async function persistIssues(siteId: string, crawlId: string, changes: Change[], checkedUrls?: Set<string>) {
  const d = db();
  const existing = await d
    .select()
    .from(schema.issues)
    .where(and(eq(schema.issues.siteId, siteId), ne(schema.issues.status, 'resolved')));
  const byFp = new Map(existing.map((i) => [i.fingerprint, i]));
  const seen = new Set<string>();
  const fresh: (typeof schema.issues.$inferInsert)[] = [];
  const now = new Date();
  for (const c of changes) {
    if (seen.has(c.fingerprint)) continue;
    seen.add(c.fingerprint);
    const ex = byFp.get(c.fingerprint);
    if (ex) {
      const reopen = ex.status === 'snoozed' && ex.snoozedUntil && ex.snoozedUntil <= now;
      await d
        .update(schema.issues)
        .set({ lastCrawlId: crawlId, after: c.after, severity: c.severity, ...(reopen ? { status: 'open', snoozedUntil: null } : {}) })
        .where(eq(schema.issues.id, ex.id));
    } else {
      fresh.push({
        siteId,
        firstCrawlId: crawlId,
        lastCrawlId: crawlId,
        rule: c.rule,
        severity: c.severity,
        url: c.url,
        fingerprint: c.fingerprint,
        before: c.before,
        after: c.after,
      });
    }
  }
  const gone = existing.filter((i) => !seen.has(i.fingerprint) && (!checkedUrls || i.url === null || checkedUrls.has(i.url))).map((i) => i.id);
  if (gone.length) await d.update(schema.issues).set({ status: 'resolved', resolvedAt: now }).where(inArray(schema.issues.id, gone));
  let inserted: (typeof schema.issues.$inferSelect)[] = [];
  for (let i = 0; i < fresh.length; i += 200) {
    inserted = inserted.concat(await d.insert(schema.issues).values(fresh.slice(i, i + 200)).returning());
  }
  return inserted;
}

/** Worker entry: run one crawl end-to-end. Safe to call twice: only one caller can claim it. */
export async function runCrawl(crawlId: string, signal?: AbortSignal) {
  const d = db();
  // Atomic claim: queued -> running. A retried/duplicate job finds nothing to claim.
  const [crawl] = await d
    .update(schema.crawls)
    .set({ status: 'running', startedAt: new Date(), heartbeatAt: new Date() })
    .where(and(eq(schema.crawls.id, crawlId), eq(schema.crawls.status, 'queued')))
    .returning();
  if (!crawl) return;
  const fail = async (error: string, siteStatus?: string) => {
    await d.update(schema.crawls).set({ status: 'failed', error, finishedAt: new Date() }).where(eq(schema.crawls.id, crawlId));
    if (siteStatus) await d.update(schema.sites).set({ status: siteStatus, lastCrawlAt: new Date() }).where(eq(schema.sites.id, crawl.siteId));
  };
  try {
    const [site] = await d.select().from(schema.sites).where(eq(schema.sites.id, crawl.siteId));
    if (!site) return fail('Site deleted');
    const ws = await getWorkspace(site.workspaceId);
    if (!ws) return fail('Workspace deleted');
    const limits = limitsFor(ws);

    // Paused because over the plan's site limit (e.g. after downgrade)?
    const allSites = await d.select({ id: schema.sites.id, createdAt: schema.sites.createdAt }).from(schema.sites).where(eq(schema.sites.workspaceId, ws.id));
    if (!activeSiteIds(allSites, limits).has(site.id)) return fail(`Paused: over the ${limits.name} plan site limit`);

    const baseline = site.baselineCrawlId ? await loadSnapshot(site.baselineCrawlId) : null;

    let lastBeat = Date.now();
    const beat = async () => {
      lastBeat = Date.now();
      await d.update(schema.crawls).set({ heartbeatAt: new Date() }).where(eq(schema.crawls.id, crawlId));
    };
    // Heartbeat even when pages are slow (Crawl-delay, slow hosts).
    const hbTimer = setInterval(() => void beat().catch(() => {}), 60_000);
    let result: CrawlResult;
    try {
      result = await crawlSite({
        startUrl: site.url,
        sitemapUrl: site.sitemapUrl,
        maxPages: limits.pagesPerSite,
        seedUrls: baseline?.pages.map((p) => p.url) ?? [],
        maxDurationMs: crawlBudgetSeconds(limits) * 1000,
        baselineEffectiveUrl: baseline?.site.effectiveUrl ?? null,
        signal,
        onProgress: async () => {
          if (Date.now() - lastBeat > 15_000) await beat();
        },
      });
    } catch (e) {
      return fail((e as Error).message, 'error');
    } finally {
      clearInterval(hbTimer);
    }
    await storeResult(crawlId, result);
    await d.update(schema.sites).set({ lastCrawlAt: new Date() }).where(eq(schema.sites.id, site.id));

    let newIssues: (typeof schema.issues.$inferSelect)[] = [];
    if (!baseline) {
      await d.update(schema.sites).set({ baselineCrawlId: crawlId, status: 'ok' }).where(eq(schema.sites.id, site.id));
      // "First check results" email: once per workspace (its first baseline), with today's problems.
      try {
        const audit = auditCrawl(site.url, result);
        await sendLifecycle('first_check', ws.id, `first_check:${ws.id}`, {
          siteName: site.name,
          siteUrl: site.url,
          sitePath: `/app/sites/${site.id}`,
          pagesChecked: audit.pagesChecked,
          findings: audit.findings.map((f) => ({ severity: f.severity, title: f.title })),
        });
      } catch (e) {
        console.error('[lifecycle] first_check email failed', e);
      }
    } else {
      const changes = diffCrawls(baseline, { site: result.site, pages: result.pages }, { ignorePatterns: site.ignorePatterns });
      const checked = new Set(result.pages.filter((p) => p.status !== -1).map((p) => p.url));
      newIssues = await persistIssues(site.id, crawlId, changes, checked);
      await refreshSiteStatus(site.id);
      await d.update(schema.crawls).set({ newIssueCount: newIssues.length }).where(eq(schema.crawls.id, crawlId));
    }
    await track('crawl_completed', { workspaceId: ws.id, props: { siteId: site.id, trigger: crawl.trigger, pages: result.pages.length, newIssues: newIssues.length } });

    const threshold = site.alertMinSeverity as Severity | 'off';
    if (threshold !== 'off' && newIssues.some((i) => SEVERITY_RANK[i.severity as Severity] >= SEVERITY_RANK[threshold])) {
      const [fresh] = await d.select().from(schema.sites).where(eq(schema.sites.id, site.id));
      await sendDigest({ ws, site: fresh, crawl: { ...crawl, trigger: crawl.trigger }, newIssues, limits });
    }
    await d.update(schema.crawls).set({ status: 'done', finishedAt: new Date() }).where(eq(schema.crawls.id, crawlId));
  } catch (e) {
    console.error('[crawl] unexpected failure', crawlId, e);
    await fail(`Internal error: ${(e as Error).message}`.slice(0, 500)).catch(() => {});
  }
}

export async function crawlHistory(siteId: string, limit = 20) {
  return db().select().from(schema.crawls).where(eq(schema.crawls.siteId, siteId)).orderBy(desc(schema.crawls.createdAt)).limit(limit);
}

export async function latestDoneCrawl(siteId: string) {
  const [c] = await db()
    .select()
    .from(schema.crawls)
    .where(and(eq(schema.crawls.siteId, siteId), eq(schema.crawls.status, 'done')))
    .orderBy(desc(schema.crawls.createdAt))
    .limit(1);
  return c ?? null;
}
