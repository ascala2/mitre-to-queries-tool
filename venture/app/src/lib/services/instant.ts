import { and, eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { crawlSite } from '../crawler/crawl';
import { auditCrawl } from '../diff/audit';
import { enqueue, QUEUES } from '../queue';
import { hmac } from '../crypto';
import { rateLimit } from '../ratelimit';
import { validateSiteUrl, UserError } from './sites';
import { normalizeUrl } from '../crawler/url';
import { track } from '../events';

export const INSTANT_MAX_PAGES = 25;
const PER_HOUR = 5;
const PER_DAY = 20;

export async function startInstantCheck(rawUrl: string, ip: string) {
  // Syntax check first so typos don't use up the hourly allowance.
  const raw = rawUrl.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw;
  if (!raw || !normalizeUrl(withScheme)) throw new UserError('That does not look like a valid http(s) URL.');
  const ipHash = hmac('ip:' + ip).slice(0, 32);
  const hour = await rateLimit(`instant:h:${ipHash}`, PER_HOUR, 3600);
  const day = await rateLimit(`instant:d:${ipHash}`, PER_DAY, 86400);
  if (!hour.allowed || !day.allowed) throw new UserError('You have run several checks recently. Please try again later, or sign up to monitor sites continuously.');
  const u = await validateSiteUrl(rawUrl);
  const [row] = await db().insert(schema.instantChecks).values({ url: u.toString(), ipHash }).returning();
  await enqueue(QUEUES.instant, { id: row.id }, { priority: 8, expireInSeconds: 600 });
  await track('instant_check_run', { props: { host: u.host } });
  return row;
}

export async function runInstantCheck(id: string, signal?: AbortSignal) {
  const d = db();
  const [row] = await d
    .update(schema.instantChecks)
    .set({ status: 'running' })
    .where(and(eq(schema.instantChecks.id, id), eq(schema.instantChecks.status, 'queued')))
    .returning();
  if (!row) return;
  try {
    const r = await crawlSite({ startUrl: row.url, maxPages: INSTANT_MAX_PAGES, maxDurationMs: 180_000, signal });
    const result = auditCrawl(row.url, r);
    await d.update(schema.instantChecks).set({ status: 'done', result }).where(eq(schema.instantChecks.id, id));
  } catch (e) {
    await d.update(schema.instantChecks).set({ status: 'failed', error: (e as Error).message }).where(eq(schema.instantChecks.id, id));
  }
}

export async function getInstantCheck(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db().select().from(schema.instantChecks).where(eq(schema.instantChecks.id, id));
  return row ?? null;
}
