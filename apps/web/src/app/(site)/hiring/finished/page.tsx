import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Test finished', robots: { index: false } };

/** After a hiring test: no score, no answers (HIRE-6). */
export default function HiringFinishedPage() {
  return (
    <div className="mx-auto flex max-w-form flex-col gap-4 text-center">
      <h1 className="text-title font-semibold">Your test is finished</h1>
      <p>
        Your answers went to the company that invited you. They’ll contact you about next steps.
      </p>
      <p>
        <Link href="/questions">Practise more questions</Link>
      </p>
    </div>
  );
}
