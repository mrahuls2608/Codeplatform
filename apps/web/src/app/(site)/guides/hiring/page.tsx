import type { Metadata } from 'next';
import { hiringGuide } from '@/features/legal/documents';
import { DocumentPage } from '@/features/legal/document-page';

export const metadata: Metadata = { title: 'Running a hiring test' };

export default function Page() {
  return <DocumentPage title="Running a hiring test" body={hiringGuide} />;
}
