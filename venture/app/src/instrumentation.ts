/**
 * Runs once when the Next.js server starts. Refuse to boot with unsafe production config, and
 * refuse bare `next start` in production: only `npm start` (server.ts) appends the real peer to
 * X-Forwarded-For, without which every IP rate limit can be bypassed by the client.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return;
  const { assertProductionConfig, assertSupportedServer } = await import('./lib/env');
  try {
    assertProductionConfig();
    assertSupportedServer();
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
