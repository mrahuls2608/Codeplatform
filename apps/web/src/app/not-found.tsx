import Link from 'next/link';

export default function NotFound() {
  return (
    <div
      data-style="site"
      className="flex min-h-dvh items-center justify-center bg-bg p-6 text-text"
    >
      <main id="main" className="flex max-w-form flex-col items-start gap-4">
        <h1 className="text-title font-semibold">We couldn&apos;t find that page</h1>
        <p className="text-body text-muted">Check the address, or go back to the start.</p>
        <Link href="/" className="text-body">
          Go to the home page
        </Link>
      </main>
    </div>
  );
}
