import { expect, test } from '@playwright/test'

test.describe('Private guest stock', () => {
  test.skip(process.env.VITE_DEMO !== 'true', 'Only the public site has guests')
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } })
  test('a take made while the server sleeps reaches the new guest copy once', async ({ page }) => {
    let sleeping = true
    const posts: unknown[] = []
    await page.route('**/api/health', (route) => (sleeping ? route.abort() : route.continue()))
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/stockmovement')) posts.push(r.postDataJSON())
    })
    await page.goto('/')
    const label = page.getByRole('button', { name: /^Label rolls,/ })
    await label.press('ArrowDown')
    await expect(label).toHaveAccessibleName(/11 on hand/)
    await label.press('ArrowDown')
    await expect(label).toHaveAccessibleName(/10 on hand/)
    expect(posts).toHaveLength(0)
    sleeping = false
    await expect(page.getByText('Recent Stock Movements')).toBeVisible({ timeout: 15_000 })
    await expect
      .poll(() => posts)
      .toEqual([
        expect.objectContaining({
          quantity: 1,
          type: 'OUT',
          expectedStock: 12,
          requestId: expect.any(String),
        }),
        expect.objectContaining({
          quantity: 1,
          type: 'OUT',
          expectedStock: 11,
          requestId: expect.any(String),
        }),
      ])
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible()
    await page.reload()
    await expect(page.getByText('Recent Stock Movements')).toBeVisible()
    await expect(label).toHaveAccessibleName(/10 on hand/)
    expect(posts).toHaveLength(2)
  })

  test('a card opened while the server wakes stays open in the new guest copy', async ({ page }) => {
    let sleeping = true
    await page.route('**/api/health', (route) => (sleeping ? route.abort() : route.continue()))
    await page.goto('/')
    const card = page.getByRole('dialog', { name: 'Power switches' })
    await page.getByRole('button', { name: /^Power switches,/ }).press('Enter')
    await expect(card).toBeVisible()
    sleeping = false
    await expect(page.getByText('Recent Stock Movements')).toBeAttached({ timeout: 15_000 })
    await expect(card).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(card).toBeHidden()
    await page.getByRole('link', { name: 'All movements' }).click()
    await expect(card).toBeHidden()
    await page.goBack()
    await expect(page.getByText('Recent Stock Movements')).toBeAttached()
    await expect(card).toBeHidden()
  })

  test('start in the browser, receive, send only what is missing and undo after reload', async ({ page }) => {
    test.setTimeout(75_000)
    let awake = false
    await page.route(/:\d+\/api\//, (r) => (awake ? r.fulfill({ status: 200, body: '{}' }) : r.abort()))
    await page.route(/:\d+\/hubs\//, (r) => r.abort())
    await page.goto('/')
    await expect(page.locator('[data-stack]')).toHaveCount(32)
    await page.getByRole('button', { name: 'Start now in this browser' }).click({ timeout: 12000 })
    await expect(page.getByText('Recent Stock Movements')).toBeVisible()
    const dock = page.getByRole('region', { name: 'Loading dock' })
    await dock.getByRole('button', { name: /^Pull it down.*25 Masks/ }).press('ArrowDown')
    await expect(dock).toContainText('3 low. Order 3.')
    const orders = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem('logistics-sample-copy')!).orders)
    await expect
      .poll(async () => (await orders()).find((o: { id: number }) => o.id === 35).status)
      .toBe('Delivered')
    await dock.getByRole('button', { name: /^Send order/ }).click()
    await expect(dock).toContainText('3 low. Covered.')
    await expect.poll(async () => (await orders()).at(-1).items.length).toBe(3)
    await page.reload()
    await expect(page.getByText('Recent Stock Movements')).toBeVisible()
    await dock.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await orders()).at(-1).status).toBe('Cancelled')
    await expect(dock).toContainText('3 low. Order 3.')
    await page.goto('/import')
    await expect(page.getByRole('note')).toContainText('need the live server')
    awake = true
    await expect(page.getByRole('button', { name: 'Go to the live server' })).toBeVisible({ timeout: 25000 })
  })
})

test.describe('Opening a guest copy during a round', () => {
  test.skip(process.env.VITE_DEMO !== 'true', 'Only the public site has guests')
  test.use({ storageState: { cookies: [], origins: [] } })
  test('the server waking up does not restart the film', async ({ page }) => {
    test.setTimeout(45000)
    let ready!: () => void
    const waiting = new Promise<void>((resolve) => {
      ready = resolve
    })
    await page.route('**/api/health', async (route) => {
      await waiting
      await route.continue()
    })
    await page.goto('/')
    const dock = page.getByRole('region', { name: 'Loading dock' })
    await expect(dock).toContainText('What if Order all 4?', { timeout: 18000 })
    ready()
    await expect(page.getByText('Recent Stock Movements')).toBeVisible({ timeout: 15000 })
    await expect(dock).not.toContainText('4 low. Order 3.')
    await expect(dock).toContainText('What if $850 extra.', { timeout: 10000 })
  })
})

test.describe('When the server replaces an expired guest', () => {
  test.skip(process.env.VITE_DEMO !== 'true', 'Only the public site has guests')
  test.use({ storageState: { cookies: [], origins: [] } })
  test('transfers only the new tab’s wake-up changes to the replacement copy', async ({ page, context }) => {
    test.setTimeout(50000)
    await page.goto('/')
    await expect(page.getByText('Recent Stock Movements')).toBeVisible()
    const tab = await context.newPage()
    await page.close()
    await tab.emulateMedia({ reducedMotion: 'reduce' })
    let release!: () => void
    const wake = new Promise<void>((r) => {
      release = r
    })
    // StrictMode can start two wake-up probes. Neither can succeed on the expired visit.
    let replaced = false
    await tab.route('**/api/category', async (route) => {
      if (replaced) return route.continue()
      await wake
      await route.fulfill({ status: 401, json: {} })
    })
    tab.on('response', (response) => {
      if (response.url().endsWith('/api/auth/guest') && response.ok()) replaced = true
    })
    const orders: number[] = []
    tab.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith('/api/purchaseorder'))
        orders.push(req.postDataJSON().items.length)
    })
    await tab.goto('/')
    const copper = tab.locator('[data-id="line:CPR-WRE-002"]')
    await copper.press('ArrowDown')
    await tab.locator('[data-id=send]').click()
    await expect(copper).toHaveAttribute('aria-valuenow', '11')
    expect(orders).toHaveLength(0)
    release()
    await expect(tab.getByText('Recent Stock Movements')).toBeVisible({ timeout: 18000 })
    await expect(tab.locator('[data-id=send]')).toHaveAccessibleName('All covered')
    expect(replaced).toBe(true)
    await tab.reload()
    await expect(tab.getByText('Recent Stock Movements')).toBeVisible()
    await expect(copper).toHaveAttribute('aria-valuenow', '11')
    await expect(tab.locator('[data-id=send]')).toHaveAccessibleName('All covered')
    expect(orders).toEqual([3])
    await tab.close()
  })
})
