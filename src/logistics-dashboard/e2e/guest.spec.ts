import { test, expect } from '@playwright/test';

// The page as the public site serves it, but without any server behind it. Run with VITE_DEMO=true.
test.describe('Without the server', () => {
  test.skip(process.env.VITE_DEMO !== 'true', 'Only the public site has guests');
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the floor stands ready while the server sleeps, and the visitor can start in the browser', async ({ page }) => {
    test.setTimeout(90_000);
    let awake = false;
    await page.route(/:\d+\/api\//, (route) => (awake ? route.fulfill({ status: 200, body: '{}' }) : route.abort()));
    await page.route(/:\d+\/hubs\//, (route) => route.abort());
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Waking up the demo server' })).toBeVisible();
    await expect(page.locator('[data-stack]').first()).toBeAttached();

    await page.getByRole('button', { name: 'Start now in this browser' }).click({ timeout: 10_000 });
    await expect(page.getByText('Sample data.')).toBeVisible();
    await expect(page.getByRole('heading', { name: '4 of 32 products are running low.' })).toBeVisible({ timeout: 20_000 }); // After the story.
    await page.getByRole('button', { name: /^Shipping Label Roll/ }).focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByText('5 stacks of 32')).toBeVisible();
    // The page shows it at once. Wait until it is saved too.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('logistics-sample-copy')?.includes('Taken from the stack'))).toBe(true);
    await page.reload();
    await expect(page.getByText('5 stacks of 32')).toBeVisible();

    await page.goto('/import');
    await expect(page.getByRole('note')).toContainText('need the live server');
    awake = true;
    await expect(page.getByRole('button', { name: /live server is ready/ })).toBeVisible({ timeout: 25_000 });
  });
});
