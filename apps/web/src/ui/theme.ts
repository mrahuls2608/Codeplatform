export type ThemeChoice = 'system' | 'light' | 'dark';

export const themeStorageKey = 'codeplatform-theme';
export const themeChangeEvent = 'codeplatform-theme-change';

/**
 * Runs before first paint (inline, with the CSP nonce) so a chosen theme
 * never flashes. Without a choice, the page follows the device.
 */
export const themeBootScript = `(function(){try{var t=localStorage.getItem('${themeStorageKey}');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t}}catch(e){}})();`;

export function readThemeChoice(): ThemeChoice {
  const value = document.documentElement.dataset.theme;
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function applyThemeChoice(choice: ThemeChoice): void {
  const root = document.documentElement;
  try {
    if (choice === 'system') localStorage.removeItem(themeStorageKey);
    else localStorage.setItem(themeStorageKey, choice);
  } catch {
    // Storage can be unavailable (private mode); the choice still applies now.
  }
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
  window.dispatchEvent(new Event(themeChangeEvent));
}
