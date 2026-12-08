import type { Metadata } from 'next';
import {
  PreviewSection,
  StatusSamples,
  StyleLinks,
  Swatches,
} from '@/features/design-preview/design-preview';
import { requireDesignPages } from '@/lib/design-pages';

export const metadata: Metadata = { title: 'Design: Arena' };

export default function ArenaDesignPage() {
  requireDesignPages();
  return (
    <>
      <div className="on-band bg-band text-on-band">
        <div className="mx-auto flex max-w-page flex-col gap-4 px-4 py-10 md:px-6">
          <h1 className="text-display-phone font-bold sm:text-display">Friday Code Sprint</h1>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-heading">
              Starts in{' '}
              <span className="font-mono text-spark tabular" aria-label="2 hours 14 minutes">
                02:14:09
              </span>
            </p>
            <button
              type="button"
              className="h-10 rounded-control bg-spark px-4 text-compact font-semibold text-on-spark"
            >
              Register
            </button>
          </div>
          <p className="text-compact text-on-band-muted">
            Fri 11 Dec, 18:00–20:00 IST · 24 of 30 places
          </p>
        </div>
      </div>
      <div className="mx-auto flex max-w-page flex-col gap-12 px-4 py-8 md:px-6">
        <StyleLinks current="arena" />
        <PreviewSection title="Content colors">
          <Swatches />
        </PreviewSection>
        <PreviewSection title="Status">
          <StatusSamples />
        </PreviewSection>
      </div>
    </>
  );
}
