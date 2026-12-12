import type { Metadata } from 'next';
import { refunds, updated } from '@/features/legal/documents';
import { DocumentPage } from '@/features/legal/document-page';

export const metadata: Metadata = { title: 'Refund policy' };

export default function Page() {
  return <DocumentPage title="Refund policy" body={refunds} updated={updated} />;
}
