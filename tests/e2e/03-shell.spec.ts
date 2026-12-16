import { expect, test } from '@playwright/test';
import { ADMIN, signIn } from './support';

const NAV = ['Dashboard', 'Bookings', 'Resources', 'Load', 'Projects', 'Leave', 'Reports', 'Tutorials'];

test.beforeEach(async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  (page as unknown as { __errors: string[] }).__errors = errors;
});

test.afterEach(async ({ page }) => {
  expect((page as unknown as { __errors: string[] }).__errors, 'no console errors or CSP violations').toEqual(
    [],
  );
});

test('root redirects to the dashboard and shows the 8-item nav', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/dashboard$/);
  const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  await expect(links).toHaveText(NAV);
  await expect(page.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('health')).toContainText('Server online');
});

test('every nav item opens its page and deep links work', async ({ page }) => {
  await page.goto('/dashboard');
  for (const label of NAV) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(label);
  }
  await page.goto('/reports');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reports');
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
});

test('working date moves by day and resets to today', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T10:00:00'));
  await page.goto('/dashboard');
  await expect(page.getByTestId('d-wd')).toHaveText('Tue');
  await expect(page.getByTestId('d-day')).toHaveText('8 Dec 2026');
  await page.getByRole('button', { name: 'Next day' }).click();
  await expect(page.getByTestId('d-day')).toHaveText('9 Dec 2026');
  await page.getByRole('button', { name: 'Previous day' }).click();
  await page.getByRole('button', { name: 'Previous day' }).click();
  await expect(page.getByTestId('d-day')).toHaveText('7 Dec 2026');
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page.getByTestId('d-day')).toHaveText('8 Dec 2026');
});

test('theme toggle switches light and dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Toggle dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Toggle dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('security headers are present on the SPA', async ({ request }) => {
  const res = await request.get('/dashboard');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-security-policy']).toContain("script-src 'self'");
  expect(res.headers()['x-content-type-options']).toBe('nosniff');
});
