import { expect, test } from '@playwright/test';
import { ADMIN, signIn, watchConsole } from './support';

test.describe.configure({ mode: 'serial' });

test('signed-out visitors get the branded login screen', async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto('/');
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await expect(page.getByRole('heading', { name: 'Sign in to Pulse' })).toBeVisible();
  await expect(page.getByTestId('google-signin')).toHaveText(/Sign in with Google/);
  expect(errors).toEqual([]);
});

test('API refuses anonymous requests', async ({ request }) => {
  const res = await request.get('/api/me');
  expect(res.status()).toBe(401);
  expect((await request.get('/api/admin/users')).status()).toBe(401);
});

test('an unapproved account is refused before the first admin exists', async ({ page }) => {
  await signIn(page, { email: 'someone.else@example.test' });
  await expect(page).toHaveURL(/\/access-denied\?reason=not_approved/);
  await expect(page.getByRole('heading', { name: 'You don’t have access yet' })).toBeVisible();
});

test('first administrator bootstrap via configured email, then lands on the requested page', async ({
  page,
}) => {
  const errors = watchConsole(page);
  await signIn(page, ADMIN, '/reports');
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reports');
  await page.getByTestId('profile-button').click();
  await expect(page.getByTestId('profile-name')).toHaveText(ADMIN.name);
  await expect(page.getByTestId('profile-role')).toHaveText('Super Administrator');
  await expect(page.getByRole('menuitem', { name: 'Users & access' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Audit log' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('wrong Workspace domain is refused', async ({ page }) => {
  await signIn(page, { email: 'person@gmail.example', hd: '' });
  await expect(page).toHaveURL(/\/access-denied\?reason=domain/);
});

test('unverified email is refused', async ({ page }) => {
  await signIn(page, { email: ADMIN.email, verified: false });
  await expect(page).toHaveURL(/\/access-denied\?reason=unverified/);
});

test('a tampered ID token is refused', async ({ page }) => {
  await signIn(page, { ...ADMIN, tamper: 'signature' });
  await expect(page).toHaveURL(/\/access-denied\?reason=invalid_response/);
});

test('sign out ends the session', async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
  await page.getByTestId('profile-button').click();
  await page.getByTestId('signout').click();
  await expect(page.getByTestId('signed-out')).toBeVisible();
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
});
