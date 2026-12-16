import { expect, test } from '@playwright/test';
import { ADMIN, signIn, watchConsole } from './support';

// Phase 3 screens against the synthetic data in the E2E database (bookings in March 2027).
// Names get a run suffix so the suite can run again on the same database.
const RUN = Date.now().toString(36).slice(-5);
const DAY = '2027-03-10';

test.describe.configure({ mode: 'serial' });

test('resources: list, add a new joinee with a temporary ID, book them and resolve a conflict', async ({
  page,
}) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/resources');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Resources');
  await page.getByLabel('Choose date').fill(DAY);
  const table = page.getByTestId('resources-table');
  await expect(table.locator('tbody tr').first()).toBeVisible();
  const total = await table.locator('tbody tr').count();
  expect(total).toBeGreaterThan(5);
  await page.getByLabel('Status today').selectOption('booked');
  expect(await table.locator('tbody tr').count()).toBeLessThanOrEqual(total);
  await page.getByLabel('Status today').selectOption('');
  await page.getByLabel('Sort by').selectOption('level');
  await expect(table.locator('tbody tr')).toHaveCount(total);
  await page.getByLabel('Sort by').selectOption('name');

  // Add a new joinee without an official ID: the server issues a temporary one (B-24).
  const name = `E2E Joinee ${RUN}`;
  await page.getByRole('button', { name: 'Add resource' }).click();
  const drawer = page.getByRole('dialog', { name: 'Add resource' });
  await drawer.getByLabel('Name *').fill(name);
  await drawer.getByLabel('Joining date').fill('2027-03-15');
  await drawer.getByLabel('Status').selectOption('Upcoming');
  await drawer.getByText(/No official ID yet/).click();
  await drawer.getByRole('button', { name: 'Add resource' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await expect(page.getByText(/New joinee · joins 15 Mar/)).toBeVisible();
  await expect(page.locator('.facts')).toContainText(/TMP-\d{6}/);
  await expect(page.locator('.facts')).toContainText('temporary');

  // Booking before the joining date is refused by the server (X4).
  await page.getByRole('button', { name: 'Allocate' }).click();
  let alloc = page.getByRole('dialog', { name: 'Allocate resources' });
  const project = alloc.getByLabel('Project');
  const firstProject = await project.locator('option').nth(1).getAttribute('value');
  await project.selectOption(firstProject!);
  await alloc.getByLabel('Start date').fill('2027-03-08');
  await alloc.getByLabel('End date').fill('2027-03-19');
  await alloc.getByRole('button', { name: 'Check & allocate' }).click();
  await expect(alloc.getByRole('alert')).toContainText(/join/i);
  await alloc.getByLabel('Start date').fill('2027-03-15');
  await alloc.getByRole('button', { name: 'Check & allocate' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Booked 1 person' })).toBeVisible();
  await expect(page.getByTestId('resource-bookings').locator('tbody tr')).toHaveCount(1);

  // A second project on the same dates clashes: nothing is saved until the user decides (X1/X7).
  await page.getByRole('button', { name: 'Allocate' }).click();
  alloc = page.getByRole('dialog', { name: 'Allocate resources' });
  const second = await alloc.getByLabel('Project').locator('option').nth(2).getAttribute('value');
  await alloc.getByLabel('Project').selectOption(second!);
  await alloc.getByLabel('Start date').fill('2027-03-15');
  await alloc.getByLabel('End date').fill('2027-03-19');
  await alloc.getByRole('button', { name: 'Check & allocate' }).click();
  const panel = alloc.getByRole('alert', { name: 'Confirm booking changes' });
  await expect(panel).toContainText('Booking conflict');
  await expect(panel).toContainText('Nothing has been changed yet');
  const keepBoth = panel.getByRole('button', { name: 'Keep both (override)' });
  await expect(keepBoth).toBeDisabled();
  await panel.getByLabel('Reason').fill('short');
  await expect(keepBoth).toBeDisabled();
  await panel.getByRole('button', { name: 'Replace existing booking' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Booked 1 person' })).toBeVisible();
  await expect(page.getByTestId('resource-bookings').locator('tbody tr')).toHaveCount(1);

  // Cancelling asks for confirmation first.
  await page
    .getByRole('button', { name: /^Edit / })
    .first()
    .click();
  const edit = page.getByRole('dialog', { name: 'Edit allocation' });
  await edit.getByRole('button', { name: 'Cancel booking' }).click();
  await edit
    .getByRole('alert', { name: 'Confirm booking changes' })
    .getByRole('button', { name: 'Confirm' })
    .click();
  await expect(page.getByRole('status').filter({ hasText: 'Booking cancelled' })).toBeVisible();
  await expect(page.getByTestId('resource-bookings')).toHaveCount(0);

  // History shows the audited changes.
  await expect(page.getByTestId('audit-table')).toContainText('Booking cancelled');
  await expect(page.getByTestId('audit-table')).toContainText('Resource added');
  expect(errors).toEqual([]);
});

test('clients and projects: reserved colours, create, close, archive and reopen', async ({ page }) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/projects');
  await expect(page.getByTestId('projects-table')).toBeVisible();
  await page.getByRole('button', { name: 'New client' }).click();
  const modal = page.getByRole('dialog', { name: 'New client' });
  await modal.getByLabel('Client name *').fill(`Client E2E ${RUN}`);
  await modal.getByLabel('Colour picker').fill('#cc3b33');
  await expect(modal.getByText(/Too close to/)).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Create client' })).toBeDisabled();
  await modal.getByLabel('Colour #3E5BD8').click();
  await modal.getByRole('button', { name: 'Create client' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`Client E2E ${RUN}`);

  await page.getByRole('button', { name: 'New project' }).click();
  const drawer = page.getByRole('dialog', { name: 'New project' });
  await drawer.getByLabel('Project name *').fill(`Project E2E ${RUN}`);
  await drawer.getByLabel('Producer', { exact: true }).fill('Producer Role');
  await drawer.getByLabel('Lead 1', { exact: true }).fill('Lead Role');
  await drawer.getByLabel('Priority').selectOption('High');
  await drawer.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`Project E2E ${RUN}`);
  await expect(page.locator('.sub')).toContainText('High priority');

  await page.getByRole('button', { name: 'Close project' }).click();
  await expect(page.getByText(/can’t receive new bookings/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Assign resources' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Archived');
  await page.getByRole('button', { name: 'Reopen' }).click();
  await expect(page.getByRole('button', { name: 'Assign resources' })).toBeVisible();
  await expect(page.getByTestId('audit-table')).toContainText('Project reopened');
  expect(errors).toEqual([]);
});

test('skills & levels: add and remove an unused entry', async ({ page }) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/lists');
  const sw = page.getByTestId('list-software');
  await sw.getByLabel('Add to Software skills').fill(`Tool${RUN}`);
  await sw.getByRole('button', { name: 'Add' }).click();
  await expect(sw).toContainText(`Tool${RUN}`);
  await sw.getByRole('button', { name: `Remove Tool${RUN}` }).click();
  await expect(sw).not.toContainText(`Tool${RUN}`);
  expect(errors).toEqual([]);
});
