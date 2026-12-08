import type { Metadata } from 'next';
import { StatusSamples, StyleLinks, Swatches } from '@/features/design-preview/design-preview';
import { requireDesignPages } from '@/lib/design-pages';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';

export const metadata: Metadata = { title: 'Design: Code' };

const starter = `def two_sum_closest(nums: list[int], target: int) -> int:
    # Return the sum of two numbers closest to target.
    pass`;

export default function CodeDesignPage() {
  requireDesignPages();
  return (
    <div className="grid flex-1 md:grid-cols-2">
      <section aria-label="Question" className="flex flex-col gap-4 border-line p-4 md:border-r">
        <h1 className="text-heading font-semibold">Code style</h1>
        <p className="text-muted">
          Dark, dense and focused. Always dark, even when the rest of the site is light.
        </p>
        <StyleLinks current="code" />
        <Swatches />
      </section>
      <div className="flex flex-col">
        <section aria-label="Editor" className="flex-1 border-b border-line bg-surface">
          <pre className="overflow-x-auto p-4 text-code">
            <code>{starter}</code>
          </pre>
        </section>
        <section aria-label="Result" className="flex flex-col gap-3 bg-sunken p-4">
          <h2 className="font-semibold">Result</h2>
          <StatusSamples />
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="success">Accepted</Badge>
            <Badge tone="danger">Wrong answer</Badge>
            <span className="flex-1" />
            <Button>Run</Button>
            <Button variant="primary">Submit</Button>
          </div>
        </section>
      </div>
    </div>
  );
}
