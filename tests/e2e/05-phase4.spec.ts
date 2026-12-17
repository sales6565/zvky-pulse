import { expect, test, type Page } from '@playwright/test';
import { ADMIN, signIn, watchConsole } from './support';

// Phase 4 planning screens against the synthetic data in the E2E database (bookings in March 2027).
// The working date is a saved preference, so each test sets it explicitly.
const RUN = Date.now().toString(36).slice(-5);
const DAY = '2027-03-10';
const VIEWER = { email: 'viewer.four@example.test', name: 'Viewer Four' }; // invited below (no executive access)

test.describe.configure({ mode: 'serial' });

async function setDate(page: Page, iso: string) {
  await page.getByLabel('Choose date').fill(iso);
}
const num = async (page: Page, id: string) =>
  Number(((await page.getByTestId(id).locator('.scard-n').textContent()) ?? '').replace(/\D/g, ''));

test('dashboard: cards reconcile with the total and open the matching booking view', async ({ page }) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN);
  await setDate(page, DAY);
  await expect(page.getByTestId('dashboard')).toContainText('Wed 10 Mar 2027');
  const total = await num(page, 'card-total');
  const parts = await Promise.all(
    ['card-booked', 'card-idle', 'card-leave', 'card-training'].map((k) => num(page, k)),
  );
  expect(total).toBeGreaterThan(5);
  expect(parts.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(total);
  await expect(page.getByTestId('studio-graph')).toBeVisible();
  await expect(page.getByTestId('dash-capacity')).toBeVisible();
  // P-27 (owner, 2026-12-17): each card's drill-down lists exactly the people the card counts.
  await page.getByTestId('card-booked').click();
  await expect(page).toHaveURL(/\/bookings/);
  await expect(page.getByTestId('bk-day')).toBeVisible();
  await expect(page.getByTestId('bk-count')).toContainText(new RegExp(`^${parts[0]} (person|people)`));
  await expect(page.getByTestId('chip-work')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('chip-internal')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('dashboard: Booked, Idle and Training drill-downs reconcile under a department filter (P-27)', async ({
  page,
}) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN);
  await setDate(page, DAY);
  const dept = page.getByTestId('dash-dept');
  await expect(dept.locator('option').nth(1)).toBeAttached();
  const options = (await dept.locator('option').allTextContents()).filter((o) => o && !/all/i.test(o));
  expect(options.length).toBeGreaterThan(0);
  for (const d of [options[0]!, '']) {
    for (const card of ['card-booked', 'card-idle', 'card-training']) {
      await page.goto('/dashboard');
      await setDate(page, DAY);
      await page.getByTestId('dash-dept').selectOption(d ? { label: d } : { index: 0 });
      const n = await num(page, card);
      await page.getByTestId(card).click();
      await expect(page.getByTestId('bk-day')).toBeVisible();
      await expect(page.getByTestId('bk-count')).toContainText(new RegExp(`^${n} (person|people)`));
    }
  }
  expect(errors).toEqual([]);
});

test('bookings: every view renders and the timeline opens the day popover', async ({ page }) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/bookings');
  await setDate(page, DAY);
  const views: [string, string][] = [
    ['Day', 'bk-day'],
    ['Week', 'bk-cal'],
    ['Month', 'bk-cal'],
    ['Date range', 'bk-cal'],
    ['6 Weeks', 'bk-6w'],
    ['Timeline', 'bk-timeline'],
  ];
  for (const [label, id] of views) {
    await page.getByRole('tab', { name: label, exact: true }).click();
    await expect(page.getByTestId(id)).toBeVisible();
  }
  await page.locator('[data-testid="bk-timeline"] .tlx-bar[style*="background"]').first().click();
  await expect(page.getByTestId('cell-pop')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('cell-pop')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('profile timeline: set a booked day to training with confirmation, then add and cancel leave', async ({
  page,
}) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/bookings?v=day&s=booked');
  await setDate(page, DAY);
  // Set day status from the grid (X6): client work on that day is shown and needs confirmation; nothing is
  // removed silently.
  await page.getByTestId('bk-day').locator('tbody tr').first().click();
  const pop = page.getByTestId('cell-pop');
  await expect(pop).toBeVisible();
  const profile = await pop.getByRole('heading', { level: 3 }).getByRole('link').getAttribute('href');
  await pop.getByRole('button', { name: 'Training' }).click();
  const dlg = page.getByRole('dialog');
  const confirmBtn = dlg.getByRole('button', { name: /^(Confirm|Replace existing booking)$/ });
  await expect(confirmBtn.first()).toBeVisible();
  await confirmBtn.first().click();
  await expect(page.getByText(/set to training/)).toBeVisible();

  // The profile timeline uses the same cells; the changed day now reads Training.
  await page.goto(profile!);
  await expect(page.getByTestId('resource-timeline')).toBeVisible();
  await expect(page.getByTestId('resource-timeline').locator('.tlx-bar.training')).not.toHaveCount(0);
  await page.locator('[data-testid="resource-timeline"] .tlx-bar[style*="background"]').first().click();
  await expect(page.getByTestId('cell-pop')).toBeVisible();
  await page.keyboard.press('Escape');

  // Leave sits on top of bookings without deleting them.
  await page.getByTestId('add-leave').click();
  const leave = page.getByRole('dialog', { name: 'Add leave' });
  await leave.getByLabel('Start date').fill('2027-03-22');
  await leave.getByLabel('End date').fill('2027-03-23');
  await leave.getByLabel('Note').fill(`e2e ${RUN}`);
  await leave.getByRole('button', { name: 'Add leave' }).click();
  const c1 = leave.getByRole('button', { name: 'Confirm' });
  // Leave over bookings may ask to confirm that the bookings stay under it.
  await c1
    .waitFor({ timeout: 2000 })
    .then(() => c1.click())
    .catch(() => undefined);
  const edit = page.getByRole('button', { name: 'Edit leave 22 Mar' });
  await expect(edit).toBeVisible();
  await edit.click();
  const editDlg = page.getByRole('dialog', { name: 'Edit leave' });
  await editDlg.getByRole('button', { name: 'Cancel leave' }).click();
  const c2 = editDlg.getByRole('button', { name: 'Confirm' });
  // Cancelling lists the change and asks to confirm.
  await expect(c2).toBeVisible();
  await c2.click();
  await expect(page.getByRole('button', { name: 'Edit leave 22 Mar' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('holidays: add, rename and delete a synthetic holiday', async ({ page }) => {
  const errors = watchConsole(page);
  page.on('dialog', (d) => void d.accept());
  await signIn(page, ADMIN, '/leave');
  await page.getByRole('tab', { name: 'National holidays' }).click();
  await expect(page.getByTestId('holidays')).toBeVisible();
  await page.getByRole('button', { name: 'Add holiday' }).click();
  const dlg = page.getByRole('dialog', { name: 'Add national holiday' });
  await dlg.getByLabel('Holiday date').fill('2027-05-04');
  await dlg.getByLabel('Holiday name').fill(`Synthetic Day ${RUN}`);
  await dlg.getByRole('button', { name: 'Save' }).click();
  // Year navigation reaches 2027.
  while (!(await page.getByTestId('holiday-year').textContent())?.includes('2027'))
    await page.getByRole('button', { name: 'Next year' }).click();
  const row = page.getByTestId('holidays').locator('tr', { hasText: `Synthetic Day ${RUN}` });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Edit' }).click();
  const ed = page.getByRole('dialog', { name: 'Edit holiday' });
  await ed.getByLabel('Holiday name').fill(`Synthetic Day ${RUN} renamed`);
  await ed.getByRole('button', { name: 'Save' }).click();
  const row2 = page.getByTestId('holidays').locator('tr', { hasText: `Synthetic Day ${RUN} renamed` });
  await expect(row2).toBeVisible();
  await row2.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('dialog', { name: 'Edit holiday' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId('holidays').locator('tr', { hasText: `Synthetic Day ${RUN}` })).toHaveCount(
    0,
  );
  expect(errors).toEqual([]);
});

test('studio load, idle analysis, global search and the back button', async ({ page }) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/load');
  await setDate(page, DAY);
  await expect(page.getByTestId('owner-load')).toBeVisible();
  expect(await page.getByTestId('owner-row').count()).toBeGreaterThan(0);
  for (const t of ['Leads', 'Artists', 'Animators']) {
    await page.getByRole('tab', { name: t }).click();
    await expect(page.getByTestId(t === 'Leads' ? 'owner-load' : 'crew-load')).toBeVisible();
  }
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Reports' }).click();
  await expect(page.getByTestId('idle-analysis')).toBeVisible();
  await expect(page.getByTestId('back')).toContainText('Load');

  await page.getByLabel('Global search').fill('Client');
  await expect(page.getByRole('listbox', { name: 'Search results' })).toBeVisible();
  await page.getByLabel('Global search').press('Enter');
  await expect(page).toHaveURL(/\/(clients|projects|resources)\//);
  expect(errors).toEqual([]);
});

test('viewer: read-only idle analysis, locked executive tab, no editing controls', async ({
  page,
  browser,
}) => {
  // The administrator invites a viewer (idempotent: an existing invite is reused).
  const actx = await browser.newContext();
  const admin = await actx.newPage();
  await signIn(admin, ADMIN, '/admin/users');
  await expect(admin.getByTestId('users-table')).toBeVisible();
  if (!((await admin.getByTestId('users-table').textContent()) ?? '').includes(VIEWER.email)) {
    await admin.getByTestId('invite-open').click();
    await admin.getByTestId('invite-email').fill(VIEWER.email);
    await admin.getByTestId('invite-name').fill(VIEWER.name);
    await admin.getByTestId('invite-role').selectOption('viewer');
    await admin.getByTestId('invite-submit').click();
    await expect(admin.getByTestId('user-name')).toHaveText(VIEWER.name);
  }
  await actx.close();

  const errors = watchConsole(page);
  await signIn(page, VIEWER, '/reports');
  await setDate(page, DAY);
  await expect(page.getByTestId('idle-analysis')).toBeVisible();
  await expect(page.getByTestId('idle-analysis').getByRole('button', { name: /Allocate/ })).toHaveCount(0);
  await page.getByRole('tab', { name: /Executive report/ }).click();
  await expect(page.getByTestId('exec-locked')).toBeVisible();
  await page.goto('/leave');
  await expect(page.getByRole('button', { name: 'Add leave' })).toHaveCount(0);
  await page.goto('/bookings');
  await page.getByRole('tab', { name: 'Timeline', exact: true }).click();
  await page.locator('[data-testid="bk-timeline"] .tlx-bar[style*="background"]').first().click();
  const pop = page.getByTestId('cell-pop');
  await expect(pop).toBeVisible();
  await expect(pop.getByRole('button', { name: /Training|Idle|Leave|Allocate from/ })).toHaveCount(0);
  // The server refuses writes regardless of the UI.
  const status = await page.evaluate(async () => (await fetch('/api/holidays', { method: 'POST' })).status);
  expect([403, 401]).toContain(status);
  expect(errors).toEqual([]);
});

test('tablet: dashboard and booking timeline fit the viewport with sticky names', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/dashboard');
  await setDate(page, DAY);
  await expect(page.getByTestId('dash-cards')).toBeVisible();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(1);
  await page.goto('/bookings?v=timeline');
  await expect(page.getByTestId('bk-timeline')).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(1);
  const name = page.locator('[data-testid="bk-timeline"] .tlx-name').first();
  expect(await name.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
  expect(errors).toEqual([]);
  await page.close();
});
