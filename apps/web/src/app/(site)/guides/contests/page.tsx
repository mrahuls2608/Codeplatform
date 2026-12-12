import type { Metadata } from 'next';
import { contestGuide } from '@/features/legal/documents';
import { DocumentPage } from '@/features/legal/document-page';

export const metadata: Metadata = { title: 'Running a contest' };

export default function Page() {
  return <DocumentPage title="Running a contest" body={contestGuide} />;
}
