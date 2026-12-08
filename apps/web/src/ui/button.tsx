'use client';

import { LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, MouseEvent, Ref } from 'react';
import { cn } from './cn';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';
export type ButtonSize = 'md' | 'sm';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Keeps width and label, adds a spinner, ignores clicks, sets aria-busy. */
  loading?: boolean;
  icon?: LucideIcon;
  ref?: Ref<HTMLButtonElement>;
};

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent border-accent hover:brightness-110',
  secondary: 'bg-surface text-text border-control hover:bg-sunken',
  quiet: 'bg-transparent text-accent border-transparent hover:bg-sunken',
  danger: 'bg-danger text-surface border-danger hover:brightness-110',
};

const sizes: Record<ButtonSize, string> = {
  // md follows the style: 40px on Site and Arena, 32px in Code.
  md: 'h-(--control-height) px-4 text-compact',
  sm: 'h-8 px-3 text-compact',
};

/**
 * One primary button per area of the screen. `danger` is for the final step
 * of something harmful, not for opening its dialog (docs/components.md).
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon: Icon,
  type = 'button',
  className,
  children,
  onClick,
  ref,
  ...rest
}: ButtonProps) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  return (
    <button
      ref={ref}
      type={type}
      aria-busy={loading || undefined}
      onClick={handleClick}
      className={cn(
        'relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-control border font-medium whitespace-nowrap',
        'transition-[background-color,filter] duration-(--duration-quick) ease-out',
        'disabled:cursor-not-allowed disabled:opacity-60',
        loading && 'cursor-progress',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {/* The label stays (transparent, still named) while loading, so the width holds. */}
      <span className={cn('inline-flex items-center gap-2', loading && 'opacity-0')}>
        {Icon && <Icon aria-hidden="true" size={16} strokeWidth={1.75} />}
        {children}
      </span>
      {loading && (
        <LoaderCircle
          aria-hidden="true"
          size={16}
          strokeWidth={1.75}
          className="absolute animate-spin"
        />
      )}
    </button>
  );
}
