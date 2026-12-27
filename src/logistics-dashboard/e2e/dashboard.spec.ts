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

  test('the reorder label stays inside the yellow on short screens', async ({ page }) => {
    const floor = page.getByRole('group', { name: /^Stock floor/ });
    for (const [width, height] of [[1200, 720], [1366, 650], [1280, 600], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => {
        const label = (await floor.getByText('Reorder level', { exact: true }).boundingBox())!;
        const ground = (await floor.locator('[class*="ground"]').boundingBox())!;
        return ground.y - (label.y + label.height);
      }, { message: `${width} x ${height}` }).toBeGreaterThanOrEqual(0);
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

  test('goes from taking units to the delivery with the keys alone', async ({ page }) => {
    const focused = page.locator(':focus');
    const label = page.getByRole('region', { name: 'Chosen product' });
    await page.getByRole('button', { name: /^Fire Extinguisher/ }).focus();
    await page.keyboard.press('Enter');
    const before = Number(await page.getByRole('slider', { name: /Fire Extinguisher/ }).getAttribute('aria-valuenow'));
    await label.getByRole('button', { name: /down to the yellow/ }).focus();
    await page.keyboard.press('Enter');
    for (const step of [/^Order \d+$/, 'Approve the order', 'Mark as shipped', 'Receive the delivery']) {
      await expect(focused).toHaveText(step);
      await expect(focused).not.toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Enter');
    }
    await expect(focused).toContainText('delivered');
    await expect(focused).toHaveText(/^Fire Extinguisher/, { timeout: 10_000 }); // The slip goes, and another Enter does nothing.
    expect(Number(await page.getByRole('slider', { name: /Fire Extinguisher/ }).getAttribute('aria-valuenow'))).toBe(12);
    expect(before).toBeGreaterThan(6);
  });
});

test('Enter that stays down orders, and does not run the order through', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^7-inch LCD/ }).focus({ timeout: 15_000 });
  await page.keyboard.press('Enter');
  const label = page.getByRole('region', { name: 'Chosen product' });
  await page.route('**/api/purchaseorder**', async (route) => { await new Promise((done) => setTimeout(done, 300)); await route.continue(); });
  await label.getByRole('button', { name: /down to the yellow/ }).click();
  await expect(page.locator(':focus')).toHaveText(/^Order \d+$/);
  await expect(page.locator(':focus')).not.toHaveAttribute('aria-disabled', 'true');
  const hold = async (key: string, ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end;) { await page.keyboard.down(key); await page.waitForTimeout(33); }
    await page.keyboard.up(key);
  };
  await hold('Enter', 1_500);
  await expect(page.locator(':focus')).toHaveText('Approve the order');
  await hold('Space', 1_500);
  await expect(page.locator(':focus')).toHaveText('Mark as shipped');
  await page.waitForTimeout(700);
  await expect(label.getByText('Approved')).toHaveAttribute('aria-current', 'step');
});

test.describe('The floor under a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a swipe over the handle scrolls, and a finger that rests on it first pulls', async ({ page }) => {
    await page.goto('/');
    const handle = page.getByRole('slider');
    await expect(handle).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1500); // The stacks land first.
    const units = async () => Number(await handle.getAttribute('aria-valuenow'));
    const before = await units();
    const touch = await page.context().newCDPSession(page);
    const move = async (rest: number, by: number) => {
      const box = (await handle.boundingBox())!;
      const at = (y: number) => [{ x: box.x + 26, y: box.y + 18 + y }];
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
      await page.waitForTimeout(rest);
      for (let i = 1; i <= 10; i++) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at((by * i) / 10) });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };

    await move(0, -220);
    await expect(page.getByText(/hold the black handle/)).toBeVisible();
    await page.waitForTimeout(900);
    expect(await units()).toBe(before);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(50);

    await page.evaluate(() => window.scrollTo(0, 0));
    await move(220, 60); // A thumb that rests a moment before it scrolls.
    await page.waitForTimeout(900);
    expect(await units()).toBe(before);

    await page.evaluate(() => window.scrollTo(0, 0));
    await move(600, 40);
    await expect.poll(units).toBeLessThan(before);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(units).toBe(before);
  });
});
