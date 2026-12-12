import type { Metadata } from 'next';
import { privacy, updated } from '@/features/legal/documents';
import { DocumentPage } from '@/features/legal/document-page';

export const metadata: Metadata = { title: 'Privacy policy' };

export default function Page() {
  return <DocumentPage title="Privacy policy" body={privacy} updated={updated} />;
}
