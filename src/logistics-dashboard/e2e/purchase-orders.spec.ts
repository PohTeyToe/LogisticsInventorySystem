import { test, expect } from '@playwright/test';

test.describe('Purchase Orders Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/purchase-orders');
    await expect(page.getByRole('row', { name: /PO-/ }).first()).toBeVisible({ timeout: 15_000 });
  });

  test('hangs the orders on the rail, each with its goods', async ({ page }) => {
    await expect(page.getByRole('table', { name: 'Purchase orders' })).toBeVisible();
    expect(await page.getByRole('row', { name: /PO-/ }).count()).toBeGreaterThanOrEqual(6);
    await expect(page.getByRole('row', { name: /SafeGuard/ })).toContainText('N95 Respirator 20-Pack');
  });

  test('the status buttons narrow the rail to one stop', async ({ page }) => {
    await page.getByRole('button', { name: 'Shipped', exact: true }).click();
    await expect(page).toHaveURL(/status=Shipped/);
    await expect(page.getByRole('row', { name: /PO-/ })).toHaveCount(1);
  });

  test('an order moves on with its button and by dragging it', async ({ page }) => {
    const order = page.getByRole('row', { name: /PackRight.*Corrugated Box/ });
    await order.getByRole('button', { name: 'Approve' }).click();
    await expect(order.getByRole('button', { name: 'Ship' })).toBeEnabled({ timeout: 10_000 });
    // The first move over a stop only announces the drag. The second one is what the stop answers.
    await order.hover({ position: { x: 20, y: 40 } });
    await page.mouse.down();
    const shipped = page.getByRole('rowgroup').nth(3);
    await shipped.hover({ position: { x: 60, y: 30 } });
    await shipped.hover({ position: { x: 70, y: 40 } });
    await page.mouse.up();
    await expect(order.getByRole('button', { name: 'Deliver' })).toBeVisible({ timeout: 10_000 });
  });

  test('create PO button opens the form', async ({ page }) => {
    await page.getByRole('button', { name: 'Create PO' }).click();
    const form = page.getByRole('dialog', { name: 'Create Purchase Order' });
    await expect(form.getByLabel('Supplier')).toBeVisible();
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(form).toBeHidden();
  });

  test('opens an order', async ({ page }) => {
    await page.getByRole('link', { name: /^PO-/ }).first().click();
    await expect(page.getByRole('heading', { name: 'What it brings' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'What it brings' })).toBeHidden();
  });
});
