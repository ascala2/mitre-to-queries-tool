import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';
import { databaseUrl } from '../env';

export type DB = NodePgDatabase<typeof schema>;

const g = globalThis as unknown as { __sdPool?: pg.Pool; __sdDb?: DB };

export function pool(): pg.Pool {
  if (!g.__sdPool) g.__sdPool = new pg.Pool({ connectionString: databaseUrl(), max: 10 });
  return g.__sdPool;
}

export function db(): DB {
  if (!g.__sdDb) g.__sdDb = drizzle(pool(), { schema });
  return g.__sdDb;
}

export { schema };
