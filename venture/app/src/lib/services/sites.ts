import { and, count, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { assertPublicUrl, SsrfError } from '../crawler/ssrf';
import { normalizeUrl, offsiteRedirectTarget } from '../crawler/url';
import { randomToken } from '../crypto';
import { canAddSite, canUseSlack } from '../plans';
import { limitsFor, type Workspace } from './workspace';
import { track } from '../events';
import { requestCrawl } from './crawls';

export type Site = typeof schema.sites.$inferSelect;

export class UserError extends Error {}

/** Accept "example.com", "https://example.com/path" etc. Returns normalized URL or throws UserError. */
export async function validateSiteUrl(input: string): Promise<URL> {
  let raw = input.trim();
  if (!raw) throw new UserError('Enter a URL.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = 'https://' + raw;
  const n = normalizeUrl(raw);
  if (!n) throw new UserError('That does not look like a valid http(s) URL.');
  try {
    return await assertPublicUrl(n);
  } catch (e) {
    if (e instanceof SsrfError) throw new UserError(e.message);
    throw e;
  }
}

export function isValidSlackWebhook(u: string): boolean {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && url.hostname === 'hooks.slack.com' && url.pathname.startsWith('/services/') && !url.port;
  } catch {
    return false;
  }
}

export async function siteCount(workspaceId: string): Promise<number> {
  const [r] = await db().select({ n: count() }).from(schema.sites).where(eq(schema.sites.workspaceId, workspaceId));
  return Number(r?.n ?? 0);
}

export async function createSite(ws: Workspace, input: { url: string; sitemapUrl?: string; name?: string }, userId?: string): Promise<Site> {
  const limits = limitsFor(ws);
  // Cheap early check for a friendly error; the authoritative check is inside the transaction.
  const early = canAddSite(limits, await siteCount(ws.id));
  if (!early.ok) throw new UserError(early.reason);
  const u = await validateSiteUrl(input.url);
  let sitemapUrl: string | null = null;
  if (input.sitemapUrl?.trim()) {
    const sm = normalizeUrl(input.sitemapUrl.trim(), u.toString());
    if (!sm || new URL(sm).host !== u.host) throw new UserError('The sitemap must be on the same host as the site.');
    sitemapUrl = sm;
  }
  // Lock the workspace row so concurrent add-site requests are serialised: count + insert
  // happen atomically and the plan's site limit cannot be exceeded by racing requests.
  const site = await db().transaction(async (tx) => {
    await tx.execute(sql`select id from workspaces where id = ${ws.id} for update`);
    const [r] = await tx.select({ n: count() }).from(schema.sites).where(eq(schema.sites.workspaceId, ws.id));
    const check = canAddSite(limits, Number(r?.n ?? 0));
    if (!check.ok) throw new UserError(check.reason);
    const [created] = await tx
      .insert(schema.sites)
      .values({
        workspaceId: ws.id,
        name: input.name?.trim().slice(0, 100) || u.host,
        url: u.toString(),
        host: u.host,
        sitemapUrl,
        deployToken: randomToken(24),
        reportToken: randomToken(24),
      })
      .returning();
    return created;
  });
  await track('site_added', { workspaceId: ws.id, userId, props: { host: u.host } });
  await requestCrawl(site.id, 'initial');
  return site;
}

export async function getSiteForWorkspace(siteId: string, workspaceId: string): Promise<Site | null> {
  if (typeof siteId !== 'string' || !/^[0-9a-f-]{36}$/i.test(siteId)) return null;
  const [s] = await db().select().from(schema.sites).where(and(eq(schema.sites.id, siteId), eq(schema.sites.workspaceId, workspaceId)));
  return s ?? null;
}

export async function listSites(workspaceId: string) {
  const d = db();
  const list = await d.select().from(schema.sites).where(eq(schema.sites.workspaceId, workspaceId)).orderBy(schema.sites.createdAt);
  if (!list.length) return [];
  const counts = await d
    .select({ siteId: schema.issues.siteId, severity: schema.issues.severity, n: count() })
    .from(schema.issues)
    .where(and(inArray(schema.issues.siteId, list.map((s) => s.id)), eq(schema.issues.status, 'open')))
    .groupBy(schema.issues.siteId, schema.issues.severity);
  const running = await d
    .select({ siteId: schema.crawls.siteId })
    .from(schema.crawls)
    .where(and(inArray(schema.crawls.siteId, list.map((s) => s.id)), inArray(schema.crawls.status, ['queued', 'running'])));
  const runningSet = new Set(running.map((r) => r.siteId));
  const baselineIds = list.map((s) => s.baselineCrawlId).filter((x): x is string => !!x);
  const baselines = baselineIds.length
    ? await d
        .select({ id: schema.crawls.id, startFinalUrl: schema.crawls.startFinalUrl, effectiveUrl: schema.crawls.effectiveUrl })
        .from(schema.crawls)
        .where(inArray(schema.crawls.id, baselineIds))
    : [];
  const baseById = new Map(baselines.map((b) => [b.id, b]));
  return list.map((s) => {
    const c = { critical: 0, warning: 0, info: 0 } as Record<string, number>;
    for (const r of counts) if (r.siteId === s.id) c[r.severity] = Number(r.n);
    const offsiteTarget = offsiteRedirectTarget(s.host, s.baselineCrawlId ? baseById.get(s.baselineCrawlId) : null);
    return { ...s, issueCounts: c, crawling: runningSet.has(s.id), offsiteTarget };
  });
}

export async function updateSiteSettings(
  ws: Workspace,
  site: Site,
  input: { name?: string; sitemapUrl?: string; slackWebhookUrl?: string; alertMinSeverity?: string; alertEmail?: boolean; ignorePatterns?: string },
) {
  const patch: Partial<typeof schema.sites.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name.trim().slice(0, 100) || site.host;
  if (input.sitemapUrl !== undefined) {
    if (!input.sitemapUrl.trim()) patch.sitemapUrl = null;
    else {
      const sm = normalizeUrl(input.sitemapUrl.trim(), site.url);
      if (!sm || new URL(sm).host !== site.host) throw new UserError('The sitemap must be on the same host as the site.');
      patch.sitemapUrl = sm;
    }
  }
  if (input.slackWebhookUrl !== undefined) {
    const v = input.slackWebhookUrl.trim();
    if (!v) patch.slackWebhookUrl = null;
    else {
      const gate = canUseSlack(limitsFor(ws));
      if (!gate.ok) throw new UserError(gate.reason);
      if (!isValidSlackWebhook(v)) throw new UserError('Slack webhook URLs look like https://hooks.slack.com/services/…');
      patch.slackWebhookUrl = v;
    }
  }
  if (input.alertMinSeverity !== undefined) {
    if (!['warning', 'critical', 'off'].includes(input.alertMinSeverity)) throw new UserError('Invalid alert threshold.');
    patch.alertMinSeverity = input.alertMinSeverity;
  }
  if (input.alertEmail !== undefined) patch.alertEmail = input.alertEmail;
  if (input.ignorePatterns !== undefined) {
    patch.ignorePatterns = input.ignorePatterns
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 100);
  }
  await db().update(schema.sites).set(patch).where(eq(schema.sites.id, site.id));
}

export async function deleteSite(site: Site) {
  await db().delete(schema.sites).where(eq(schema.sites.id, site.id));
}

/** Make the latest completed crawl the new baseline and resolve open issues. */
export async function acceptBaseline(site: Site) {
  const d = db();
  const [latest] = await d
    .select()
    .from(schema.crawls)
    .where(and(eq(schema.crawls.siteId, site.id), eq(schema.crawls.status, 'done')))
    .orderBy(desc(schema.crawls.createdAt))
    .limit(1);
  if (!latest) throw new UserError('No completed crawl yet.');
  await d.update(schema.sites).set({ baselineCrawlId: latest.id, status: 'ok' }).where(eq(schema.sites.id, site.id));
  await d
    .update(schema.issues)
    .set({ status: 'resolved', resolvedAt: new Date() })
    .where(and(eq(schema.issues.siteId, site.id), ne(schema.issues.status, 'resolved')));
}

export async function snoozeIssue(site: Site, issueId: string, days: number) {
  await db()
    .update(schema.issues)
    .set({ status: 'snoozed', snoozedUntil: new Date(Date.now() + days * 86_400_000) })
    .where(and(eq(schema.issues.id, issueId), eq(schema.issues.siteId, site.id)));
  await refreshSiteStatus(site.id);
}

export async function unsnoozeIssue(site: Site, issueId: string) {
  await db()
    .update(schema.issues)
    .set({ status: 'open', snoozedUntil: null })
    .where(and(eq(schema.issues.id, issueId), eq(schema.issues.siteId, site.id)));
  await refreshSiteStatus(site.id);
}

export async function refreshSiteStatus(siteId: string) {
  const d = db();
  const rows = await d
    .select({ severity: schema.issues.severity })
    .from(schema.issues)
    .where(and(eq(schema.issues.siteId, siteId), eq(schema.issues.status, 'open'), inArray(schema.issues.severity, ['critical', 'warning'])));
  const status = rows.some((r) => r.severity === 'critical') ? 'critical' : rows.length ? 'warning' : 'ok';
  await d
    .update(schema.sites)
    .set({ status: sql`case when ${schema.sites.lastCrawlAt} is null then 'pending' else ${status} end` })
    .where(eq(schema.sites.id, siteId));
  return status;
}

/** The off-domain destination the site's baseline start URL redirected to, if any. */
export async function siteOffsiteTarget(site: Site): Promise<string | null> {
  if (!site.baselineCrawlId) return null;
  const [c] = await db()
    .select({ startFinalUrl: schema.crawls.startFinalUrl, effectiveUrl: schema.crawls.effectiveUrl })
    .from(schema.crawls)
    .where(eq(schema.crawls.id, site.baselineCrawlId));
  return offsiteRedirectTarget(site.host, c);
}

/**
 * Replace a site whose start URL redirects off-domain with a new site for the destination.
 * Validates the destination first (SSRF guard), then deletes the old site (freeing its plan
 * slot) and creates the new one with the same name, alert settings, deploy-hook secret and
 * client-report link. Check history starts fresh (it belonged to the old URL).
 */
export async function replaceWithRedirectTarget(ws: Workspace, site: Site, userId?: string): Promise<Site> {
  const target = await siteOffsiteTarget(site);
  if (!target) throw new UserError('This site no longer redirects to another domain.');
  await validateSiteUrl(target);
  await deleteSite(site);
  const created = await createSite(ws, { url: target, name: site.name }, userId);
  await db()
    .update(schema.sites)
    .set({
      slackWebhookUrl: site.slackWebhookUrl,
      alertEmail: site.alertEmail,
      alertMinSeverity: site.alertMinSeverity,
      ignorePatterns: site.ignorePatterns,
      // Keep the same secrets so CI deploy hooks and client report links keep working.
      deployToken: site.deployToken,
      reportToken: site.reportToken,
    })
    .where(eq(schema.sites.id, created.id));
  return { ...created, deployToken: site.deployToken, reportToken: site.reportToken };
}
