import type { Page } from '@playwright/test';
import { expect, test as it } from './fixtures';
import { solveByDragging, waitForLevel } from './helpers';

interface Sent {
  name: string;
  data?: Record<string, unknown>;
}

/**
 * Swaps the counting kit for one that keeps on the page what the game hands it, instead of sending it anywhere. The
 * service worker is kept out, so every load asks for the kit again and gets this one.
 */
async function keepSent(page: Page) {
  await page.route('**/gauge.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.sent = [];
window.gauge = {
  track: (name, data) => window.sent.push({ name, data }),
  view: (path) => window.sent.push({ name: 'view', data: { path } }),
};`,
    }),
  );
}

const sent = (page: Page): Promise<Sent[]> => page.evaluate(() => (window as unknown as { sent: Sent[] }).sent);
const first = async (page: Page, name: string) => (await sent(page)).find((e) => e.name === name)?.data;

/** The keyboard opens the grown-ups' settings at once (a finger has to hold the button) */
async function openParents(page: Page) {
  await page.click('#audioBtn');
  await page.focus('#parentsBtn');
  await page.keyboard.press('Enter');
  await expect(page.locator('#modal[data-kind="parents"]')).toBeVisible();
}

it.use({ serviceWorkers: 'block' });

it.describe('anonymous play statistics', () => {
  it('records the game opening, each screen, and a stop cleared with how it went', async ({ page }) => {
    await keepSent(page);
    await page.goto('/');
    await page.click('.zone [data-zone="0"]');
    const lv = await waitForLevel(page);
    await solveByDragging(page, lv);
    await expect(page.locator('#modal[data-kind="win"]')).toBeVisible();

    expect(await first(page, 'app_open')).toEqual({ age: 'little', installed: false });
    expect((await sent(page)).filter((e) => e.name === 'view').map((e) => e.data?.path)).toEqual(['/map', '/play']);
    expect(await first(page, 'run_start')).toEqual({ zone: 'naha', times: 0 });
    expect(await first(page, 'stop_start')).toMatchObject({ zone: 'naha', stop: 1, age: 'little', blocks: lv.inv.length });
    // The first stop's demonstration is free, so no hint shell has been spent
    const clear = await first(page, 'stop_clear');
    expect(clear).toMatchObject({ zone: 'naha', stop: 1, age: 'little', took: '0-30s', hints: 0, undos: 0, resets: 0, rerolls: 0 });
    expect(clear?.moves).toBeGreaterThanOrEqual(lv.inv.length);
  });

  it('records leaving a stop for the map in the middle of it', async ({ page }) => {
    await keepSent(page);
    await page.goto('/');
    await page.click('.zone [data-zone="0"]');
    await waitForLevel(page);
    await page.click('#toHome');
    expect(await first(page, 'stop_leave')).toMatchObject({ zone: 'naha', stop: 1, moves: 0 });
  });

  it('sends nothing more once a grown-up turns the statistics off, also after the game is opened again', async ({ page }) => {
    await keepSent(page);
    await page.goto('/');
    await openParents(page);
    const toggle = page.locator('#statsSwitch');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(await page.evaluate(() => localStorage.getItem('umami.disabled'))).toBe('1');

    await page.reload();
    await page.click('.zone [data-zone="0"]');
    await waitForLevel(page);
    expect(await sent(page)).toEqual([]);
    await openParents(page);
    await expect(page.locator('#statsSwitch')).toHaveAttribute('aria-checked', 'false');
  });

  it('sends nothing from a browser that asks not to be tracked, and tells grown-ups why', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }));
    await keepSent(page);
    await page.goto('/');
    await openParents(page);
    await expect(page.locator('#statsBlocked')).toBeVisible();
    await expect(page.locator('#statsSwitch')).toHaveCount(0);
    expect(await sent(page)).toEqual([]);
  });

  it('names a click on the support link as the studio’s shared support event, not as a link out', async ({ page }) => {
    await page.goto('/');
    await openParents(page);
    await expect(page.locator('#modal #supportLink')).toHaveAttribute('data-umami-event', 'support');
  });
});
