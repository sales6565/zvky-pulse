import type { IconName } from './icons';

/** The eight main navigation items, in the prototype's order. CLAUDE.md: the nav stays at 8 items. */
export const NAV: ReadonlyArray<{ key: string; label: string; icon: IconName }> = [
  { key: 'dashboard', label: 'Dashboard', icon: 'dash' },
  { key: 'bookings', label: 'Bookings', icon: 'week' },
  { key: 'resources', label: 'Resources', icon: 'res' },
  { key: 'load', label: 'Load', icon: 'load' },
  { key: 'projects', label: 'Projects', icon: 'proj' },
  { key: 'leave', label: 'Leave', icon: 'day' },
  { key: 'reports', label: 'Reports', icon: 'rep' },
  { key: 'tutorials', label: 'Tutorials', icon: 'tut' },
];

/** Sub-pages highlight their parent nav item (prototype NAV_OF). */
export const NAV_OF: Record<string, string> = {
  resource: 'resources',
  lists: 'resources',
  project: 'projects',
  client: 'projects',
};
