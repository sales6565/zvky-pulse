import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, signIn } from './support';

// Phase 7: automated accessibility sweep (axe-core, WCAG 2.0/2.1 A and AA rules) over every screen, in light and
// dark theme on desktop and on a tablet viewport. Automated rules catch only part of WCAG; this is not a
// certification. Critical and serious findings fail the test; every finding is written to A11Y_OUT (JSON) when
// set, for docs/phase-7. Known exceptions are listed (with the reason) instead of being hidden.
const OUT = process.env.A11Y_OUT;
const SCREENS = [
  '/dashboard',
  '/bookings',
  '/resources',
  '/load',
  '/projects',
  '/leave',
  '/reports',
  '/reports?tab=exec',
  '/tutorials',
  '/lists',
  '/import',
  '/changes',
  '/admin/users',
  '/admin/audit',
  '/settings',
];
// The planning grids colour cells with the fixed status and client colours (booked green, idle red, leave grey…,
// CLAUDE.md "colours are fixed"); the cell text is a short label on that colour. Changing the palette needs the
// owner's approval, so colour contrast is reported but does not fail this sweep (see SECURITY_REVIEW / A11Y).
const REPORT_ONLY = new Set(['color-contrast']);

type Finding = { screen: string; mode: string; id: string; impact: string; nodes: number; help: string };
const findings: Finding[] = [];

async function scan(page: Page, screen: string, mode: string) {
  await page.goto(screen);
  await expect(page.locator('main, [role="main"]').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  for (const v of r.violations)
    findings.push({ screen, mode, id: v.id, impact: v.impact ?? 'n/a', nodes: v.nodes.length, help: v.help });
  return r.violations.filter(
    (v) => (v.impact === 'critical' || v.impact === 'serious') && !REPORT_ONLY.has(v.id),
  );
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  // Light is "no attribute or light" (follows the system), dark is data-theme="dark".
  const isDark = () => page.evaluate(() => document.documentElement.dataset.theme === 'dark');
  for (let i = 0; i < 3 && (await isDark()) !== (theme === 'dark'); i++)
    await page.getByRole('button', { name: 'Toggle dark mode' }).click();
  expect(await isDark()).toBe(theme === 'dark');
}

test.describe.configure({ mode: 'serial' });

for (const [mode, viewport] of [
  ['desktop-light', { width: 1440, height: 900 }],
  ['desktop-dark', { width: 1440, height: 900 }],
  ['tablet-light', { width: 1024, height: 768 }],
] as const) {
  test(`accessibility sweep: ${mode}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize(viewport);
    await signIn(page, ADMIN, '/dashboard');
    await expect(page.getByRole('button', { name: 'Toggle dark mode' })).toBeVisible();
    await setTheme(page, mode.endsWith('dark') ? 'dark' : 'light');
    const blocking: string[] = [];
    for (const s of SCREENS)
      for (const v of await scan(page, s, mode))
        blocking.push(`${s}: ${v.id} (${v.impact}, ${v.nodes.length}) ${v.help}`);
    if (mode.endsWith('dark')) await setTheme(page, 'light');
    expect(blocking, blocking.join('\n')).toEqual([]);
  });
}

test.afterAll(() => {
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(findings, null, 2));
});
