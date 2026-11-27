/** Drop and recreate the test database schema, then migrate. Refuses to run unless APP_ENV=test. */
import pg from 'pg';

async function main() {
  if (process.env.APP_ENV !== 'test') throw new Error('reset-db only runs with APP_ENV=test');
  const url = process.env.DATABASE_URL!;
  if (!/_test(\?|$)/.test(url)) throw new Error('reset-db: DATABASE_URL must point at a *_test database');
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  await c.query('drop schema if exists public cascade; create schema public; drop schema if exists pgboss cascade; drop schema if exists drizzle cascade;');
  await c.end();
  await import('../../scripts/migrate');
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
