import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { expect, test, type Page } from '@playwright/test';
import { generateSyntheticMis } from '../support/synthetic-mis';
import { ADMIN, signIn, watchConsole } from './support';

// Phase 5 MIS screens: import centre (preview → apply), history, What changed, Export for MIS, leave-tracker import
// and access for a viewer. Synthetic workbooks only. Runs last: importing MIS files changes the studio data the
// earlier suites read. Screenshots for the phase report when SCREENSHOT_DIR is set (desktop, tablet, dark).
const DIR = process.env.SCREENSHOT_DIR;
const VIEWER = { email: 'viewer.four@example.test', name: 'Viewer Four' };
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: DIR ? 2 : 1 });

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const shot = async (p: Page, name: string) => {
  if (!DIR) return;
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${DIR}/${name}.png`, fullPage: false });
};

/** Apply; when a snapshot for that date exists (a re-run on the same database), confirm replacing it. */
async function applyImport(page: Page) {
  await page.getByTestId('imp-apply').click();
  const done = page.getByTestId('imp-done'),
    exists = page.getByTestId('imp-snapshot-exists');
  await expect(done.or(exists)).toBeVisible();
  if (await exists.isVisible()) {
    await page.getByTestId('imp-replace').check();
    await page.getByTestId('imp-apply').click();
  }
  await expect(done).toBeVisible();
}

async function importPair(page: Page, seed: number, start: string, label: string) {
  const syn = await generateSyntheticMis({ seed, people: 30, start });
  await page.getByTestId('file-planner').setInputFiles({
    name: `Studio Planner ${label}.xlsx`,
    mimeType: XLSX,
    buffer: Buffer.from(syn.planner),
  });
  await page.getByTestId('file-running').setInputFiles({
    name: `Running Project List ${label}.xlsx`,
    mimeType: XLSX,
    buffer: Buffer.from(syn.running),
  });
  await page.getByTestId('imp-compare').click();
  await expect(page.getByTestId('imp-preview')).toBeVisible();
}

test('import centre: compare, choose, apply, history', async ({ page }) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/reports');
  await page.getByTestId('go-import').click();
  await expect(page).toHaveURL(/\/import$/);
  await expect(page.getByTestId('import-page')).toContainText('Import weekly MIS files');
  await expect(page.getByTestId('imp-compare')).toBeDisabled();

  // A file that is not a workbook is refused with a clear message and nothing is stored.
  await page
    .getByTestId('file-planner')
    .setInputFiles({ name: 'notes.xlsx', mimeType: XLSX, buffer: Buffer.from('hello') });
  const syn0 = await generateSyntheticMis({ seed: 11, people: 30 });
  await page
    .getByTestId('file-running')
    .setInputFiles({ name: 'running.xlsx', mimeType: XLSX, buffer: Buffer.from(syn0.running) });
  await page.getByTestId('imp-compare').click();
  await expect(page.getByTestId('imp-rejected')).toContainText(/not an \.xlsx/i);

  await importPair(page, 11, '2027-03-01', '03_01');
  const pv = page.getByTestId('imp-preview');
  await expect(pv).toContainText('30 people');
  await expect(pv).toContainText('snapshot 1 Mar 2027');
  await shot(page, 'import-preview');
  // P-35: missing projects stay open by default; selecting one re-plans on the server and needs confirmation.
  if (await page.getByTestId('imp-closed').count()) {
    const closed = page.getByTestId('imp-closed');
    await expect(closed).not.toContainText('will be closed');
    await closed.locator('input[type=checkbox]').first().check();
    await expect(closed).toContainText('will be closed');
    await expect(page.getByTestId('imp-apply')).toBeDisabled();
    await page.getByTestId('imp-close-confirm').check();
    await expect(page.getByTestId('imp-apply')).toBeEnabled();
    await closed.locator('input[type=checkbox]').first().uncheck();
    await expect(closed).not.toContainText('will be closed');
  }
  await page.getByTestId('imp-deactivate-toggle').check({ force: true });
  await page.getByTestId('imp-deactivate-toggle').uncheck({ force: true });
  if (await page.getByTestId('imp-conflicts').count()) await shot(page, 'import-conflicts');
  await applyImport(page);
  await shot(page, 'import-done');
  await page.getByRole('button', { name: 'Import again' }).click();
  const hist = page.getByTestId('imp-history');
  await expect(hist).toContainText('Applied');
  await expect(hist).toContainText('Studio Planner 03_01.xlsx');
  expect(errors).toEqual([]);
});

test('What changed compares the last two imports', async ({ page }) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/import');
  await importPair(page, 12, '2027-03-08', '03_08');
  await applyImport(page);
  await page.getByRole('link', { name: 'What changed' }).last().click();
  await expect(page.getByTestId('changes-summary')).toContainText('1 Mar 2027 → 8 Mar 2027');
  await expect(page.getByTestId('changes-capacity')).toContainText('booked');
  await expect(page.getByTestId('changes-filters')).toBeVisible();
  await shot(page, 'what-changed');
  expect(errors).toEqual([]);
});

test('Export for MIS downloads both workbooks from Bookings', async ({ page }) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/bookings');
  await page.getByTestId('mis-export').click();
  await expect(page.getByRole('dialog', { name: 'Export for MIS' })).toBeVisible();
  await page.getByTestId('mis-weeks').selectOption('4');
  await shot(page, 'mis-export');
  for (const [btn, re] of [
    ['mis-dl-planner', /Studio Planner/],
    ['mis-dl-running', /Running project List/],
  ] as const) {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId(btn).click()]);
    expect(dl.suggestedFilename()).toMatch(re);
    expect(dl.suggestedFilename()).toMatch(/\.xlsx$/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(await dl.path());
    expect(wb.worksheets.length).toBeGreaterThan(0);
  }
  if (DIR) {
    // The report's sample workbooks: the same export API, over the weeks the synthetic import planned.
    for (const which of ['planner', 'running']) {
      const r = await page.request.get(`/api/mis/export?which=${which}&start=2027-03-08&weeks=6`);
      expect(r.status()).toBe(200);
      fs.writeFileSync(`tests/fixtures/synthetic/mis-export-sample/sample-${which}.xlsx`, await r.body());
    }
  }
  expect(errors).toEqual([]);
});

test('leave tracker import adds leave on top of bookings', async ({ page }) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/leave');
  // A different Monday on each run, so a re-run on the same database is not "already in Pulse".
  const mon = new Date(Date.UTC(2027, 4, 3) + (Math.floor(Date.now() / 1000) % 80) * 7 * 864e5);
  const tue = new Date(mon.getTime() + 864e5);
  const wb = new ExcelJS.Workbook();
  const s = wb.addWorksheet('LEAVE');
  s.addRow(['EMPLOYEE NAME', 'START DATE', 'END DATE', 'LEAVE TYPE']);
  s.addRow(['Synthetic Artist 03', mon, tue, 'Planned Leave']);
  s.addRow(['Nobody Real', mon, null, 'Planned Leave']);
  await page.getByTestId('leave-import').click();
  await page.getByTestId('leave-imp-file').setInputFiles({
    name: 'leave tracker.xlsx',
    mimeType: XLSX,
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
  });
  await expect(page.getByTestId('leave-imp-preview')).toContainText('Nobody Real');
  await shot(page, 'leave-import');
  await page.getByTestId('leave-imp-apply').click();
  await expect(page.getByTestId('leave-imp-done')).toContainText('1 leave entry imported');
  expect(errors).toEqual([]);
});

test('a viewer cannot open the import centre or export, and sees no MIS buttons', async ({
  page,
  browser,
}) => {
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
  await signIn(page, VIEWER, '/reports');
  await expect(page.getByTestId('idle-analysis')).toBeVisible();
  await expect(page.getByTestId('go-import')).toHaveCount(0);
  await expect(page.getByTestId('mis-export')).toHaveCount(0);
  await page.goto('/import');
  await expect(page.getByTestId('import-page')).toHaveCount(0);
  await expect(page.getByText(/permission|not allowed|don’t have/i).first()).toBeVisible();
  const api = await page.request.get('/api/mis/export?which=planner&start=2027-03-01&weeks=4');
  expect(api.status()).toBe(403);
});

test('MIS screens on a tablet and in dark mode', async ({ browser }) => {
  test.skip(!DIR, 'screenshots only');
  const tablet = await browser.newPage({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2 });
  await signIn(tablet, ADMIN, '/import');
  await expect(tablet.getByTestId('imp-history')).toBeVisible();
  await importPair(tablet, 13, '2027-03-15', '03_15');
  await shot(tablet, 'import-preview-tablet');
  await tablet.getByTestId('imp-cancel').click();
  await tablet.goto('/changes');
  await expect(tablet.getByTestId('changes-summary')).toBeVisible();
  await shot(tablet, 'what-changed-tablet');
  await tablet.close();
  const dark = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: 'dark',
  });
  await signIn(dark, ADMIN, '/changes');
  if ((await dark.locator('html').getAttribute('data-theme')) === 'light')
    await dark.getByRole('button', { name: 'Toggle dark mode' }).click();
  await expect(dark.getByTestId('changes-summary')).toBeVisible();
  await shot(dark, 'what-changed-dark');
  await dark.goto('/import');
  await expect(dark.getByTestId('imp-history')).toBeVisible();
  await shot(dark, 'import-history-dark');
  await dark.getByRole('button', { name: 'Toggle dark mode' }).click();
  await dark.close();
});
