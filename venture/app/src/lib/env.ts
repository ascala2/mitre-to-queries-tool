/** Central place for environment access. Server-only. */
export type AppEnv = 'development' | 'test' | 'production';

export function appEnv(): AppEnv {
  const v = process.env.SITEDRIFT_ENV;
  if (v === 'development' || v === 'test') return v;
  return 'production';
}

export const isDevLike = () => appEnv() !== 'production';
export const isTest = () => appEnv() === 'test';

export function appUrl(): string {
  return (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

export function databaseUrl(): string {
  return process.env.DATABASE_URL ?? 'postgres://sitedrift:sitedrift@localhost:5432/sitedrift';
}

export function appSecret(): string {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 16) {
    if (appEnv() === 'production') throw new Error('APP_SECRET must be set (>=16 chars) in production');
    return 'dev-insecure-secret-change-me';
  }
  return s;
}

export const USER_AGENT = 'SiteDriftBot/1.0 (+https://sitedrift.example/bot)';
