import type { ReactNode } from 'react';

/** One block of the settings page, with a heading people can jump to. */
export function SettingsSection({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="text-heading font-semibold">
          {title}
        </h2>
        {intro && <p className="text-compact text-muted">{intro}</p>}
      </div>
      {children}
    </section>
  );
}
