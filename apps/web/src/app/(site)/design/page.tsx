import type { Metadata } from 'next';
import {
  PreviewSection,
  StatusSamples,
  StyleLinks,
  Swatches,
  TypeScale,
} from '@/features/design-preview/design-preview';
import { requireDesignPages } from '@/lib/design-pages';

export const metadata: Metadata = { title: 'Design: Site' };

export default function SiteDesignPage() {
  requireDesignPages();
  return (
    <div className="flex flex-col gap-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-title font-semibold">Site style</h1>
        <p className="text-body text-muted">
          Clean and quiet. Light or dark, following the device until you choose.
        </p>
        <StyleLinks current="site" />
      </header>
      <PreviewSection title="Colors">
        <Swatches />
      </PreviewSection>
      <PreviewSection title="Status">
        <StatusSamples />
      </PreviewSection>
      <PreviewSection title="Type">
        <TypeScale />
      </PreviewSection>
    </div>
  );
}
