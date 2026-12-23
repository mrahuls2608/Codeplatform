/** The four colour modes. Normal, Relax and Focus are dark; Light is light. */
export const themeChoices = ['normal', 'relax', 'focus', 'light'] as const;
export type ThemeChoice = (typeof themeChoices)[number];

export const themeStorageKey = 'codeplatform-theme';
export const themeChangeEvent = 'codeplatform-theme-change';

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return typeof value === 'string' && (themeChoices as readonly string[]).includes(value);
}

/**
 * Runs before first paint (inline, with the CSP nonce) so a chosen mode never
 * flashes. Without a choice, the page follows the device: Light, or Normal
 * when the device is dark. An older "dark" choice becomes Normal.
 */
export const themeBootScript = `(function(){try{var t=localStorage.getItem('${themeStorageKey}');if(t==='dark'){t='normal';localStorage.setItem('${themeStorageKey}',t)}if(${JSON.stringify(themeChoices)}.indexOf(t)>-1){document.documentElement.dataset.theme=t}}catch(e){}})();`;

/** The mode in use: the chosen one, or the one the device implies. */
export function readThemeChoice(): ThemeChoice {
  const value = document.documentElement.dataset.theme;
  if (isThemeChoice(value)) return value;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'normal' : 'light';
}

export function applyThemeChoice(choice: ThemeChoice): void {
  try {
    localStorage.setItem(themeStorageKey, choice);
  } catch {
    // Storage can be unavailable (private mode); the choice still applies now.
  }
  document.documentElement.dataset.theme = choice;
  window.dispatchEvent(new Event(themeChangeEvent));
}

/** Calls onChange whenever the mode in use may have changed. */
export function subscribeToTheme(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== themeStorageKey) return;
    if (isThemeChoice(event.newValue)) applyThemeChoice(event.newValue);
  };
  const device = window.matchMedia('(prefers-color-scheme: dark)');
  window.addEventListener(themeChangeEvent, onChange);
  window.addEventListener('storage', onStorage);
  device.addEventListener('change', onChange);
  return () => {
    window.removeEventListener(themeChangeEvent, onChange);
    window.removeEventListener('storage', onStorage);
    device.removeEventListener('change', onChange);
  };
}
