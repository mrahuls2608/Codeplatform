'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import {
  applyThemeChoice,
  readThemeChoice,
  themeChangeEvent,
  themeStorageKey,
  type ThemeChoice,
} from './theme';

const options = [
  { value: 'system', label: 'Device', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
] as const satisfies readonly { value: ThemeChoice; label: string; Icon: unknown }[];

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== themeStorageKey) return;
    applyThemeChoice(
      event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : 'system',
    );
  };
  window.addEventListener(themeChangeEvent, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(themeChangeEvent, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** Theme choice as a radio group. The theme follows the device until chosen. */
export function ThemeSwitcher() {
  const choice = useSyncExternalStore(subscribe, readThemeChoice, () => 'system' as const);

  return (
    <fieldset className="flex items-center gap-2">
      <legend className="sr-only">Theme</legend>
      <span aria-hidden="true" className="text-small text-muted">
        Theme
      </span>
      <div className="flex rounded-control border border-control p-0.5">
        {options.map(({ value, label, Icon }) => (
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
