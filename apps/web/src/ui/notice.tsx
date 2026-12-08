import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Tone } from './badge';
import { cn } from './cn';

type NoticeTone = Exclude<Tone, 'neutral'>;

const tones: Record<NoticeTone, { className: string; Icon: LucideIcon }> = {
  info: { className: 'border-info bg-info-bg', Icon: Info },
  success: { className: 'border-success bg-success-bg', Icon: CircleCheck },
  warning: { className: 'border-warning bg-warning-bg', Icon: TriangleAlert },
  danger: { className: 'border-danger bg-danger-bg', Icon: CircleAlert },
};

const iconColor: Record<NoticeTone, string> = {
  info: 'text-info',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

export type NoticeProps = {
  tone?: NoticeTone;
  title: string;
  children?: ReactNode;
  /** At most one action, such as a link or a button. */
  action?: ReactNode;
};

/** A message inside a page: what happened and what to do. */
export function Notice({ tone = 'info', title, children, action }: NoticeProps) {
  const { className, Icon } = tones[tone];
  return (
    <section
      aria-label={title}
      className={cn('flex gap-3 rounded-panel border-l-4 p-4 text-text', className)}
    >
      <Icon
        aria-hidden="true"
        size={20}
        strokeWidth={1.75}
        className={cn('mt-0.5 shrink-0', iconColor[tone])}
      />
      <div className="flex flex-1 flex-col gap-1">
        <p className="text-body font-semibold">{title}</p>
        {children && <div className="text-compact">{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </section>
  );
}
