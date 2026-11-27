import { sql } from 'drizzle-orm';
import { db } from './db';

/**
 * Fixed-window counter stored in Postgres. Returns whether this hit is allowed.
 * Window aligns to multiples of windowSec since the epoch.
 */
export async function rateLimit(key: string, limit: number, windowSec: number): Promise<{ allowed: boolean; count: number; resetAt: Date }> {
  const now = Date.now();
  const start = new Date(Math.floor(now / (windowSec * 1000)) * windowSec * 1000);
  const res = await db().execute<{ count: number }>(sql`
    insert into rate_limits (key, window_start, count) values (${key}, ${start.toISOString()}, 1)
    on conflict (key, window_start) do update set count = rate_limits.count + 1
    returning count`);
  const count = Number(res.rows[0]?.count ?? 1);
  return { allowed: count <= limit, count, resetAt: new Date(start.getTime() + windowSec * 1000) };
}

/** Read the current count without incrementing. */
export async function peekRate(key: string, windowSec: number): Promise<number> {
  const start = new Date(Math.floor(Date.now() / (windowSec * 1000)) * windowSec * 1000);
  const res = await db().execute<{ count: number }>(sql`select count from rate_limits where key = ${key} and window_start = ${start.toISOString()}`);
  return Number(res.rows[0]?.count ?? 0);
}
