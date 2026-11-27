import type { MetadataRoute } from 'next';
import { appUrl } from '@/lib/env';
import { getGuide, listGuides } from '@/lib/content';

export const dynamic = 'force-dynamic';

/** Only indexable pages: drafts (noindex) and legal placeholders are left out. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = appUrl();
  const published = listGuides().filter((g) => g.published && g.slug !== 'deploy-mistakes');
  const pages = ['/', '/pricing', '/bot'];
  if (published.length) pages.push('/guides');
  if (getGuide('deploy-mistakes')?.published) pages.push('/deploy-mistakes');
  return [
    ...pages.map((p) => ({ url: base + p, changeFrequency: 'weekly' as const, priority: p === '/' ? 1 : 0.6 })),
    ...published.map((g) => ({ url: `${base}/guides/${g.slug}`, lastModified: g.date ?? undefined, changeFrequency: 'monthly' as const, priority: 0.5 })),
  ];
}
