import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-5 text-center">
      <h1 className="text-2xl font-semibold">Not found</h1>
      <p className="text-slate-600">That page doesn’t exist, or the link has changed.</p>
      <Link href="/" className="btn btn-secondary">Home</Link>
    </div>
  );
}
