/**
 * Background worker: crawls, instant checks, and the scheduler tick.
 * Run with `npm run worker`. Separate process from the Next.js app.
 */
import '../lib/loadenv';
import { PgBoss } from 'pg-boss';
import { databaseUrl, isTest } from '../lib/env';
import { QUEUES, ensureQueues } from '../lib/queue';
import { runCrawl, reapStaleCrawls } from '../lib/services/crawls';
import { assertProductionConfig } from '../lib/env';
import { sendLifecycle, sendTrialEndingReminders } from '../lib/mail/lifecycle';
import type { LifecycleKind } from '../lib/mail/templates';
import { runInstantCheck } from '../lib/services/instant';
import { expireTrials, scheduleDueCrawls } from '../lib/services/scheduler';
import { BRAND } from '../lib/brand';
import http from 'node:http';

async function main() {
  assertProductionConfig();
  const boss = new PgBoss({ connectionString: databaseUrl(), max: 6 });
  boss.on('error', (e) => console.error('[worker] pg-boss error', e));
  await boss.start();
  await ensureQueues(boss);

  const poll = isTest() ? 0.5 : 2;

  await boss.work<{ crawlId: string }>(QUEUES.crawl, { localConcurrency: 3, pollingIntervalSeconds: poll }, async (jobs) => {
    for (const job of jobs) {
      const t = Date.now();
      console.log(`[worker] crawl ${job.data.crawlId} start`);
      await runCrawl(job.data.crawlId, job.signal);
      console.log(`[worker] crawl ${job.data.crawlId} done in ${Date.now() - t}ms`);
    }
  });

  await boss.work<{ id: string }>(QUEUES.instant, { localConcurrency: 3, pollingIntervalSeconds: poll }, async (jobs) => {
    for (const job of jobs) await runInstantCheck(job.data.id, job.signal);
  });

  await boss.work<{ kind: LifecycleKind; workspaceId: string; key: string }>(QUEUES.lifecycle, { pollingIntervalSeconds: poll }, async (jobs) => {
    for (const job of jobs) await sendLifecycle(job.data.kind, job.data.workspaceId, job.data.key);
  });

  await boss.work(QUEUES.tick, { pollingIntervalSeconds: poll }, async () => {
    const reaped = await reapStaleCrawls();
    if (reaped) console.log(`[worker] tick: reaped ${reaped} stale crawls`);
    const reminded = await sendTrialEndingReminders().catch((e) => (console.error('[worker] trial reminders failed', e), 0));
    if (reminded) console.log(`[worker] tick: ${reminded} trial-ending reminders sent`);
    const expired = await expireTrials();
    const queued = await scheduleDueCrawls();
    if (expired || queued) console.log(`[worker] tick: ${expired} trials expired, ${queued} crawls queued`);
  });
  // Every 15 minutes: plan frequency (weekly free / daily paid) is applied inside the tick.
  await boss.schedule(QUEUES.tick, '*/15 * * * *');

  console.log(`[worker] ${BRAND.name} worker running`);
  // Optional liveness endpoint (used by E2E to know the worker is up).
  const hp = Number(process.env.WORKER_HEALTH_PORT ?? 0);
  if (hp) http.createServer((_q, r) => r.end('ok')).listen(hp, '127.0.0.1');
  const stop = async () => {
    console.log('[worker] stopping');
    await boss.stop({ graceful: true, timeout: 20_000 });
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
