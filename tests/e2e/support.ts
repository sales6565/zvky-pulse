import { expect, type Page } from '@playwright/test';

export const ADMIN = { email: 'first.admin@example.test', name: 'First Admin' };

/**
 * Signs in through the real flow: Pulse → /api/auth/login → mock identity provider form → callback.
 * The mock is a development/test-only stand-in for Google; the server verifies its ID token exactly as Google's.
 */
export async function signIn(
  page: Page,
  who: { email: string; name?: string; hd?: string; verified?: boolean; tamper?: string },
  path = '/dashboard',
) {
  await page.goto(path);
  // The login screen, or the "session ended" screen when the browser still holds a dead session cookie.
  await page.getByTestId('google-signin').click();
  await expect(page.getByRole('heading', { name: 'Choose a test identity' })).toBeVisible();
  await page.getByLabel('E-mail', { exact: true }).fill(who.email);
  await page.getByLabel('Display name').fill(who.name ?? 'Test Person');
  await page.getByLabel(/Workspace domain claim/).fill(who.hd ?? who.email.split('@')[1]!);
  if (who.verified === false) await page.getByLabel('E-mail verified').uncheck();
  if (who.tamper) await page.getByLabel(/Response/).selectOption(who.tamper);
  await page.getByRole('button', { name: 'Continue' }).click();
}

/** Console errors and CSP violations fail the test (registered per page). */
export function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // 401/403 (access tests), 409 (confirmation needed / stale) and 422 (refused input) are expected API
    // outcomes that the UI handles, not page errors.
    if (m.type() === 'error' && !/status of (40[139]|422)/.test(m.text())) errors.push(m.text());
  });
  return errors;
}
