'use client';

import { DropdownMenu as Primitive } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from './cn';

export type MenuItem =
  | { type?: 'item'; label: string; onSelect: () => void; danger?: boolean; disabled?: boolean }
  | { type: 'separator' }
  | { type: 'label'; label: string };

export type MenuProps = {
  /** A button that opens the menu. */
  trigger: ReactNode;
  items: MenuItem[];
  align?: 'start' | 'end';
};

/**
 * Account switcher and row actions. Opens with Enter, Space or arrow keys;
 * arrows move, Enter chooses, Esc closes. Never the only way to reach a main
 * action (docs/components.md).
 */
export function Menu({ trigger, items, align = 'end' }: MenuProps) {
  return (
    <Primitive.Root>
      <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content
          align={align}
          sideOffset={4}
          className="z-50 min-w-48 rounded-panel border border-line bg-surface p-1 text-compact text-text shadow-float data-[state=open]:animate-[fade-in_var(--duration-overlay)_ease-out]"
        >
          {items.map((item, index) => {
            if (item.type === 'separator') {
              return <Primitive.Separator key={index} className="my-1 h-px bg-line" />;
            }
            if (item.type === 'label') {
              return (
                <Primitive.Label key={index} className="px-3 py-1.5 text-small text-muted">
                  {item.label}
                </Primitive.Label>
              );
            }
            return (
              <Primitive.Item
                key={index}
                disabled={item.disabled ?? false}
                onSelect={item.onSelect}
                className={cn(
                  'flex h-9 cursor-pointer items-center rounded-control px-3 outline-none select-none',
                  'data-disabled:cursor-not-allowed data-disabled:text-muted data-highlighted:bg-sunken',
                  item.danger && 'text-danger',
                )}
              >
                {item.label}
              </Primitive.Item>
            );
          })}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
