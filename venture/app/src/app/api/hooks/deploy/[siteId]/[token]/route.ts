import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/lib/db';
import { safeEqual } from '@/lib/crypto';
import { rateLimit } from '@/lib/ratelimit';
import { getWorkspace, limitsFor } from '@/lib/services/workspace';
import { activeCrawl, reapStaleCrawls, requestCrawl } from '@/lib/services/crawls';
import { activeSiteIds } from '@/lib/plans';

/** Deploy webhook: POST /api/hooks/deploy/:siteId/:token triggers a crawl. Body is ignored. */
export async function POST(_req: Request, { params }: { params: Promise<{ siteId: string; token: string }> }) {
  const { siteId, token } = await params;
  const notFound = NextResponse.json({ error: 'Unknown hook' }, { status: 404 });
  if (!/^[0-9a-f-]{36}$/i.test(siteId)) return notFound;
  const [site] = await db().select().from(schema.sites).where(eq(schema.sites.id, siteId));
  if (!site || !safeEqual(site.deployToken, token)) return notFound;
  const ws = await getWorkspace(site.workspaceId);
  if (!ws) return notFound;
  const limits = limitsFor(ws);
  const all = await db().select({ id: schema.sites.id, createdAt: schema.sites.createdAt }).from(schema.sites).where(eq(schema.sites.workspaceId, ws.id));
  if (!activeSiteIds(all, limits).has(site.id)) {
    return NextResponse.json({ error: `Site is paused: over the ${limits.name} plan site limit` }, { status: 402 });
  }
  // A check is already queued/running: report it without spending the daily quota (CI retries).
  await reapStaleCrawls(site.id);
  const [running] = await activeCrawl(site.id);
  if (running) return NextResponse.json({ ok: true, crawlId: running.id, alreadyRunning: true }, { status: 202 });
  const rl = await rateLimit(`deploy:${site.id}`, limits.deployCrawlsPerDay, 86400);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Deploy-hook limit reached (${limits.deployCrawlsPerDay}/day on ${limits.name}). Resets ${rl.resetAt.toISOString()}.` },
      { status: 429, headers: { 'retry-after': String(Math.ceil((rl.resetAt.getTime() - Date.now()) / 1000)) } },
    );
  }
  const { crawl, reused } = await requestCrawl(site.id, 'deploy');
  return NextResponse.json({ ok: true, crawlId: crawl.id, alreadyRunning: reused }, { status: 202 });
}

export function GET() {
  return NextResponse.json({ error: 'Use POST' }, { status: 405 });
}
