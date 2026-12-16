export type Theme = 'light' | 'dark';

/** Current effective theme: an explicit data-theme wins, otherwise the OS preference (same rule as the prototype). */
export function currentTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === 'light' || set === 'dark') return set;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Apply a saved preference; null follows the OS. Browser storage is never used (CLAUDE.md). */
export function applyTheme(theme: Theme | null): void {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

/** The opposite of the current effective theme. The caller applies it and saves it for the signed-in user. */
export const nextTheme = (): Theme => (currentTheme() === 'dark' ? 'light' : 'dark');
