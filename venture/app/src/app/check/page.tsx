import { redirect } from 'next/navigation';

/** /check is linked from articles; the instant check lives on the homepage. Keeps UTM params. */
export default async function CheckIndex({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === 'string' && /^utm_[a-z]+$/.test(k)) q.set(k, v.slice(0, 100));
  redirect(`/${q.size ? '?' + q : ''}#check`);
}
