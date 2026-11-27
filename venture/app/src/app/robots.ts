import type { MetadataRoute } from 'next';
import { appUrl } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/app', '/r/', '/check/', '/api/', '/auth/', '/dev/', '/billing/', '/email/', '/subscribe/'] },
    sitemap: `${appUrl()}/sitemap.xml`,
  };
}
