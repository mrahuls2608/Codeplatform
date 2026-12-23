'use client';

import { applyThemeChoice, type ThemeChoice } from '@/ui/theme';
import { themeOptions, useThemeChoice } from '@/ui/theme-switcher';
import s from './landing.module.css';

/** Swatch colours: each mode's accent and its second accent. */
const swatches: Record<ThemeChoice, [string, string]> = {
  normal: ['#ff8a5b', '#ff5d8f'],
  relax: ['#4cc9f0', '#6b85ff'],
  focus: ['#34d399', '#a3e635'],
  light: ['#f4f1ea', '#4f46e5'],
};

/** The floating colour-mode bar: the same four modes as the rest of the app. */
export function ModeBar() {
  const choice = useThemeChoice();
  return (
    <div className={s.modes} role="group" aria-label="Colour mode">
      <span className={s.modesLabel} aria-hidden="true">
        Mode
      </span>
      {themeOptions.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={choice === value}
          onClick={() => applyThemeChoice(value)}
          style={{ '--a': swatches[value][0], '--b': swatches[value][1] } as React.CSSProperties}
        >
          <i aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}
