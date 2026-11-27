/** Runs once when the Next.js server starts. Refuse to boot with unsafe production config. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NEXT_PHASE !== 'phase-production-build') {
    const { assertProductionConfig } = await import('./lib/env');
    assertProductionConfig();
  }
}
