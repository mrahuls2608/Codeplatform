import type { Metadata } from 'next';
import { terms, updated } from '@/features/legal/documents';
import { DocumentPage } from '@/features/legal/document-page';

export const metadata: Metadata = { title: 'Terms of use' };

export default function Page() {
  return <DocumentPage title="Terms of use" body={terms} updated={updated} />;
}
