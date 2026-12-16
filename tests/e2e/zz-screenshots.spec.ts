import { expect, test } from '@playwright/test';
import { ADMIN, signIn } from './support';

// Documentation screenshots for the phase report. Runs only when SCREENSHOT_DIR is set.
const DIR = process.env.SCREENSHOT_DIR;
test.skip(!DIR, 'set SCREENSHOT_DIR to capture documentation screenshots');
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });

test('phase 2 screenshots', async ({ page, browser }) => {
  await page.goto('/login');
  await expect(page.getByTestId('login')).toBeVisible();
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${DIR}/login.png` });
  await page.goto('/access-denied?reason=not_approved');
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${DIR}/access-denied.png` });

  await signIn(page, ADMIN);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
  await page.getByTestId('profile-button').click();
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${DIR}/profile-menu.png` });
  await page.keyboard.press('Escape');

  // A lead with a project and a team, to show scopes.
  await page.goto('/admin/users');
  await page.getByTestId('invite-open').click();
  await page.getByTestId('invite-email').fill('lead.one@example.test');
  await page.getByTestId('invite-name').fill('Lead One');
  await page.getByTestId('invite-role').selectOption('lead');
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${DIR}/invite.png` });
  await page.getByTestId('invite-submit').click();
  await expect(page.getByTestId('user-name')).toHaveText('Lead One');
  await page.getByRole('tab', { name: 'Projects' }).click();
  await page.getByTestId('project-chips').getByRole('button').first().click();
  await page.getByTestId('projects-save').click();
  await page.getByRole('tab', { name: 'Teams' }).click();
  await page.getByTestId('team-chips').getByRole('button').first().click();
  await page.getByTestId('teams-save').click();
  await page.getByRole('tab', { name: 'Permissions' }).click();
  await page.getByLabel('Override booking conflicts setting').selectOption('grant');
  await page.getByTestId('perm-save').click();
  await expect(page.getByTestId('detail-msg')).toHaveText('Permissions saved.');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${DIR}/user-permissions.png` });
  await page.getByRole('tab', { name: 'Sessions & history' }).click();
  await expect(page.getByTestId('audit-table')).toBeVisible();
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${DIR}/user-history.png` });

  await page.goto('/admin/users');
  await expect(page.getByTestId('users-table')).toBeVisible();
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${DIR}/users.png` });
  await page.goto('/admin/audit');
  await expect(page.getByTestId('audit-table')).toBeVisible();
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${DIR}/audit.png` });

  const dark = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: 'dark',
  });
  const p2 = await dark.newPage();
  await signIn(p2, ADMIN, '/admin/users');
  await expect(p2.getByTestId('users-table')).toBeVisible();
  await p2.waitForTimeout(450);
  await p2.screenshot({ path: `${DIR}/users-dark.png` });
  await dark.close();

  const tablet = await browser.newContext({ viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2 });
  const p3 = await tablet.newPage();
  await signIn(p3, ADMIN, '/admin/users');
  await expect(p3.getByTestId('users-table')).toBeVisible();
  await p3.waitForTimeout(450);
  await p3.screenshot({ path: `${DIR}/users-tablet.png` });
  await tablet.close();
});
