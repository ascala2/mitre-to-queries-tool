import '../src/lib/loadenv';
/** Apply SQL migrations in ./drizzle and install the pg-boss schema. */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { databaseUrl } from '../src/lib/env';

async function main() {
  const pool = new pg.Pool({ connectionString: databaseUrl() });
  await migrate(drizzle(pool), { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
  await pool.end();
  const boss = new PgBoss(databaseUrl());
  await boss.start();
  await boss.stop({ graceful: false });
  console.log('[migrate] done');
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
