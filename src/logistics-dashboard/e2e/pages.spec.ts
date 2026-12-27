import { test, expect } from '@playwright/test';

const PAGES = ['/', '/inventory', '/stock-movements', '/purchase-orders', '/suppliers', '/warehouses', '/reports', '/analytics', '/categories', '/import', '/audit-log', '/settings', '/nowhere'];
// In development, React starts every effect twice, so the first live connection is dropped at once.
const TWICE = /connection was stopped during negotiation/;
const VIEWS = [
  { name: 'desktop', width: 1440, height: 900, theme: 'light' },
  { name: 'phone', width: 390, height: 844, theme: 'light' },
  { name: 'dark', width: 1440, height: 900, theme: 'dark' },
];

// Pictures of all of them are in the test results, to look through after a change of the styles.
for (const { name, width, height, theme } of VIEWS) {
  test(`every page opens without an error: ${name}`, async ({ page }, info) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => { if (message.type() === 'error' && !TWICE.test(message.text())) errors.push(message.text()); });
    await page.addInitScript((value) => localStorage.setItem('logistics-theme', value), theme);
    await page.setViewportSize({ width, height });

    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.locator('main')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.waitForTimeout(path === '/' || path === '/warehouses' ? 2_500 : 1_200); // Stacks land, and charts draw themselves.
      await page.screenshot({ path: info.outputPath(`${name}${path === '/' ? '-dashboard' : path.replace('/', '-')}.png`), fullPage: true });
    }
    expect(errors).toEqual([]);
  });
}
