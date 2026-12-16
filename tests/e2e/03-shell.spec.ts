import { expect, test } from '@playwright/test';
import { ADMIN, signIn } from './support';

const NAV = ['Dashboard', 'Bookings', 'Resources', 'Load', 'Projects', 'Leave', 'Reports', 'Tutorials'];

test.beforeEach(async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page.getByTestId('dashboard')).toBeVisible();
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
    const link = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label });
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  await page.goto('/reports');
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Reports' }),
  ).toHaveAttribute('aria-current', 'page');
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
});

test('working date moves by day and resets to today', async ({ page }) => {
  // "Today" is the server's studio date (Asia/Kolkata), so the test works relative to it.
  await page.goto('/dashboard');
  await page.getByRole('banner').getByRole('button', { name: 'Today' }).click();
  const today = (await page.getByTestId('d-day').textContent())!;
  await page.getByRole('banner').getByRole('button', { name: 'Next day' }).click();
  await expect(page.getByTestId('d-day')).not.toHaveText(today);
  await page.getByRole('banner').getByRole('button', { name: 'Previous day' }).click();
  await expect(page.getByTestId('d-day')).toHaveText(today);
  await page.getByRole('banner').getByRole('button', { name: 'Previous day' }).click();
  await expect(page.getByTestId('d-day')).not.toHaveText(today);
  await page.getByRole('banner').getByRole('button', { name: 'Today' }).click();
  await expect(page.getByTestId('d-day')).toHaveText(today);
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
