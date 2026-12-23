'use client';

import { Flame, Sun, Target, Waves } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { readThemeChoice, applyThemeChoice, subscribeToTheme, type ThemeChoice } from './theme';

export const themeOptions = [
  { value: 'normal', label: 'Normal', Icon: Flame },
  { value: 'relax', label: 'Relax', Icon: Waves },
  { value: 'focus', label: 'Focus', Icon: Target },
  { value: 'light', label: 'Light', Icon: Sun },
] as const satisfies readonly { value: ThemeChoice; label: string; Icon: unknown }[];

/** The mode in use, or null while rendering on the server. */
export function useThemeChoice(): ThemeChoice | null {
  return useSyncExternalStore(subscribeToTheme, readThemeChoice, () => null);
}

/** Colour mode as a radio group. Until one is chosen, the mode follows the device. */
export function ThemeSwitcher() {
  const choice = useThemeChoice();

  return (
    <fieldset className="flex items-center gap-2">
      <legend className="sr-only">Colour mode</legend>
      <span aria-hidden="true" className="text-small text-muted">
        Mode
      </span>
      <div className="flex flex-wrap rounded-control border border-control p-0.5">
        {themeOptions.map(({ value, label, Icon }) => (
          <label
            key={value}
            className="flex cursor-pointer items-center gap-1 rounded-[4px] px-2 py-1 text-small text-muted transition-colors duration-(--duration-quick) ease-out has-checked:bg-sunken has-checked:text-text has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
          >
            <input
              type="radio"
              name="theme"
              value={value}
              checked={choice === value}
              onChange={() => applyThemeChoice(value)}
              className="sr-only"
            />
            <Icon aria-hidden="true" size={16} strokeWidth={1.75} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
