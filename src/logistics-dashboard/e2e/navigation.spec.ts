import { test, expect } from '@playwright/test';

const links = [
  { label: 'Dashboard', path: '/', heading: 'Operations Dashboard' },
  { label: 'Items', path: '/inventory', heading: 'Inventory Items' },
  { label: 'Stock Movements', path: '/stock-movements', heading: 'Stock Movements' },
  { label: 'Purchase Orders', path: '/purchase-orders', heading: 'Purchase Orders' },
  { label: 'Suppliers', path: '/suppliers', heading: 'Suppliers' },
  { label: 'Warehouses', path: '/warehouses', heading: 'Warehouses' },
  { label: 'Reports', path: '/reports', heading: 'Reports', more: true },
  { label: 'Analytics', path: '/analytics', heading: 'Analytics', more: true },
  { label: 'Categories', path: '/categories', heading: 'Categories', more: true },
  { label: 'CSV Import', path: '/import', heading: 'CSV Import', more: true },
  { label: 'Audit Log', path: '/audit-log', heading: 'Audit Log', more: true },
  { label: 'Settings', path: '/settings', heading: 'Settings', more: true },
];

test.describe('Navigation', () => {
  test('all links in the bar and under More lead to their pages', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Site navigation' });
    for (const link of links) {
      if (link.more) await nav.getByText('More', { exact: true }).click();
      await nav.getByRole('link', { name: link.label }).click();
      await page.waitForURL(`**${link.path}`, { timeout: 10_000 });
      await expect(page.getByRole('heading', { name: link.heading, exact: true, level: 1 })).toBeAttached();
      await expect(page.getByRole('button', { name: /^Notifications/ })).toBeVisible();
      await expect(page.locator('main')).toBeVisible();
    }
  });

  test('on a phone the menu has every page', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Open menu' }).click();
    const menu = page.getByRole('dialog', { name: 'Menu' });
    for (const { label } of links) await expect(menu.getByRole('link', { name: label })).toBeVisible();
    await menu.getByRole('link', { name: 'Suppliers' }).click();
    await expect(page.getByRole('heading', { name: 'Suppliers', level: 1 })).toBeVisible();
  });

  test('unknown routes show not-found page', async ({ page }) => {
    await page.goto('/nonexistent-route');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('link', { name: 'Back to Dashboard' }).click();
    await expect(page.getByRole('heading', { name: '4 of 32 products are running low.' })).toBeVisible({ timeout: 20_000 }); // After the story.
  });

  test('the sign-in pages fit on a phone', async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, storageState: { cookies: [], origins: [] } });
    for (const [path, button] of [['/login', 'Sign in'], ['/register', 'Create account']]) {
      await page.goto(path);
      const box = (await page.getByRole('button', { name: button, exact: true }).boundingBox())!;
      expect(box.x + box.width, path).toBeLessThanOrEqual(390);
    }
    await page.close();
  });

  test('the menu does not run into the controls beside it at any width', async ({ page }) => {
    await page.goto('/');
    const more = page.locator('summary', { hasText: 'More' });
    const controls = page.getByRole('button', { name: 'Settings' }).locator('..');
    for (const width of [1025, 1100, 1180, 1181, 1240, 1280, 1360, 1361, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      const [menu, bar] = [(await more.boundingBox())!, (await controls.boundingBox())!];
      expect(bar.x - (menu.x + menu.width), `${width} wide`).toBeGreaterThanOrEqual(12);
    }
  });

  test('the audit log says on a phone what was done', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/audit-log');
    const action = page.locator('tbody').getByText('Create', { exact: true }).first();
    await expect(action).toBeVisible({ timeout: 15_000 });
    const box = (await action.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  });

  test('no page is wider than a phone', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const { path } of links) {
      await page.goto(path);
      await expect(page.locator('main')).toBeVisible();
      await page.waitForTimeout(400);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
    }
  });
});
