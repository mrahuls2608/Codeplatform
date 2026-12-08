'use client';

import { Tabs as Primitive } from 'radix-ui';
import type { ReactNode } from 'react';

export type Tab = { value: string; label: string; content: ReactNode };

export type TabsProps = {
  /** Names the tab list for screen readers. */
  label: string;
  tabs: Tab[];
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
};

/**
 * Parts of one page. Arrow keys move between tabs, Home and End jump. When
 * each tab has its own URL, use links instead (docs/components.md).
 */
export function Tabs({ label, tabs, defaultValue, value, onValueChange }: TabsProps) {
  return (
    <Primitive.Root
      defaultValue={defaultValue ?? tabs[0]?.value}
      {...(value !== undefined && { value })}
      {...(onValueChange && { onValueChange })}
    >
      <Primitive.List aria-label={label} className="flex gap-1 border-b border-line">
        {tabs.map((tab) => (
          <Primitive.Trigger
            key={tab.value}
            value={tab.value}
            className="-mb-px h-10 cursor-pointer border-b-2 border-transparent px-3 text-compact font-medium text-muted transition-colors duration-(--duration-quick) ease-out hover:text-text data-[state=active]:border-accent data-[state=active]:text-text"
          >
            {tab.label}
          </Primitive.Trigger>
        ))}
      </Primitive.List>
      {tabs.map((tab) => (
        <Primitive.Content key={tab.value} value={tab.value} className="pt-4">
          {tab.content}
        </Primitive.Content>
      ))}
    </Primitive.Root>
  );
}
