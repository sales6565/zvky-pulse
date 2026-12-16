import { expect, test } from '@playwright/test';
import { ADMIN, signIn } from './support';

// Documentation screenshots for the phase report. Runs only when SCREENSHOT_DIR is set.
const DIR = process.env.SCREENSHOT_DIR;
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });

test('phase 2 screenshots', async ({ page, browser }) => {
  test.skip(!DIR, 'set SCREENSHOT_DIR to capture documentation screenshots');
  await page.goto('/login');
  await expect(page.getByTestId('login')).toBeVisible();
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${DIR}/login.png` });
  await page.goto('/access-denied?reason=not_approved');
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${DIR}/access-denied.png` });

  await signIn(page, ADMIN);
  await expect(page.getByTestId('dashboard')).toBeVisible();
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

// Phase 3 screens (resource master, projects and clients, allocation). Runs only when PHASE3_SCREENSHOT_DIR is set.
const DIR3 = process.env.PHASE3_SCREENSHOT_DIR;
test.describe('phase 3', () => {
  test.skip(!DIR3, 'set PHASE3_SCREENSHOT_DIR to capture Phase 3 screenshots');
  test('phase 3 screenshots', async ({ page, browser }) => {
    const shot = async (name: string) => {
      await page.waitForTimeout(450);
      await page.screenshot({ path: `${DIR3}/${name}.png` });
    };
    await signIn(page, ADMIN, '/resources');
    await page.getByLabel('Choose date').fill('2027-03-10');
    await expect(page.getByTestId('resources-table')).toBeVisible();
    await shot('resources');
    await page.getByTestId('resources-table').locator('tbody tr').nth(2).click();
    await expect(page.getByTestId('resource-bookings')).toBeVisible();
    await shot('resource-profile');
    await page.getByRole('button', { name: 'Allocate' }).click();
    const alloc = page.getByRole('dialog', { name: 'Allocate resources' });
    await alloc.getByLabel('Project').selectOption({ index: 3 });
    await shot('allocate');
    await alloc.getByRole('button', { name: 'Check & allocate' }).click();
    await expect(alloc.getByRole('alert', { name: 'Confirm booking changes' })).toBeVisible();
    await alloc.getByRole('alert', { name: 'Confirm booking changes' }).scrollIntoViewIfNeeded();
    await shot('booking-conflict');
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'Projects' }).first().click();
    await expect(page.getByTestId('projects-table')).toBeVisible();
    await shot('projects');
    await page.getByRole('tab', { name: 'Clients' }).click();
    await shot('clients');
    await page.getByRole('tab', { name: 'Projects' }).click();
    await page.getByTestId('projects-table').locator('tbody tr').nth(2).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot('project');
    await page.goto('/projects');
    await page.getByRole('button', { name: 'New client' }).click();
    await page.getByLabel('Colour picker').fill('#d24a3a');
    await shot('client-reserved-colour');
    await page.keyboard.press('Escape');
    await page.goto('/lists');
    await expect(page.getByTestId('list-software')).toBeVisible();
    await shot('skills-and-levels');
    const tablet = await browser.newPage({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2 });
    await signIn(tablet, ADMIN, '/resources');
    await tablet.getByLabel('Choose date').fill('2027-03-10');
    await expect(tablet.getByTestId('resources-table')).toBeVisible();
    await tablet.waitForTimeout(450);
    await tablet.screenshot({ path: `${DIR3}/resources-tablet.png` });
    await tablet.close();
  });
});

// Phase 4 planning screens (desktop light + dark, tablet light + dark). Runs only when PHASE4_SCREENSHOT_DIR is set.
const DIR4 = process.env.PHASE4_SCREENSHOT_DIR;
test.describe('phase 4', () => {
  test.skip(!DIR4, 'set PHASE4_SCREENSHOT_DIR to capture Phase 4 screenshots');
  test('phase 4 screenshots', async ({ page, browser }) => {
    test.setTimeout(240_000);
    const shot = async (p: typeof page, name: string) => {
      await p.waitForTimeout(500);
      await p.screenshot({ path: `${DIR4}/${name}.png` });
    };
    const DAY = '2027-03-10';
    const tour = async (p: typeof page, sfx: string, full: boolean) => {
      await p.goto('/dashboard');
      await p.getByLabel('Choose date').fill(DAY);
      await expect(p.getByTestId('studio-graph')).toBeVisible();
      await shot(p, `dashboard${sfx}`);
      await p.goto('/bookings?v=timeline');
      await expect(p.getByTestId('bk-timeline')).toBeVisible();
      await shot(p, `bookings-timeline${sfx}`);
      await p.goto('/load');
      await expect(p.getByTestId('owner-load')).toBeVisible();
      await shot(p, `load-producers${sfx}`);
      await p.goto('/reports');
      await expect(p.getByTestId('idle-analysis')).toBeVisible();
      await shot(p, `idle-analysis${sfx}`);
      await p.goto('/leave');
      await expect(p.getByTestId('leave-board')).toBeVisible();
      await shot(p, `leave-board${sfx}`);
      if (!full) return;
      for (const [v, id] of [
        ['day', 'bk-day'],
        ['week', 'bk-cal'],
        ['month', 'bk-cal'],
        ['6w', 'bk-6w'],
      ] as const) {
        await p.goto(`/bookings?v=${v}`);
        await expect(p.getByTestId(id)).toBeVisible();
        await shot(p, `bookings-${v}${sfx}`);
      }
      await p.goto('/bookings?v=timeline');
      await p.locator('[data-testid="bk-timeline"] .tlx-bar[style*="background"]').first().click();
      await expect(p.getByTestId('cell-pop')).toBeVisible();
      await shot(p, `day-popover${sfx}`);
      await p.getByTestId('cell-pop').getByRole('button', { name: 'Training' }).click();
      await expect(p.getByRole('alert', { name: 'Confirm booking changes' })).toBeVisible();
      await shot(p, `set-day-status-confirm${sfx}`);
      await p.keyboard.press('Escape');
      await p.goto('/load');
      await p.getByRole('tab', { name: 'Artists' }).click();
      await expect(p.getByTestId('crew-load')).toBeVisible();
      await shot(p, `load-artists${sfx}`);
      await p.goto('/leave');
      await p.getByRole('tab', { name: 'National holidays' }).click();
      await expect(p.getByTestId('holidays')).toBeVisible();
      await shot(p, `holidays${sfx}`);
      await p.goto('/projects');
      await p.getByTestId('projects-table').locator('tbody tr').first().click();
      await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
      await shot(p, `project-timeline${sfx}`);
      await p.goto('/bookings?v=day&s=booked');
      await p.getByTestId('bk-day').locator('tbody tr').first().click();
      const href = await p
        .getByTestId('cell-pop')
        .getByRole('heading', { level: 3 })
        .getByRole('link')
        .getAttribute('href');
      await p.goto(href!);
      await expect(p.getByTestId('resource-timeline')).toBeVisible();
      await shot(p, `resource-timeline${sfx}`);
      await p.getByLabel('Global search').fill('Synthetic');
      await expect(p.getByRole('listbox', { name: 'Search results' })).toBeVisible();
      await shot(p, `global-search${sfx}`);
    };
    await signIn(page, ADMIN);
    await expect(page.getByTestId('dashboard')).toBeVisible();
    await tour(page, '', true);
    const dark = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: 'dark',
    });
    await signIn(dark, ADMIN);
    await expect(dark.getByTestId('dashboard')).toBeVisible();
    // No data-theme means "follow the OS", which is dark in this browser; a saved "light" is switched over.
    if ((await dark.locator('html').getAttribute('data-theme')) === 'light')
      await dark.getByRole('button', { name: 'Toggle dark mode' }).click();
    await expect(dark.locator('html')).not.toHaveAttribute('data-theme', 'light');
    await tour(dark, '-dark', false);
    await dark.getByRole('button', { name: 'Toggle dark mode' }).click(); // leave the saved preference light
    await expect(dark.locator('html')).toHaveAttribute('data-theme', 'light');
    await dark.close();
    const tablet = await browser.newPage({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2 });
    await signIn(tablet, ADMIN);
    await tour(tablet, '-tablet', false);
    await tablet.getByRole('button', { name: 'Toggle dark mode' }).click();
    await tablet.goto('/dashboard');
    await expect(tablet.getByTestId('studio-graph')).toBeVisible();
    await shot(tablet, 'dashboard-tablet-dark');
    await tablet.goto('/bookings?v=timeline');
    await expect(tablet.getByTestId('bk-timeline')).toBeVisible();
    await shot(tablet, 'bookings-timeline-tablet-dark');
    await tablet.getByRole('button', { name: 'Toggle dark mode' }).click();
    await tablet.close();
  });
});
