import { test, expect } from '@playwright/test';

test.describe('Warehouses Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/warehouses');
    await page.getByRole('radio', { name: 'Cold Storage Unit' }).check({ force: true });
    await expect(page.getByRole('heading', { name: 'Inside Cold Storage Unit' })).toBeVisible();
    await expect(page.locator('[data-stack]').first()).toBeVisible({ timeout: 15_000 });
  });

  test('moves a stack with the form, and back again', async ({ page }) => {
    await page.getByRole('button', { name: /^Neoprene Gasket Sheet/ }).focus();
    await page.keyboard.press('Enter');
    const form = page.getByRole('form', { name: 'Move the chosen product' });
    await form.getByRole('combobox').selectOption({ label: await form.getByRole('option', { name: /^Hazmat Bay/ }).innerText() });
    await form.getByRole('button', { name: 'Move' }).click();
    await expect(page.getByText('moved to Hazmat Bay')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Neoprene Gasket Sheet/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Move it back' }).click();
    await expect(page.getByRole('button', { name: /^Neoprene Gasket Sheet/ })).toHaveCount(1);
  });

  test('moves a stack by dragging it to another building', async ({ page }) => {
    await page.waitForTimeout(1500); // The stacks land first.
    const respirators = page.getByRole('button', { name: /^N95 Respirator/ });
    await respirators.scrollIntoViewIfNeeded();
    const stack = (await respirators.boundingBox())!;
    await page.mouse.move(stack.x + stack.width / 2, stack.y + stack.height / 2);
    await page.mouse.down();
    await page.mouse.move(stack.x + 60, stack.y - 40, { steps: 5 });
    const bay = (await page.locator('body > div:not(#root) [data-bay]', { hasText: 'Overflow Storage B' }).boundingBox())!;
    await page.mouse.move(bay.x + bay.width / 2, bay.y + bay.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByText('moved to Overflow Storage B')).toBeVisible();
    await page.getByRole('button', { name: 'Move it back' }).click();
    await expect(page.getByText('moved to Cold Storage Unit')).toBeVisible();
  });
});
