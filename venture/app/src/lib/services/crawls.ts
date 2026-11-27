import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { db, schema } from '../db';
import { enqueue, QUEUES } from '../queue';
import { crawlSite } from '../crawler/crawl';
import type { CrawlResult, PageSnapshot, SiteSnapshot } from '../crawler/types';
import { diffCrawls, SEVERITY_RANK, type Change, type Severity } from '../diff/engine';
import { activeSiteIds } from '../plans';
import { limitsFor, getWorkspace } from './workspace';
import { refreshSiteStatus } from './sites';
import { sendDigest } from '../alerts/digest';
import { track } from '../events';

export type CrawlTrigger = 'initial' | 'scheduled' | 'deploy' | 'manual';
type Crawl = typeof schema.crawls.$inferSelect;

/** Create (or reuse an in-flight) crawl for a site and enqueue it. */
export async function requestCrawl(siteId: string, trigger: CrawlTrigger): Promise<{ crawl: Crawl; reused: boolean }> {
  const d = db();
  const [active] = await d
    .select()
    .from(schema.crawls)
    .where(and(eq(schema.crawls.siteId, siteId), inArray(schema.crawls.status, ['queued', 'running'])))
    .limit(1);
  if (active) return { crawl: active, reused: true };
  const [crawl] = await d.insert(schema.crawls).values({ siteId, trigger }).returning();
  const [site] = await d.select().from(schema.sites).where(eq(schema.sites.id, siteId));
  const ws = site ? await getWorkspace(site.workspaceId) : null;
  const priority = ws && limitsFor(ws).priorityCrawl ? 10 : trigger === 'deploy' || trigger === 'initial' ? 5 : 0;
  await enqueue(QUEUES.crawl, { crawlId: crawl.id }, { priority });
  return { crawl, reused: false };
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
      status: 'done',
      finishedAt: new Date(),
      pageCount: r.pages.filter((p) => p.status !== -1).length,
      robotsStatus: r.site.robotsStatus,
      robotsTxt: r.site.robotsTxt,
      sitemapUrl: r.site.sitemapUrl,
      sitemapFound: r.site.sitemapFound,
      sitemapUrlCount: r.site.sitemapUrlCount,
      notes: r.notes,
    })
    .where(eq(schema.crawls.id, crawlId));
}

/**
 * Reconcile diff output with stored issues. Returns the issues that are new this crawl.
 * - Same fingerprint already open/snoozed -> keep (update last crawl); not "new".
 * - Open/snoozed issue no longer produced -> resolved.
 * - Expired snoozes are reopened.
 */
export async function persistIssues(siteId: string, crawlId: string, changes: Change[]) {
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
  const gone = existing.filter((i) => !seen.has(i.fingerprint)).map((i) => i.id);
  if (gone.length) await d.update(schema.issues).set({ status: 'resolved', resolvedAt: now }).where(inArray(schema.issues.id, gone));
  let inserted: (typeof schema.issues.$inferSelect)[] = [];
  for (let i = 0; i < fresh.length; i += 200) {
    inserted = inserted.concat(await d.insert(schema.issues).values(fresh.slice(i, i + 200)).returning());
  }
  return inserted;
}

/** Worker entry: run one crawl end-to-end. */
export async function runCrawl(crawlId: string) {
  const d = db();
  const [crawl] = await d.select().from(schema.crawls).where(eq(schema.crawls.id, crawlId));
  if (!crawl || crawl.status === 'done') return;
  const [site] = await d.select().from(schema.sites).where(eq(schema.sites.id, crawl.siteId));
  if (!site) return;
  const ws = await getWorkspace(site.workspaceId);
  if (!ws) return;
  const limits = limitsFor(ws);

  // Paused because over the plan's site limit (e.g. after downgrade)?
  const allSites = await d.select({ id: schema.sites.id, createdAt: schema.sites.createdAt }).from(schema.sites).where(eq(schema.sites.workspaceId, ws.id));
  if (!activeSiteIds(allSites, limits).has(site.id)) {
    await d.update(schema.crawls).set({ status: 'failed', error: `Paused: over the ${limits.name} plan site limit`, finishedAt: new Date() }).where(eq(schema.crawls.id, crawlId));
    return;
  }

  await d.update(schema.crawls).set({ status: 'running', startedAt: new Date() }).where(eq(schema.crawls.id, crawlId));
  const baseline = site.baselineCrawlId ? await loadSnapshot(site.baselineCrawlId) : null;

  let result: CrawlResult;
  try {
    result = await crawlSite({
      startUrl: site.url,
      sitemapUrl: site.sitemapUrl,
      maxPages: limits.pagesPerSite,
      seedUrls: baseline?.pages.map((p) => p.url) ?? [],
    });
  } catch (e) {
    await d.update(schema.crawls).set({ status: 'failed', error: (e as Error).message, finishedAt: new Date() }).where(eq(schema.crawls.id, crawlId));
    await d.update(schema.sites).set({ status: 'error', lastCrawlAt: new Date() }).where(eq(schema.sites.id, site.id));
    return;
  }
  await storeResult(crawlId, result);
  await d.update(schema.sites).set({ lastCrawlAt: new Date() }).where(eq(schema.sites.id, site.id));

  let newIssues: (typeof schema.issues.$inferSelect)[] = [];
  if (!baseline) {
    await d.update(schema.sites).set({ baselineCrawlId: crawlId, status: 'ok' }).where(eq(schema.sites.id, site.id));
  } else {
    const changes = diffCrawls(baseline, { site: result.site, pages: result.pages }, { ignorePatterns: site.ignorePatterns });
    newIssues = await persistIssues(site.id, crawlId, changes);
    await refreshSiteStatus(site.id);
    await d.update(schema.crawls).set({ newIssueCount: newIssues.length }).where(eq(schema.crawls.id, crawlId));
  }
  await track('crawl_completed', { workspaceId: ws.id, props: { siteId: site.id, trigger: crawl.trigger, pages: result.pages.length, newIssues: newIssues.length } });

  const threshold = site.alertMinSeverity as Severity | 'off';
  if (threshold !== 'off' && newIssues.some((i) => SEVERITY_RANK[i.severity as Severity] >= SEVERITY_RANK[threshold])) {
    const [fresh] = await d.select().from(schema.sites).where(eq(schema.sites.id, site.id));
    await sendDigest({ ws, site: fresh, crawl: { ...crawl, trigger: crawl.trigger }, newIssues, limits });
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
