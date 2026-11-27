import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Liveness + DB readiness for the platform healthcheck (Railway, Docker HEALTHCHECK). */
export async function GET() {
  try {
    await Promise.race([db().execute(sql`select 1`), new Promise((_, rej) => setTimeout(() => rej(new Error('db timeout')), 3000))]);
    return NextResponse.json({ ok: true, db: true });
  } catch {
    return NextResponse.json({ ok: false, db: false }, { status: 503 });
  }
}
