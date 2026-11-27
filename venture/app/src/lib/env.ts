/** Central place for environment access. Server-only. */
export type AppEnv = 'development' | 'test' | 'production';

export function appEnv(): AppEnv {
  const v = process.env.APP_ENV;
  if (v === 'development' || v === 'test') return v;
  return 'production';
}

export const isDevLike = () => appEnv() !== 'production';
export const isTest = () => appEnv() === 'test';

export function appUrl(): string {
  return (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

export function databaseUrl(): string {
  return process.env.DATABASE_URL ?? 'postgres://indexsiren:indexsiren@localhost:5432/indexsiren';
}

export function appSecret(): string {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 16) {
    if (appEnv() === 'production') throw new Error('APP_SECRET must be set (>=16 chars) in production');
    return 'dev-insecure-secret-change-me';
  }
  return s;
}

import { BRAND } from './brand';
export const USER_AGENT = BRAND.userAgent;

/**
 * Fail fast on unsafe production configuration. Called when the worker and the web server
 * boot. In production there is no DevMailer, so a missing Resend key is fatal rather than
 * silently storing or dropping sign-in links.
 */
export function assertProductionConfig(): void {
  if (appEnv() !== 'production') return;
  const problems: string[] = [];
  if (!process.env.RESEND_API_KEY) problems.push('RESEND_API_KEY is required in production (there is no DevMailer in production)');
  const s = process.env.APP_SECRET;
  if (!s || s.length < 16 || s.startsWith('change-me')) problems.push('APP_SECRET must be set to a random string of 16+ chars');
  if (!isRealPostalAddress(process.env.MAIL_POSTAL_ADDRESS)) {
    problems.push('MAIL_POSTAL_ADDRESS must be set to your real postal address (shown in every email footer; required by CAN-SPAM/PECR)');
  }
  if (process.env.SSRF_TEST_ALLOW_HOSTS) console.warn('[config] SSRF_TEST_ALLOW_HOSTS is ignored in production');
  if (problems.length) {
    throw new Error(`[config] Refusing to start with APP_ENV=production:\n - ${problems.join('\n - ')}\nSet APP_ENV=development for local work.`);
  }
}

/** In production the web app must be started via `npm start` (server.ts), never bare `next start`. */
export function assertSupportedServer(): void {
  if (appEnv() !== 'production') return;
  if (process.env.INDEXSIREN_SERVER !== 'server.ts') {
    throw new Error(
      '[config] Refusing to serve: APP_ENV=production but the app was not started with `npm start` (server.ts) or the Docker entrypoint (node -r ./peer-xff.cjs server.js). ' +
        'Bare `next start` lets clients forge X-Forwarded-For and bypass rate limits.',
    );
  }
}

/** A plausible postal address, not empty and not a template placeholder. */
export function isRealPostalAddress(v: string | undefined | null): boolean {
  const s = (v ?? '').trim();
  if (s.length < 10) return false;
  if (/^\[|\]$|set MAIL_POSTAL_ADDRESS|placeholder|todo|change[- ]?me|your (postal )?address|example/i.test(s)) return false;
  return /\d/.test(s) || s.includes(',');
}
