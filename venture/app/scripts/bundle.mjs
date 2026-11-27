/**
 * Bundle the worker and the migration script into single files (dist/*.mjs) so the production
 * image needs neither tsx nor TypeScript nor the full node_modules.
 */
import { build } from 'esbuild';

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: false,
  legalComments: 'none',
  // CommonJS deps inside an ESM bundle need require/__dirname.
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __fu } from 'node:url'; import { dirname as __dn } from 'node:path'; const require = __cr(import.meta.url); const __filename = __fu(import.meta.url); const __dirname = __dn(__filename);",
  },
  external: ['pg-native'],
  logLevel: 'warning',
};

await build({ ...common, entryPoints: ['src/worker/index.ts'], outfile: 'dist/worker.mjs' });
await build({ ...common, entryPoints: ['scripts/migrate.ts'], outfile: 'dist/migrate.mjs' });
console.log('[bundle] dist/worker.mjs, dist/migrate.mjs');
