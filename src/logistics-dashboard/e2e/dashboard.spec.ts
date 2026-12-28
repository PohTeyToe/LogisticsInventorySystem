import { test, expect, type Page } from '@playwright/test';

test.describe('Dashboard Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: /in stock, reorder at/ }).first()).toBeAttached({ timeout: 15_000 });
  });

  test('starts still, with one stack that shows where to begin', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Keep every stack out of the yellow.' })).toBeVisible();
    await expect(page.locator('[data-stack]')).toHaveCount(32);
    await expect(page.getByRole('slider')).toHaveCount(1);
    await expect(page.getByRole('region', { name: 'Chosen product' })).toHaveCount(0);
    await expect(page.locator('main').getByText('Recent Stock Movements')).toBeVisible();
    const running = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
    expect(await running()).toBe(0);
  });

  test('the reorder label stays inside the yellow on short screens', async ({ page }) => {
    const floor = page.getByRole('group', { name: /^Stock floor/ });
    for (const [width, height] of [[1200, 720], [1366, 650], [1280, 600], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => {
        const label = (await page.getByText('Reorder level', { exact: true }).boundingBox())!;
        const ground = (await floor.locator('[class*="ground"]').boundingBox())!;
        return ground.y - (label.y + label.height);
      }, { message: `${width} x ${height}` }).toBeGreaterThanOrEqual(0);
    }
  });

  /** Pulls with the mouse, by this many pixels. */
  async function pull(page: Page, name: RegExp, pixels: number) {
    const box = (await page.getByRole('button', { name }).boundingBox())!;
    await page.mouse.move(box.x + 18, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 18, box.y + 40 + pixels, { steps: 10 });
    await page.mouse.up();
  }

  test('goes from a pull into the yellow to the delivery, one step at a time', async ({ page }) => {
    const stack = page.getByRole('button', { name: /^Shipping Label Roll/ });
    const card = page.getByRole('region', { name: 'Chosen product' });
    await pull(page, /^Shipping Label Roll/, 70);
    await expect(card.getByText(/^Took \d+\./)).toBeVisible();
    await expect(stack).toHaveAccessibleName(/needs reordering/);
    await card.getByRole('button', { name: /^Order \d+ more$/ }).click();
    await expect(stack).toHaveAccessibleName(/on order/);
    for (const step of ['Approve the order', 'Mark as shipped', 'Receive the delivery']) await card.getByRole('button', { name: step }).click();
    await expect(card.getByText(/^\d+ delivered\.$/)).toBeVisible();
    await expect(stack).toHaveAccessibleName(/16 in stock, reorder at 8$/);
  });

  test('pulls a stack up to order, and cancels the order', async ({ page }) => {
    const stack = page.getByRole('button', { name: /^Fiberglass Cloth/ });
    await expect(stack).not.toHaveAccessibleName(/on order/);
    await pull(page, /^Fiberglass Cloth/, -120);
    await expect(page.getByText(/^Ordered \d+\./)).toBeVisible();
    await expect(stack).toHaveAccessibleName(/on order/);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(stack).not.toHaveAccessibleName(/on order/);
    await page.goto('/purchase-orders?status=Cancelled');
    await expect(page.getByText(/Fiberglass Cloth/).first()).toBeVisible();
  });

  test('works with the keys alone, and saves nothing without Enter', async ({ page }) => {
    const focused = page.locator(':focus');
    const stack = page.getByRole('button', { name: /^Fire Extinguisher/ });
    await stack.focus();
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    await expect(stack).toHaveAccessibleName(/14 in stock/);
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(1_200);
    await expect(stack).toHaveAccessibleName(/14 in stock/);
    await page.keyboard.press('Enter');
    await expect(stack).toHaveAccessibleName(/5 in stock/);
    const order = page.getByRole('button', { name: /^Order \d+ more$/ });
    await order.focus();
    await page.keyboard.press('Enter');
    for (const step of ['Approve the order', 'Mark as shipped', 'Receive the delivery']) {
      await expect(focused).toHaveText(step);
      await page.keyboard.press('Enter');
    }
    await expect(focused).toHaveText(/^Fire Extinguisher/); // Another Enter does nothing here.
    await expect(stack).toHaveAccessibleName(/12 in stock/);
  });
});

test.describe('The floor under a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  // In the yellow, so it stands on the first screen.
  const NAME = /^Copper Wire Spool/;
  const saves: string[] = [];

  test.beforeEach(async ({ page }) => {
    saves.length = 0;
    page.on('request', (request) => { if (request.method() !== 'GET' && request.url().includes('/api/')) saves.push(`${request.method()} ${new URL(request.url()).pathname}`); });
    await page.goto('/');
    await expect(page.getByRole('button', { name: NAME })).toBeAttached({ timeout: 15_000 });
    await page.waitForTimeout(1500); // The stacks land first.
  });

  /** A real finger: the browser decides what it scrolls. */
  async function finger(page: Page, from: { x: number; y: number }, x: number, y: number, { ms = 300, rest = 0 } = {}) {
    const touch = await page.context().newCDPSession(page);
    const at = (part: number) => [{ x: from.x + x * part, y: from.y + y * part }];
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    await page.waitForTimeout(rest);
    for (let i = 1; i <= 12; i++) { await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 12) }); await page.waitForTimeout(ms / 12); }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(700);
  }
  const onStack = async (page: Page) => { const box = (await page.getByRole('button', { name: NAME }).boundingBox())!; return { x: box.x + 28, y: box.y + 30 }; };
  const scrolled = (page: Page) => page.evaluate(() => ({ page: window.scrollY, floor: document.querySelector('[class*="scroller"]')!.scrollLeft }));

  for (const [how, options] of [['at once', { ms: 180 }], ['slowly', { ms: 800 }], ['after a rest', { ms: 300, rest: 600 }]] as const) {
    test(`a thumb on a stack that scrolls ${how} scrolls the page and saves nothing`, async ({ page }) => {
      await finger(page, await onStack(page), 0, -200, options);
      const { page: down } = await scrolled(page);
      expect(down).toBeGreaterThan(100);
      await finger(page, { x: 200, y: 300 }, 0, 160, options);
      expect((await scrolled(page)).page).toBeLessThan(down);
      expect(saves).toEqual([]);
    });
  }

  test('a thumb that goes sideways moves the floor and saves nothing', async ({ page }) => {
    await finger(page, await onStack(page), -140, 8);
    expect((await scrolled(page)).floor).toBeGreaterThan(80);
    expect(saves).toEqual([]);
  });

  test('a tap chooses a stack, and its grip pulls it', async ({ page }) => {
    const at = await onStack(page);
    await page.touchscreen.tap(at.x, at.y);
    const grip = page.getByRole('slider', { name: /Copper Wire Spool/ });
    await expect(grip).toBeVisible();
    const box = (await grip.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    const before = Number(await grip.getAttribute('aria-valuenow'));
    await finger(page, { x: box.x + 28, y: box.y + 24 }, 2, 60, { ms: 500 });
    await expect(page.getByText(/^Took \d+\./)).toBeVisible();
    expect(Number(await grip.getAttribute('aria-valuenow'))).toBeLessThan(before);
    expect((await scrolled(page)).page).toBe(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(async () => Number(await grip.getAttribute('aria-valuenow'))).toBe(before);
    expect(saves).toHaveLength(2);
  });
});
