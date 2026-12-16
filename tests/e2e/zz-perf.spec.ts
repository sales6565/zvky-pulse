import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, signIn } from './support';

// Phase 4 performance measurement. Runs only when PHASE4_PERF_OUT is set (path of a JSON result file), normally
// against a larger synthetic database (e.g. 140 people: npm run db:seed -- --reset --people 140).
const OUT = process.env.PHASE4_PERF_OUT;
const DAY = '2027-03-10';

test.skip(!OUT, 'set PHASE4_PERF_OUT to measure Phase 4 performance');

async function timed(page: Page, go: () => Promise<unknown>, ready: () => Promise<unknown>, runs = 5) {
  const ms: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = Date.now();
    await go();
    await ready();
    ms.push(Date.now() - t0);
  }
  ms.sort((a, b) => a - b);
  return { median: ms[Math.floor(ms.length / 2)]!, max: ms[ms.length - 1]!, runs: ms.length };
}

test('phase 4 performance', async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, ADMIN);
  await page.getByLabel('Choose date').fill(DAY);
  await expect(page.getByTestId('dash-cards')).toBeVisible();
  const api = await page.evaluate(async () => {
    const ms: number[] = [];
    let bytes = 0,
      people = 0,
      ranges = 0;
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      const r = await fetch('/api/state');
      const txt = await r.text();
      ms.push(performance.now() - t0);
      bytes = txt.length;
      const j = JSON.parse(txt) as { resources: unknown[]; alloc: Record<string, unknown[]> };
      people = j.resources.length;
      ranges = Object.values(j.alloc).reduce((s, x) => s + x.length, 0);
    }
    ms.sort((a, b) => a - b);
    return { medianMs: Math.round(ms[5]!), maxMs: Math.round(ms[9]!), bytes, people, ranges };
  });
  const people = api.people;
  const res: Record<string, unknown> = { people, apiState: api };
  res.dashboard = await timed(
    page,
    () => page.goto('/dashboard'),
    () => expect(page.getByTestId('studio-graph')).toBeVisible(),
  );
  res.bookingsDay = await timed(
    page,
    () => page.goto('/bookings?v=day'),
    () => expect(page.getByTestId('bk-day')).toBeVisible(),
  );
  res.bookingsTimeline = await timed(
    page,
    () => page.goto('/bookings?v=timeline'),
    () => expect(page.locator('[data-testid="bk-timeline"] .tlx-row').nth(people - 10)).toBeAttached(),
  );
  res.bookings6w = await timed(
    page,
    () => page.goto('/bookings?v=6w'),
    () => expect(page.getByTestId('bk-6w')).toBeVisible(),
  );
  res.studioLoad = await timed(
    page,
    () => page.goto('/load'),
    () => expect(page.getByTestId('owner-load')).toBeVisible(),
  );
  res.idleAnalysis = await timed(
    page,
    () => page.goto('/reports'),
    () => expect(page.getByTestId('idle-chart').first()).toBeVisible(),
  );
  // Changing the working date on the timeline (no reload: the matrix is reused).
  await page.goto('/bookings?v=timeline');
  await expect(page.getByTestId('bk-timeline')).toBeVisible();
  const day = page.getByTestId('d-day');
  let before = '';
  res.timelineNextDay = await timed(
    page,
    async () => {
      before = (await day.textContent()) ?? '';
      await page.getByRole('banner').getByRole('button', { name: 'Next day' }).click();
    },
    () => expect(day).not.toHaveText(before),
    10,
  );
  res.heapMB = await page.evaluate(() =>
    Math.round(
      ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1e6,
    ),
  );
  fs.writeFileSync(OUT!, JSON.stringify(res, null, 2));
});
