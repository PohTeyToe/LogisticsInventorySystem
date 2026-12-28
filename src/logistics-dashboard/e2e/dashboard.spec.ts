import { test, expect, type Locator } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })

async function pull(el: Locator, dy: number, during?: () => Promise<void>) {
  const page = el.page()
  await expect(el).toBeVisible()
  const box = (await el.boundingBox())!
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + dy, { steps: 10 })
  await during?.()
  await page.mouse.up()
}

test('the hand takes over the spill at today’s count, then Undo survives reload', async ({ page }) => {
  test.setTimeout(45_000)
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/') && !['GET', 'OPTIONS'].includes(req.method())) writes.push(req.url())
  })
  await page.goto('/')
  const dock = page.getByRole('region', { name: 'Loading dock' })
  const labels = dock.getByRole('button', { name: /^Label rolls,/ })
  const undo = dock.getByRole('button', { name: 'Undo' })
  await expect(dock.locator('[data-stack]')).toHaveCount(32)
  await expect(dock).toContainText('What if $850 extra.', { timeout: 20_000 })
  expect(writes).toEqual([])
  await pull(labels, 50, async () => {
    await expect(dock).toContainText('5 low. Order 4.')
    await expect(labels).toHaveAttribute('data-low', '')
    await expect(dock.getByRole('slider', { name: 'Label rolls reorder line' })).toBeVisible()
    expect(writes).toEqual([])
  })
  await expect(undo).toBeVisible()
  await expect(labels).toHaveAccessibleName(/^Label rolls, 7 on hand/)
  expect(writes).toHaveLength(1)
  await page.reload()
  await expect(labels).toHaveAccessibleName(/^Label rolls, 7 on hand/)
  await undo.click()
  await expect(labels).toHaveAccessibleName(/^Label rolls, 12 on hand/)
  await expect(labels).not.toHaveAttribute('data-low')
  await expect(dock).toContainText('4 low. Order 3.')
})

test('a line changes the answer as it moves, and a ticket explains the switches', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const dock = page.getByRole('region', { name: 'Loading dock' })
  const wire = dock.getByRole('slider', { name: 'Copper wire reorder line' })
  await pull(wire, 60, async () => {
    await expect(dock).toContainText('3 low. Order 2.')
  })
  await dock.getByRole('button', { name: 'Undo' }).click()
  await expect(wire).toHaveAttribute('aria-valuenow', '12')
  await dock.getByRole('button', { name: /^Power switches,/ }).click()
  const ticket = page.getByRole('dialog', { name: 'Power switches' })
  await expect(ticket).toContainText('+40 → 47')
  await expect(ticket).toContainText('−44 → 3')
  await expect(ticket).toContainText('Order 27 for $510.30')
  await page.keyboard.press('Escape')
  await expect(ticket).toBeHidden()
  await dock.getByRole('slider', { name: 'Two weeks of stock' }).press('Home')
  await expect(dock.getByRole('button', { name: /^Rubber seals,/ })).toHaveAccessibleName(/not counted yet/)
})

test('the menu and all products fit a short screen and a narrow phone', async ({ page }) => {
  await page.goto('/')
  const dock = page.getByRole('region', { name: 'Loading dock' })
  await expect(dock.locator('[data-stack]')).toHaveCount(32)
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [1280, 600],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height })
    await expect
      .poll(() =>
        dock.locator('[data-stack]').evaluateAll((els) =>
          els.every((el) => {
            const b = el.getBoundingClientRect()
            return (
              b.x >= -1 &&
              b.right <= innerWidth + 1 &&
              b.y >= 0 &&
              b.bottom <= innerHeight + 1 &&
              document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === el
            )
          }),
        ),
      )
      .toBe(true)
  }
  await dock.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Reports' }).click()
  await expect(page).toHaveURL(/\/reports$/)
})

test('a busy week does not hide the previous week on the ticket', async ({ page }) => {
  await page.route('**/api/stockmovement?limit=*', async (route) => {
    const limit = Number(new URL(route.request().url()).searchParams.get('limit'))
    const response = await route.fetch()
    const rows = await response.json()
    const recent = Array.from({ length: 50 }, (_, i) => ({
      ...rows[0],
      id: i + 100000,
      itemSKU: 'NEW-ITEM',
      timestamp: new Date().toISOString(),
    }))
    await route.fulfill({ response, json: recent.concat(rows).slice(0, limit) })
  })
  await page.goto('/')
  await page.getByRole('button', { name: /^Power switches,/ }).click()
  const ticket = page.getByRole('dialog', { name: 'Power switches' })
  await expect(ticket).toContainText('+40 → 47')
  await expect(ticket).toContainText('−44 → 3')
})
