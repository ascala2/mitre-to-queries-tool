import Link from 'next/link';
import { Logo } from './ui';
import { BRAND } from '@/lib/brand';

export function MarketingHeader() {
  return (
    <header className="border-b border-slate-200 bg-white/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <Logo />
        <nav className="flex items-center gap-1 text-sm sm:gap-4">
          <Link href="/#how" className="hidden px-2 text-slate-600 hover:text-slate-900 sm:inline">
            How it works
          </Link>
          <Link href="/pricing" className="px-2 text-slate-600 hover:text-slate-900">
            Pricing
          </Link>
          <Link href="/#faq" className="hidden px-2 text-slate-600 hover:text-slate-900 sm:inline">
            FAQ
          </Link>
          <Link href="/login" className="btn btn-secondary btn-sm">
            Sign in
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="mt-24 border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 text-sm text-slate-600 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-sm">
          <Logo />
          <p className="mt-3">A smoke detector for your SEO, built for freelancers and small agencies who look after client sites.</p>
        </div>
        <div className="grid grid-cols-2 gap-x-12 gap-y-2">
          <Link href="/pricing" className="hover:text-slate-900">
            Pricing
          </Link>
          <Link href="/guides" className="hover:text-slate-900">
            Guides
          </Link>
          <Link href="/deploy-mistakes" className="hover:text-slate-900">
            Deploy checklist
          </Link>
          <Link href="/bot" className="hover:text-slate-900">
            {BRAND.botName}
          </Link>
          <Link href="/privacy" className="hover:text-slate-900">
            Privacy (draft)
          </Link>
          <Link href="/terms" className="hover:text-slate-900">
            Terms (draft)
          </Link>
          <Link href="/login" className="hover:text-slate-900">
            Sign in
          </Link>
          <a href={`mailto:${BRAND.supportEmail}`} className="hover:text-slate-900">
            Contact
          </a>
        </div>
      </div>
      <div className="border-t border-slate-100 py-4 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} {BRAND.name}
      </div>
    </footer>
  );
}

export function MarketingShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <MarketingHeader />
      <main>{children}</main>
      <MarketingFooter />
    </>
  );
}
