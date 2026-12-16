export type Theme = 'light' | 'dark';

/** Current effective theme: an explicit data-theme wins, otherwise the OS preference (same rule as the prototype). */
export function currentTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === 'light' || set === 'dark') return set;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Toggle light/dark. Phase 1 keeps the choice in memory only: browser storage is not used for app state
 * (CLAUDE.md). From Phase 2 the choice is saved per user in user_preferences on the server.
 */
export function toggleTheme(): Theme {
  const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  return next;
}
