import { expect, test, type Browser } from '@playwright/test';
import { ADMIN, signIn, watchConsole } from './support';

test.describe.configure({ mode: 'serial' });

const VIEWER = { email: 'viewer.one@example.test', name: 'Viewer One' };

async function adminPage(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signIn(page, ADMIN);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
  return page;
}

test('admin invites a viewer and grants executive report access', async ({ browser }) => {
  const page = await adminPage(browser);
  const errors = watchConsole(page);
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'Users & access' })).toBeVisible();
  await page.getByTestId('invite-open').click();
  await page.getByTestId('invite-email').fill(VIEWER.email);
  await page.getByTestId('invite-name').fill(VIEWER.name);
  await page.getByTestId('invite-role').selectOption('viewer');
  await page.getByTestId('invite-submit').click();
  await expect(page.getByTestId('user-name')).toHaveText(VIEWER.name);
  await expect(page.getByText('Approved — not signed in yet')).toBeVisible();

  await page.getByRole('tab', { name: 'Permissions' }).click();
  await page.getByTestId('exec-toggle').click();
  await expect(page.getByTestId('detail-msg')).toHaveText('Executive report access granted.');
  await expect(page.getByTestId('exec-state')).toHaveText('Has access');

  await page.goto('/admin/users');
  await expect(page.getByTestId('users-table')).toContainText(VIEWER.email);
  expect(errors).toEqual([]);
});

test('the viewer gets permission-aware navigation and no admin access', async ({ page }) => {
  await signIn(page, VIEWER);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
  const nav = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  // Viewer: studio.view only, so Reports (reports.view) is hidden; Tutorials needs no permission.
  await expect(nav).toHaveText([
    'Dashboard',
    'Bookings',
    'Resources',
    'Load',
    'Projects',
    'Leave',
    'Tutorials',
  ]);
  await page.getByTestId('profile-button').click();
  await expect(page.getByTestId('profile-role')).toHaveText('Viewer');
  await expect(page.getByRole('menuitem', { name: 'Users & access' })).toHaveCount(0);
  await page.goto('/admin/users');
  await expect(page.getByTestId('forbidden')).toBeVisible();
  // The server refuses the data too: hiding a button is not the control.
  const status = await page.evaluate(async () => (await fetch('/api/admin/users')).status);
  expect(status).toBe(403);
});

test('theme preference is saved per user and restored at the next sign-in', async ({ browser }) => {
  const ctx = await browser.newContext({ colorScheme: 'light' });
  const page = await ctx.newPage();
  await signIn(page, VIEWER);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/me/preferences') && r.ok()),
    page.getByRole('button', { name: 'Toggle dark mode' }).click(),
  ]);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await ctx.close();

  const ctx2 = await browser.newContext({ colorScheme: 'light' });
  const page2 = await ctx2.newPage();
  await signIn(page2, VIEWER);
  await expect(page2.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
  await expect(page2.locator('html')).toHaveAttribute('data-theme', 'dark');
  await ctx2.close();
});

test('deactivating a user ends their open session immediately', async ({ browser }) => {
  const vctx = await browser.newContext();
  const viewer = await vctx.newPage();
  await signIn(viewer, VIEWER);
  await expect(viewer.getByRole('heading', { level: 1 })).toHaveText('Dashboard');

  const admin = await adminPage(browser);
  await admin.goto('/admin/users');
  await admin.getByRole('link', { name: VIEWER.name }).click();
  await admin.getByTestId('deactivate').click();
  await admin.getByTestId('confirm-ok').click();
  await expect(admin.getByTestId('detail-msg')).toHaveText('User deactivated and signed out.');

  // The viewer's next request is refused and the app shows the session-ended screen.
  await viewer.getByRole('button', { name: 'Toggle dark mode' }).click();
  await expect(viewer.getByTestId('session-expired')).toBeVisible();
  // And they can't sign back in.
  await signIn(viewer, VIEWER);
  await expect(viewer).toHaveURL(/\/access-denied\?reason=inactive/);
  await vctx.close();
});

test('the last administrator cannot be deactivated (no self-deactivation)', async ({ browser }) => {
  const page = await adminPage(browser);
  await page.goto('/admin/users');
  await page.getByRole('link', { name: ADMIN.name }).click();
  await expect(page.getByTestId('deactivate')).toBeDisabled();
  const res = await page.evaluate(async () => {
    const me = await (await fetch('/api/me')).json();
    const u = await (await fetch(`/api/admin/users/${me.user.id}`)).json();
    const r = await fetch(`/api/admin/users/${me.user.id}/deactivate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken },
      body: JSON.stringify({ version: u.user.version }),
    });
    return r.status;
  });
  expect(res).toBe(409);
});

test('audit log lists sign-ins and access changes, read-only', async ({ browser }) => {
  const page = await adminPage(browser);
  await page.goto('/admin/audit');
  const table = page.getByTestId('audit-table');
  await expect(table).toContainText('First administrator set up');
  await expect(table).toContainText('User invited');
  await expect(table).toContainText('Executive report access granted');
  await expect(table).toContainText('User deactivated');
  await expect(table).toContainText('denied');
  await expect(page.getByRole('button', { name: /delete|edit/i })).toHaveCount(0);
});
