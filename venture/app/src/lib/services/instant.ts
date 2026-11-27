import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { crawlSite } from '../crawler/crawl';
import { auditCrawl } from '../diff/audit';
import { enqueue, QUEUES } from '../queue';
import { hmac } from '../crypto';
import { rateLimit } from '../ratelimit';
import { validateSiteUrl, UserError } from './sites';
import { track } from '../events';

export const INSTANT_MAX_PAGES = 25;
const PER_HOUR = 5;
const PER_DAY = 20;

export async function startInstantCheck(rawUrl: string, ip: string) {
  const ipHash = hmac('ip:' + ip).slice(0, 32);
  const hour = await rateLimit(`instant:h:${ipHash}`, PER_HOUR, 3600);
  const day = await rateLimit(`instant:d:${ipHash}`, PER_DAY, 86400);
  if (!hour.allowed || !day.allowed) throw new UserError('You have run several checks recently. Please try again later, or sign up to monitor sites continuously.');
  const u = await validateSiteUrl(rawUrl);
  const [row] = await db().insert(schema.instantChecks).values({ url: u.toString(), ipHash }).returning();
  await enqueue(QUEUES.instant, { id: row.id }, { priority: 8 });
  await track('instant_check_run', { props: { host: u.host } });
  return row;
}

export async function runInstantCheck(id: string) {
  const d = db();
  const [row] = await d.select().from(schema.instantChecks).where(eq(schema.instantChecks.id, id));
  if (!row || row.status === 'done') return;
  await d.update(schema.instantChecks).set({ status: 'running' }).where(eq(schema.instantChecks.id, id));
  try {
    const r = await crawlSite({ startUrl: row.url, maxPages: INSTANT_MAX_PAGES });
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
