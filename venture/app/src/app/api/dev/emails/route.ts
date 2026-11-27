import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db, schema } from '@/lib/db';
import { isDevLike } from '@/lib/env';

export const dynamic = 'force-dynamic';

/** Dev/test only: list emails captured by DevMailer. ?to=address filters. */
export async function GET(req: Request) {
  if (!isDevLike()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const to = new URL(req.url).searchParams.get('to');
  const q = db().select().from(schema.devEmails);
  const rows = await (to ? q.where(eq(schema.devEmails.to, to.toLowerCase())) : q).orderBy(desc(schema.devEmails.createdAt)).limit(50);
  return NextResponse.json(rows);
}
