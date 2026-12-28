import { test, expect, type Page } from '@playwright/test';

/** The run through the last days has tests of its own. */
const played = (page: Page) => page.addInitScript(() => sessionStorage.setItem('logistics-floor-played', 'yes'));

test.describe('The run through the last days', () => {
  const floor = (page: Page) => page.evaluate(() => [...document.querySelectorAll('[data-stack]')].filter((stack) => !stack.querySelector('button')!.getAttribute('aria-label')!.includes(`: ${stack.querySelector('[data-count]')!.textContent} in stock`)).length);

  test('plays once by itself, saves nothing, and ends on today', async ({ page }) => {
    const writes: string[] = [];
    page.on('request', (request) => { if (request.url().includes('/api/') && !['GET', 'OPTIONS'].includes(request.method())) writes.push(request.url()); });
    await page.goto('/');
    await expect(page.getByText('How stock ran low.')).toBeVisible({ timeout: 15_000 });
    expect(await floor(page)).toBeGreaterThan(0); // Not today yet.
    await expect(page.locator('[data-crane]')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: 15_000 });
    expect(await floor(page)).toBe(0);
    expect(writes).toEqual([]);
    await page.getByRole('link', { name: 'Suppliers' }).first().click();
    await page.getByRole('link', { name: 'Dashboard' }).first().click();
    await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
    expect(await floor(page)).toBe(0);
  });

  test('gives way to a hand, which pulls from what is really there', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('How stock ran low.')).toBeVisible({ timeout: 15_000 });
    const stack = page.getByRole('button', { name: /^Neoprene Gasket/ });
    const before = Number(/: (\d+) in stock/.exec((await stack.getAttribute('aria-label'))!)![1]);
    // By its top, which was higher then than it is today.
    const goods = (await page.locator('[data-stack]', { has: stack }).locator('svg[class*="goods"]').boundingBox())!;
    await page.mouse.move(goods.x + 18, goods.y + 8);
    await page.mouse.down();
    await page.mouse.move(goods.x + 18, goods.y + 68, { steps: 10 });
    await page.mouse.up();
    const took = Number(/\d+/.exec((await page.getByText(/^Took \d+\./).textContent())!)![0]);
    await expect(stack).toHaveAccessibleName(new RegExp(`: ${before - took} in stock`));
    expect(await floor(page)).toBe(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(stack).toHaveAccessibleName(new RegExp(`: ${before} in stock`));
  });
});

/** Pulls with the mouse, by this many pixels. */
async function pull(page: Page, name: RegExp, pixels: number) {
  const box = (await page.getByRole('button', { name }).boundingBox())!;
  await page.mouse.move(box.x + 18, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 18, box.y + 40 + pixels, { steps: 10 });
  await page.mouse.up();
}

test.describe('Dashboard Page', () => {
  test.beforeEach(async ({ page }) => {
    await played(page);
    await page.goto('/');
    await expect(page.getByRole('button', { name: /in stock, reorder at/ }).first()).toBeAttached({ timeout: 15_000 });
  });

  test('stands still, with one stack that shows where to begin', async ({ page }) => {
    await expect(page.getByRole('heading', { name: '4 of 32 products are running low.' })).toBeVisible();
    await expect(page.locator('[data-stack]')).toHaveCount(32);
    // The grip is on the scarcest one, which stands first.
    await expect(page.getByRole('slider')).toHaveCount(1);
    await expect(page.getByRole('slider')).toHaveAccessibleName('Units of Neoprene Gasket Sheet');
    await expect(page.getByRole('region', { name: 'Chosen product' })).toHaveCount(0);
    await expect(page.locator('main').getByText('Recent Stock Movements')).toBeVisible();
    const running = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
    expect(await running()).toBe(0);
  });

  test('the reorder label stands in the yellow with nothing on it, and every stack fits with its grip, or runs out at the top of a phone', async ({ page }) => {
    for (const [width, height] of [[1200, 720], [1366, 650], [1280, 600], [1440, 900], [390, 844], [320, 568], [768, 1024]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.evaluate(() => {
        const box = (e: Element) => e.getBoundingClientRect();
        const floor = document.querySelector('[role="group"][aria-label^="Stock floor"]')!;
        const label = box([...floor.querySelectorAll('div')].find((e) => e.textContent === 'Reorder level' && !e.childElementCount)!);
        const goods = [...floor.querySelectorAll('[data-stack] svg[class*="goods"]')].map(box);
        const wrong = [];
        if (box(floor.querySelector('[class*="ground"]')!).top < label.bottom || box(floor.querySelector('[class*="zone"]')!).top > label.top) wrong.push('label outside the yellow');
        if (goods.some((g) => g.left < label.right && g.right > label.left)) wrong.push('stack on the label');
        if (innerWidth >= 720) { if (Math.min(...goods.map((g) => g.top)) - 46 < box(floor).top) wrong.push('tallest stack cut off'); }
        else {
          const stacks = [...floor.querySelectorAll('[data-stack]')].map(box);
          const edge = stacks.find((s) => s.left < innerWidth && s.right > innerWidth);
          if (!edge || Math.abs(innerWidth - edge.left - edge.width / 2) > 3) wrong.push('the next stack is not half there');
          const share = box(floor.querySelector('[class*="zone"]')!).height / (box(floor.querySelector('[class*="ground"]')!).top - box(floor).top);
          if (Math.abs(share - 0.28) > 0.02) wrong.push(`the yellow takes ${share.toFixed(2)}`);
          if (box(floor.querySelector('[role="slider"]')!).top < box(floor).top) wrong.push('grip cut off');
        }
        return wrong;
      }), { message: `${width} x ${height}` }).toEqual([]);
    }
  });

  test('orders a low stack, receives it, and it is out of the yellow', async ({ page }) => {
    const stack = page.getByRole('button', { name: /^Neoprene Gasket/ });
    const card = page.getByRole('region', { name: 'Chosen product' });
    await pull(page, /^Neoprene Gasket/, -110);
    await expect(card.getByText(/^Ordered \d+\./)).toBeVisible();
    await expect(page.locator('[data-stack] [class*="ordered"]')).toHaveCount(1);
    await card.getByRole('button', { name: 'Bring it in' }).click();
    await expect(page.locator('[data-crane]')).toHaveCount(1);
    await expect(card.getByText(/^\d+ delivered\.$/)).toBeVisible();
    await expect(page.locator('[data-stack] [class*="ordered"]')).toHaveCount(0);
    await expect(stack).not.toHaveAccessibleName(/needs reordering|on order/);
  });

  test('puts units back once when the answer to Undo is lost', async ({ page }) => {
    const stack = page.getByRole('button', { name: /^First Aid Kit/ });
    await pull(page, /^First Aid Kit/, 60);
    await expect(page.getByText(/^Took \d+\./)).toBeVisible();
    const numbers: string[] = [];
    await page.route('**/api/stockmovement/*/reverse', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      numbers.push(route.request().postDataJSON().requestId);
      if (numbers.length > 1) return route.continue();
      await route.fetch(); // The server does it,
      await route.abort(); // and nobody hears of it.
    });
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
    await expect(stack).toHaveAccessibleName(/: 7 in stock/);
    await page.reload();
    await expect(stack).toHaveAccessibleName(/: 7 in stock/, { timeout: 15_000 });
    expect(numbers).toHaveLength(2);
    expect(numbers[0]).toBe(numbers[1]);
  });

  test('two tabs that take from the same stack never undo for each other', async ({ page, context }) => {
    const NAME = /^Hard Hat/;
    const stock = async (tab: Page) => Number(/: (\d+) in stock/.exec((await tab.getByRole('button', { name: NAME }).getAttribute('aria-label'))!)![1]);
    const other = await context.newPage();
    await played(other);
    await other.goto('/');
    await expect(other.getByRole('button', { name: NAME })).toBeAttached({ timeout: 15_000 });
    const before = await stock(page);

    // The first request of this tab never arrives. Before it is sent again, the other tab takes the same number.
    let broken = false;
    await page.route('**/api/stockmovement', async (route) => {
      if (route.request().method() !== 'POST' || broken) return route.continue();
      broken = true;
      await pull(other, NAME, 40);
      await expect(other.getByText(/^Took \d+\./)).toBeVisible();
      await route.abort();
    });
    await pull(page, NAME, 40);
    await expect(page.getByRole('alert')).toContainText('so nothing was saved');
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
    const left = await stock(other);
    expect(left).toBeLessThan(before);
    await expect.poll(() => stock(page)).toBe(left);
    await other.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => stock(other)).toBe(before);
    await other.reload();
    await expect.poll(() => stock(other).catch(() => 0), { timeout: 15_000 }).toBe(before);
    await other.close();
  });

  test('the card hides no stack in a low window', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    for (const name of [/^Copper Wire/, /^First Aid/, /^Wooden Pallet/, /^M8 Hex Nut/]) {
      await page.getByRole('button', { name }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('region', { name: 'Chosen product' })).toBeVisible();
      const hidden = await page.evaluate(() => {
        const card = document.querySelector('[aria-label="Chosen product"]')!.getBoundingClientRect();
        return [...document.querySelectorAll('[data-stack] svg[class*="goods"]')].map((e) => e.getBoundingClientRect())
          .filter((g) => g.left < card.right - 3 && g.right > card.left + 3 && g.top < card.bottom && g.bottom - card.bottom < 24).length;
      });
      expect(hidden, String(name)).toBe(0);
    }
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
    const order = page.getByRole('button', { name: /^Order \d+ to reach \d+$/ });
    await order.focus();
    await page.keyboard.press('Enter');
    await expect(focused).toHaveText('Bring it in');
    await expect(focused).toHaveAttribute('aria-disabled', 'false');
    await page.keyboard.press('Enter');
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
    await played(page);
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

  test('plays again from the first stack on, also when the floor was moved far away', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => { document.querySelector('[class*="scroller"]')!.scrollLeft = 860; });
    await page.getByRole('button', { name: 'Play again' }).tap();
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    expect((await scrolled(page)).floor).toBe(0);
    await expect(page.locator('[data-crane]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Skip' }).tap();
    await expect(page.getByRole('heading', { name: /running low/ })).toBeVisible();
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
