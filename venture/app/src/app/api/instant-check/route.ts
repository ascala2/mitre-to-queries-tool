import { NextResponse } from 'next/server';
import { startInstantCheck } from '@/lib/services/instant';
import { UserError } from '@/lib/services/sites';
import { clientIp } from '@/lib/http';

export async function POST(req: Request) {
  let url = '';
  try {
    const body = await req.json();
    url = typeof body?.url === 'string' ? body.url.slice(0, 2000) : '';
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
  try {
    const row = await startInstantCheck(url, await clientIp());
    return NextResponse.json({ id: row.id }, { status: 202 });
  } catch (e) {
    if (e instanceof UserError) {
      const status = /try again later/.test(e.message) ? 429 : 400;
      return NextResponse.json({ error: e.message }, { status });
    }
    console.error(e);
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 });
  }
}
