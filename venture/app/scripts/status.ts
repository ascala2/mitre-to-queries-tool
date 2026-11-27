/**
 * Write venture/STATUS.md from the database and venture/spend.json.
 * Usage: npm run status            (uses DATABASE_URL / .env)
 *        npm run status -- --stdout (print instead of writing)
 */
import '../src/lib/loadenv';
import fs from 'node:fs';
import path from 'node:path';
import { databaseUrl } from '../src/lib/env';
import { gatherStatus, renderStatus, type SpendLedger } from '../src/lib/status';

const VENTURE = path.resolve(import.meta.dirname, '../..');

async function main() {
  const spendPath = path.join(VENTURE, 'spend.json');
  const spend: SpendLedger = fs.existsSync(spendPath)
    ? JSON.parse(fs.readFileSync(spendPath, 'utf8'))
    : { currency: 'USD', budgets: {}, entries: [] };
  const u = new URL(databaseUrl());
  const data = await gatherStatus(databaseUrl(), spend);
  data.source = `${u.hostname}${u.pathname}`;
  const md = renderStatus(data);
  if (process.argv.includes('--stdout')) {
    console.log(md);
    return;
  }
  const out = path.join(VENTURE, 'STATUS.md');
  fs.writeFileSync(out, md);
  console.log(`[status] wrote ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
