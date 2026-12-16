// Stroke icons copied from the prototype's icon set (same paths, size and stroke) so the shell matches it.
import type { ReactElement } from 'react';

const paths: Record<string, string> = {
  dash: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  week: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18M8 10v10M13 10v10M18 10v10"/>',
  res: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .5 3.2 2.2 3.5 5"/>',
  load: '<path d="M4 20V11M10 20V5M16 20v-7M22 20H2"/>',
  proj: '<path d="M3 7h7l2 2h9v10H3z"/>',
  day: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  rep: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  tut: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5M9 8h6M9 12h5"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
};

export type IconName = keyof typeof paths;

export function Icon({ name, size }: { name: IconName; size?: number }): ReactElement {
  const w = size ?? (name === 'search' ? 15 : 16);
  return (
    <svg
      width={w}
      height={w}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      // Static, trusted markup defined in this file only (never user data).
      dangerouslySetInnerHTML={{ __html: paths[name] ?? '' }}
    />
  );
}
