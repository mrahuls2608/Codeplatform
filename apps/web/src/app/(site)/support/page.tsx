import type { Metadata } from 'next';
import Link from 'next/link';
import { supportEmail } from '@/features/legal/document-page';
import { Notice } from '@/ui/notice';

export const metadata: Metadata = { title: 'Support' };

export default function SupportPage() {
  const email = supportEmail();
  return (
    <div className="flex max-w-prose flex-col gap-4">
      <h1 className="text-title font-semibold">Support</h1>
      {email ? (
        <p>
          Write to <a href={`mailto:${email}`}>{email}</a>. We answer within 3 working days, and
          sooner during a contest or hiring test.
        </p>
      ) : (
        <Notice tone="info" title="Support email coming soon">
          The support address is added when the site opens.
        </Notice>
      )}
      <h2 className="text-heading font-semibold">Before you write</h2>
      <ul className="flex list-disc flex-col gap-1 pl-6">
        <li>
          Forgot your password? <Link href="/forgot-password">Reset it here</Link>.
        </li>
        <li>
          Running an event? Read the <Link href="/guides">guides</Link>.
        </li>
        <li>
          Asking about a payment? Include the receipt number, which starts with <strong>CP-</strong>
          . See the <Link href="/refunds">refund policy</Link>.
        </li>
        <li>Found a security problem? Tell us privately; please don&apos;t post it in chat.</li>
      </ul>
    </div>
  );
}
