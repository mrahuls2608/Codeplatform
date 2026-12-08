import type { Metadata } from 'next';
import { ComponentGallery } from '@/features/design-preview/component-gallery';
import { requireDesignPages } from '@/lib/design-pages';

export const metadata: Metadata = { title: 'Design: Components' };

export default function ComponentsDesignPage() {
  requireDesignPages();
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-title font-semibold">Components</h1>
        <p className="text-body text-muted">Every phase 0 component, in all its states.</p>
      </header>
      <ComponentGallery />
    </div>
  );
}
