import { ImageResponse } from 'next/og';
import { BRAND } from '@/lib/brand';

export const dynamic = 'force-static';

/** Generated Open Graph image (1200x630), used by marketing pages. */
export function GET() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#0f172a', color: '#fff', padding: 72, fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 36, fontWeight: 700 }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, background: '#fb923c', display: 'flex' }} />
          {BRAND.name}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.1, letterSpacing: -1 }}>Catch the deploy that breaks your client’s SEO — before Google does.</div>
          <div style={{ fontSize: 30, color: '#cbd5e1' }}>noindex · robots.txt · canonicals · 404s · titles · structured data</div>
        </div>
        <div style={{ display: 'flex', gap: 12, fontSize: 26, color: '#fdba74' }}>Deploy webhooks · severity-ranked alerts · client reports</div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
