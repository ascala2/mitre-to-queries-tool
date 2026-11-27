import { NextResponse } from 'next/server';
import { getInstantCheck } from '@/lib/services/instant';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await getInstantCheck(id);
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ id: row.id, url: row.url, status: row.status, result: row.result, error: row.error });
}
