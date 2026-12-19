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
// P-54 approved (2026-12-19): colour contrast is enforced like every other rule. The fixed status fills are
// unchanged; text in or on them uses the contrast-safe tokens (docs/phase-8/CONTRAST.md).
const REPORT_ONLY = new Set<string>();
const BUSY_DAY = '2027-03-10';

type Contrast = { target: string; fg?: string; bg?: string; ratio?: number; needed?: number; size?: string };
type Finding = {
  screen: string;
  mode: string;
  id: string;
  impact: string;
  nodes: number;
  help: string;
  contrast?: Contrast[];
};
const findings: Finding[] = [];

async function scan(page: Page, screen: string, mode: string) {
  await page.goto(screen);
  await expect(page.locator('main, [role="main"]').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  for (const v of r.violations) {
    const f: Finding = {
      screen,
      mode,
      id: v.id,
      impact: v.impact ?? 'n/a',
      nodes: v.nodes.length,
      help: v.help,
    };
    // For colour contrast keep the measured colours and ratios (evidence for P-54), never page text.
    if (v.id === 'color-contrast')
      f.contrast = v.nodes.map((n) => {
        const d = (n.any[0]?.data ?? {}) as Record<string, unknown>;
        return {
          target: n.target.join(' '),
          fg: d.fgColor as string | undefined,
          bg: d.bgColor as string | undefined,
          ratio: d.contrastRatio as number | undefined,
          needed: Number(String(d.expectedContrastRatio ?? '').replace(':1', '')) || undefined,
          size: d.fontSize as string | undefined,
        };
      });
    findings.push(f);
  }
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
    // Scan a working date with bookings (the synthetic plan is in March–April 2027): on an empty day the grids and
    // the report would show no status or client colours at all and contrast problems would stay hidden.
    await page.getByLabel('Choose date').fill(BUSY_DAY);
    await expect(page.getByLabel('Choose date')).toHaveValue(BUSY_DAY);
    const blocking: string[] = [];
    for (const s of SCREENS)
      for (const v of await scan(page, s, mode))
        blocking.push(`${s}: ${v.id} (${v.impact}, ${v.nodes.length}) ${v.help}`);
    if (mode.endsWith('dark')) await setTheme(page, 'light');
    expect(blocking, blocking.join('\n')).toEqual([]);
  });
}

test('brand fonts are self-hosted and loaded (P-55: OFL 1.1, no font service)', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (r.resourceType() === 'font' && u.host !== new URL(page.url() || 'http://x').host)
      external.push(u.host);
  });
  await signIn(page, ADMIN, '/dashboard');
  await expect(page.getByRole('button', { name: 'Toggle dark mode' })).toBeVisible();
  // document.fonts.check() is also true for unknown families, so require a *loaded* @font-face per family.
  const loaded = await page.evaluate(async () => {
    await Promise.all(
      ['400 14px "Schibsted Grotesk"', '600 14px "Chakra Petch"', '600 22px "Outfit"'].map((f) =>
        document.fonts.load(f),
      ),
    );
    await document.fonts.ready;
    const faces = [...document.fonts]
      .filter((f) => f.status === 'loaded')
      .map((f) => f.family.replace(/["']/g, ''));
    return ['Schibsted Grotesk', 'Chakra Petch', 'Outfit'].map((n) => faces.includes(n));
  });
  expect(loaded).toEqual([true, true, true]);
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain(
    'Schibsted Grotesk',
  );
  expect(external).toEqual([]);
});

test.afterAll(() => {
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(findings, null, 2));
});
