import { test, expect } from '@playwright/test';

test.describe('Dashboard Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: /in stock, reorder at/ }).first()).toBeAttached({ timeout: 15_000 });
  });

  test('shows the floor and the figures below it', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Keep every stack out of the yellow.' })).toBeVisible();
    await expect(page.locator('[data-stack]')).toHaveCount(32);
    for (const title of ['Low Stock Actions', 'Total Items', 'Recent Stock Movements', 'Purchase Order Pipeline', 'Inventory Value by Category', 'What Is Where']) {
      await expect(page.locator('main').getByText(title).first()).toBeVisible();
    }
  });

  test('takes stock into the yellow, orders it and receives it', async ({ page }) => {
    const label = page.getByRole('region', { name: 'Chosen product' });
    await page.getByRole('button', { name: /^Shipping Label Roll/ }).focus();
    await page.keyboard.press('Enter');
    await label.getByRole('button', { name: /down to the yellow/ }).click();
    const stack = page.getByRole('button', { name: /^Shipping Label Roll/ });
    await expect(stack).toHaveAccessibleName(/8 in stock, reorder at 8, needs reordering/);

    await label.getByRole('button', { name: 'Order 8' }).click();
    await expect(stack).toHaveAccessibleName(/8 on order/);
    await label.getByRole('button', { name: 'Approve the order' }).click();
    await label.getByRole('button', { name: 'Mark as shipped' }).click();
    await label.getByRole('button', { name: 'Receive the delivery' }).click();
    await expect(stack).toHaveAccessibleName(/16 in stock, reorder at 8$/);
  });

  test('pulls a stack down by its handle', async ({ page }) => {
    await page.getByRole('button', { name: /^First Aid Kit/ }).focus();
    await page.keyboard.press('Enter');
    const handle = page.getByRole('slider', { name: /First Aid Kit/ });
    await page.waitForTimeout(1500); // The stacks land first.
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + 26, box.y + 16);
    await page.mouse.down();
    await page.mouse.move(box.x + 26, box.y + 90, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => Number(await handle.getAttribute('aria-valuenow'))).toBeLessThan(7);
  });
});
