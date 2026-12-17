import { expect, test, type Page } from '@playwright/test';
import { ADMIN, signIn, watchConsole } from './support';

// Phase 6 screens: executive report (access list, Excel, print-to-PDF), activity log, import history detail,
// settings and tutorials, on desktop, tablet and in dark mode. Runs after the MIS suite so import history exists.
// Screenshots for the phase report when SCREENSHOT_DIR is set.
const DIR = process.env.SCREENSHOT_DIR;
const VIEWER = { email: 'viewer.six@example.test', name: 'Viewer Six' };
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: DIR ? 2 : 1 });

const shot = async (p: Page, name: string, fullPage = false) => {
  if (!DIR) return;
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${DIR}/${name}.png`, fullPage });
};

/** Screenshots use a day inside the synthetic data (the seed plans March–April 2027), like earlier phases. */
async function studioDay(p: Page) {
  if (!DIR) return;
  await p.getByLabel('Choose date').fill('2027-03-10');
  await expect(p.getByTestId('exec-report')).toContainText('10 Mar 2027');
}

async function ensureViewer(page: Page) {
  await signIn(page, ADMIN, '/admin/users');
  await expect(page.getByTestId('users-table')).toBeVisible();
  if (!((await page.getByTestId('users-table').textContent()) ?? '').includes(VIEWER.email)) {
    await page.getByTestId('invite-open').click();
    await page.getByTestId('invite-email').fill(VIEWER.email);
    await page.getByTestId('invite-name').fill(VIEWER.name);
    await page.getByTestId('invite-role').selectOption('viewer');
    await page.getByTestId('invite-submit').click();
    await expect(page.getByTestId('user-name')).toHaveText(VIEWER.name);
  }
}

test('executive report: figures, Excel, print-to-PDF and access list for the owner', async ({ page }) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/reports?tab=exec');
  await expect(page.getByTestId('exec-report')).toBeVisible();
  await expect(page.getByTestId('exec-cards')).toBeVisible();
  await expect(page.getByTestId('exec-grid')).toBeVisible();
  await expect(page.getByTestId('exec-utilisation')).toBeVisible();
  await studioDay(page);
  await page.getByRole('radio', { name: 'Next 4 weeks' }).click();
  await expect(page.getByTestId('exec-grid').locator('thead th')).toHaveCount(4 + 2); // name + skill columns, then one per week
  await page.getByRole('radio', { name: 'Next 6 weeks' }).click();
  await shot(page, 'exec-report');

  const dl = page.waitForEvent('download');
  await page.getByTestId('exec-xlsx').click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
  // The synthetic sample workbook for the phase report (deliverable 20).
  if (DIR)
    await file.saveAs(
      `${DIR}/../../../tests/fixtures/synthetic/executive-report-sample/executive-report-synthetic.xlsx`,
    );

  // Export PDF = the browser's print dialog (P-46); stubbed here, then the print layout is captured.
  await page.evaluate(() => {
    (window as unknown as { __printed: number }).__printed = 0;
    window.print = () => {
      (window as unknown as { __printed: number }).__printed++;
    };
  });
  await page.getByTestId('exec-pdf').click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printed: number }).__printed))
    .toBe(1);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.rep-foot').first()).toBeVisible();
  await shot(page, 'exec-report-print', true);
  await page.emulateMedia({ media: 'screen' });

  await page.getByTestId('exec-access').click();
  await expect(page.getByTestId('exec-access-list')).toBeVisible();
  await shot(page, 'exec-access');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('a viewer without report access sees the lock, and the API refuses too', async ({ page, browser }) => {
  const actx = await browser.newContext();
  await ensureViewer(await actx.newPage());
  await actx.close();
  await signIn(page, VIEWER, '/reports?tab=exec');
  await expect(page.getByTestId('exec-locked')).toBeVisible();
  await expect(page.getByTestId('exec-report')).toHaveCount(0);
  expect((await page.request.get('/api/reports/executive?weeks=6')).status()).toBe(403);
  expect((await page.request.get('/api/reports/executive/export?weeks=6')).status()).toBe(403);
  await shot(page, 'exec-locked');
  // No activity log or settings changes for a viewer.
  await page.goto('/admin/audit');
  await expect(page.getByTestId('audit-page')).toHaveCount(0);
  await page.goto('/settings');
  await expect(page.getByTestId('settings-org')).toContainText('Only Super Administrators');
  await expect(page.getByTestId('set-in-stateHistoryDays')).toHaveCount(0);
});

test('activity log: filter by action, open an entry', async ({ page }) => {
  await signIn(page, ADMIN, '/admin/audit');
  await expect(page.getByTestId('audit-table')).toBeVisible();
  await page.getByLabel('Filter by action').selectOption('report.');
  await expect(page.getByTestId('audit-table')).toContainText(/report/i);
  const rows = page.getByTestId('audit-table').locator('tbody tr');
  await expect(rows.first()).toBeVisible();
  await rows.first().click();
  await expect(page.getByTestId('audit-detail')).toBeVisible();
  await shot(page, 'activity-log');
  await page.getByLabel('Filter by outcome').selectOption('denied');
  await expect(page.getByTestId('audit-table')).toContainText(/denied|refused/i);
});

test('import history detail panel', async ({ page }) => {
  await signIn(page, ADMIN, '/import');
  await expect(page.getByTestId('imp-history')).toBeVisible();
  await page.locator('[data-testid^="imp-row-"]').first().click();
  await expect(page.getByTestId('imp-detail')).toBeVisible();
  await expect(page.getByTestId('imp-detail')).toContainText(/SHA-256/i);
  await expect(page.getByTestId('imp-detail')).toContainText(/never stored/i);
  await shot(page, 'import-detail');
});

test('settings: personal preferences and organisation settings', async ({ page }) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/dashboard');
  await page.getByTestId('profile-button').click();
  await page.getByTestId('menu-settings').click();
  await expect(page.getByTestId('settings-page')).toBeVisible();
  await expect(page.getByTestId('settings-personal')).toBeVisible();
  await expect(page.getByTestId('set-fixed-workDays')).toHaveText('Mon, Tue, Wed, Thu, Fri');
  await shot(page, 'settings');

  // Chart style is personal and survives a reload (server-side preference).
  await page.getByTestId('set-chart').selectOption('area');
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.getByTestId('set-chart')).toHaveValue('area');
  await page.getByTestId('set-chart').selectOption('weekly');

  // Organisation setting: invalid value refused, valid value saved (version + 1, audited), then restored.
  const row = page.getByTestId('set-org-stateHistoryDays');
  const input = page.getByTestId('set-in-stateHistoryDays');
  const before = await input.inputValue();
  const v0 = Number(await row.getAttribute('data-version'));
  await input.fill('20');
  await page.getByTestId('set-save-stateHistoryDays').click();
  await expect(page.getByTestId('set-err-stateHistoryDays')).toBeVisible();
  await input.fill(String(Number(before) + 1));
  await page.getByTestId('set-save-stateHistoryDays').click();
  await expect(row).toHaveAttribute('data-version', String(v0 + 1));
  await expect(row).toContainText('Last changed');
  await expect(input).toHaveValue(String(Number(before) + 1));
  await input.fill(before);
  await page.getByTestId('set-save-stateHistoryDays').click();
  await expect(row).toHaveAttribute('data-version', String(v0 + 2));
  await expect(input).toHaveValue(before);
  expect(errors).toEqual([]);
});

test('tutorials: role groups and shortcuts', async ({ page }) => {
  await signIn(page, ADMIN, '/tutorials');
  await expect(page.getByTestId('tutorials-page')).toBeVisible();
  await expect(page.getByTestId('tut-group-admin')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('tut-group-admin')).toContainText('(you)');
  await page.getByTestId('tut-group-mis').click();
  await expect(page.getByTestId('tutorials-page')).toContainText('Import the weekly MIS files');
  await page.getByTestId('tut-group-all').click();
  const n = await page.getByTestId('tut-topic').count();
  expect(n).toBeGreaterThan(15);
  await page.getByText('Keyboard shortcuts').click();
  await expect(page.getByTestId('tutorials-page')).toContainText('jumps to today');
  await shot(page, 'tutorials');
});

test('Phase 6 screens on a tablet and in dark mode', async ({ browser }) => {
  const tablet = await browser.newPage({
    viewport: { width: 1024, height: 768 },
    deviceScaleFactor: DIR ? 2 : 1,
  });
  await signIn(tablet, ADMIN, '/reports?tab=exec');
  await expect(tablet.getByTestId('exec-report')).toBeVisible();
  await studioDay(tablet);
  await shot(tablet, 'exec-report-tablet');
  await tablet.goto('/settings');
  await expect(tablet.getByTestId('settings-page')).toBeVisible();
  await shot(tablet, 'settings-tablet');
  await tablet.goto('/admin/audit');
  await expect(tablet.getByTestId('audit-table')).toBeVisible();
  await shot(tablet, 'activity-log-tablet');
  await tablet.close();

  const dark = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: DIR ? 2 : 1,
    colorScheme: 'dark',
  });
  await signIn(dark, ADMIN, '/settings');
  await expect(dark.getByTestId('settings-page')).toBeVisible();
  await dark.getByTestId('set-theme-dark').click();
  await expect(dark.getByTestId('set-theme-dark')).toHaveAttribute('aria-pressed', 'true');
  await expect(dark.locator('html')).toHaveAttribute('data-theme', 'dark');
  await shot(dark, 'settings-dark');
  await dark.goto('/reports?tab=exec');
  await expect(dark.getByTestId('exec-report')).toBeVisible();
  await studioDay(dark);
  await shot(dark, 'exec-report-dark');
  await dark.goto('/tutorials');
  await shot(dark, 'tutorials-dark');
  await dark.goto('/settings');
  await dark.getByTestId('set-theme-light').click();
  await expect(dark.locator('html')).toHaveAttribute('data-theme', 'light');
  await dark.close();
});
