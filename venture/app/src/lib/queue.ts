import { PgBoss } from 'pg-boss';
import { databaseUrl } from './env';

export const QUEUES = {
  crawl: 'crawl',
  instant: 'instant-check',
  tick: 'schedule-tick',
  lifecycle: 'lifecycle-email',
} as const;

const g = globalThis as unknown as { __isBoss?: Promise<PgBoss> };

/** Producer-side boss (used by the web app): no maintenance, no cron. */
export function producer(): Promise<PgBoss> {
  if (!g.__isBoss) {
    g.__isBoss = (async () => {
      const boss = new PgBoss({ connectionString: databaseUrl(), supervise: false, schedule: false, max: 3 });
      boss.on('error', (e) => console.error('[pg-boss]', e));
      await boss.start();
      await ensureQueues(boss);
      return boss;
    })().catch((e) => {
      g.__isBoss = undefined;
      throw e;
    });
  }
  return g.__isBoss;
}

export async function ensureQueues(boss: PgBoss) {
  for (const name of Object.values(QUEUES)) {
    await boss.createQueue(name, { retryLimit: name === QUEUES.tick ? 0 : 1, expireInSeconds: 60 * 30 }).catch(() => {});
  }
}

export async function enqueue(name: string, data: object, opts: { priority?: number; singletonKey?: string; expireInSeconds?: number } = {}) {
  const boss = await producer();
  return boss.send(name, data, opts);
}
