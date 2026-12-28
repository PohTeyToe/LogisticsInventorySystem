import { test, expect, type Page, type Route } from '@playwright/test'

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 1440, height: 900 },
})
test.skip(process.env.VITE_DEMO !== 'true', 'Only the public site has guests')

function gate() {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  return { wait, release }
}

async function openCopy(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByText('Recent Stock Movements')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Copper wire,/ })).toBeVisible()
}
test('a second line change starts from the first confirmed level', async ({ page }) => {
  const delay = gate(),
    sent = gate()
  const saved: number[] = []
  await page.route('**/api/inventory/*', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    const response = await route.fetch()
    saved.push((await response.json()).reorderLevel)
    sent.release()
    await delay.wait
    await route.fulfill({ response })
  })
  await openCopy(page)
  const line = page.getByRole('slider', { name: 'Copper wire reorder line' })
  await line.press('ArrowDown')
  await sent.wait
  await line.press('ArrowDown')
  await expect(line).toHaveAttribute('aria-valuenow', '10')
  delay.release()
  await expect.poll(() => saved, { timeout: 8000 }).toEqual([11, 10])
  await page.reload()
  await expect(page.getByText('Recent Stock Movements')).toBeVisible()
  await expect(line).toHaveAttribute('aria-valuenow', '10')
})

async function delayTake(page: Page, conflict: boolean) {
  const pending = gate(),
    sent = gate()
  const orders: number[] = []
  await page.route('**/api/stockmovement', async (route: Route) => {
    if (route.request().method() !== 'POST') return route.continue()
    if (conflict) {
      const other = await route.fetch({
        postData: { ...route.request().postDataJSON(), requestId: crypto.randomUUID() },
      })
      expect(other.ok()).toBe(true)
    }
    const response = await route.fetch()
    expect(response.status() === 400).toBe(conflict)
    sent.release()
    await pending.wait
    await route.fulfill({ response })
  })
  await page.route('**/api/purchaseorder', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    const response = await route.fetch()
    expect(response.ok()).toBe(true)
    orders.push((await response.json()).items.length)
    await route.fulfill({ response })
  })
  await openCopy(page)
  await page.getByRole('button', { name: /^Label rolls,/ }).press('ArrowDown')
  await sent.wait
  await page.getByRole('button', { name: /^Send order/ }).click()
  return { pending, orders }
}

test('leaving for Purchase Orders finishes a queued order without revisiting the dock', async ({ page }) => {
  const { pending, orders } = await delayTake(page, false)
  const early = await page.getByRole('region', { name: 'Loading dock' }).textContent()
  await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Purchase Orders' }).click()
  await expect(page).toHaveURL(/purchase-orders$/)
  pending.release()
  await expect.poll(() => orders, { timeout: 8000 }).toEqual([3])
  expect(early).not.toContain('Covered.')
})

test('a refused take leaves the separate order queued and explains the refusal', async ({ page }) => {
  const { pending, orders } = await delayTake(page, true)
  pending.release()
  await expect.poll(() => orders, { timeout: 8000 }).toEqual([3])
  await expect(page.getByRole('region', { name: 'Loading dock' }).getByRole('alert')).toContainText(
    /Label rolls/i,
  )
})

test('a take and a limit edit on the same product use the confirmed count', async ({ page }) => {
  const pending = gate(),
    sent = gate()
  const expected: number[] = []
  await page.route('**/api/stockmovement', async (route) => {
    const response = await route.fetch()
    sent.release()
    await pending.wait
    await route.fulfill({ response })
  })
  await page.route('**/api/inventory/*', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    expected.push(route.request().postDataJSON().expectedQuantity)
    const response = await route.fetch()
    expect(response.ok()).toBe(true)
    await route.fulfill({ response })
  })
  await openCopy(page)
  await page.getByRole('button', { name: /^Copper wire,/ }).press('ArrowDown')
  await sent.wait
  await page.getByRole('slider', { name: 'Copper wire reorder line' }).press('ArrowDown')
  pending.release()
  await expect.poll(() => expected).toEqual([7])
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible()
})

test('a burst edits one limit once and Undo keeps a keyboard target', async ({ page }) => {
  const sent: number[] = []
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().includes('/api/inventory/'))
      sent.push(request.postDataJSON().reorderLevel)
  })
  await openCopy(page)
  const line = page.getByRole('slider', { name: 'Copper wire reorder line' })
  await line.focus()
  await line.evaluate(async (el) => {
    for (let n = 0; n < 110; n++) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, repeat: n > 0 }))
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  })
  await expect(line).toHaveAttribute('aria-valuenow', '122')
  const undo = page.getByRole('button', { name: 'Undo' })
  await expect(undo).toBeVisible()
  expect(sent).toEqual([122])
  await undo.press('Enter')
  await expect(line).toBeFocused()
  await expect(line).toHaveAttribute('aria-valuenow', '12')
})

test('a held arrow and a second fast pull cannot receive the next order', async ({ page }) => {
  const ids = new Set<string>()
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().includes('/api/purchaseorder/'))
      ids.add(request.url().split('/purchaseorder/')[1].split('/')[0])
  })
  await openCopy(page)
  const cargo = page.locator('[data-id="cargo"]')
  await cargo.focus()
  await page.keyboard.down('ArrowDown')
  await page.keyboard.down('ArrowDown')
  await page.keyboard.down('ArrowDown')
  await page.keyboard.up('ArrowDown')
  await cargo.press('ArrowDown')
  await expect(page.getByRole('button', { name: /^Masks,/ })).toHaveAccessibleName(/30 on hand/)
  await expect(page.getByRole('region', { name: 'Loading dock' }).getByRole('status')).toContainText('saved.')
  expect(ids.size).toEqual(1)
  await expect(cargo).toHaveAccessibleName(/500 Boxes/)
})

test('a confirmed take never flashes the old count or re-enables Send, even between frames', async ({
  page,
}) => {
  let orders = 0
  const snapshots: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/purchaseorder')) orders++
  })
  await openCopy(page)
  const send = page.locator('[data-id=send]')
  await expect(send).toHaveAccessibleName(
    /16 Copper wire.*18 Rubber seals.*27 Power switches.*Total \$1,934\.30/,
  )
  const watch = await page.evaluateHandle(() => {
    const stock = document.querySelector<HTMLButtonElement>('[data-id="item:LBL-SHP-024"]')!
    const send = document.querySelector<HTMLButtonElement>('[data-id="send"]')!
    const states: string[] = []
    const capture = () => {
      const name = stock.ariaLabel!.split(',')[1].trim() + ' ' + send.disabled
      if (name !== states.at(-1)) states.push(name)
    }
    const observer = new MutationObserver(capture)
    for (const element of [stock, send])
      observer.observe(element, { attributes: true, attributeFilter: ['aria-label', 'disabled'] })
    capture()
    return { states, observer }
  })
  await page.getByRole('button', { name: /^Label rolls,/ }).press('ArrowDown')
  const status = page.getByRole('region', { name: 'Loading dock' }).getByRole('status')
  await expect(status).toContainText('saved.')
  const area = (await send.boundingBox())!
  for (let j = 0; j < 5; j++) await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2)
  await expect(send).toHaveAccessibleName('All covered')
  await expect(status).toContainText('saved.')
  snapshots.push(
    ...(await watch.evaluate(({ states, observer }) => {
      observer.disconnect()
      return states
    })),
  )
  expect(snapshots).toEqual(['12 on hand false', '11 on hand false', '11 on hand true'])
  expect(orders).toBe(1)
})

test.describe('Confirming a long order by touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
  test('the opening tap cannot close the review or submit the order', async ({ page }) => {
    await openCopy(page)
    const requests: number[] = []
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith('/api/purchaseorder'))
        requests.push(req.postDataJSON().items.length)
    })
    await page.locator('[data-id="item:LBL-SHP-024"]').press('Shift+ArrowDown')
    await page.locator('[data-id="item:SAF-KIT-044"]').press('Shift+ArrowDown')
    const review = page.getByRole('button', { name: /^Review order for 5 products/ })
    const dialog = page.getByRole('dialog', { name: 'Review order' })
    await review.tap()
    await expect(dialog.locator('strong')).toHaveCount(5)
    await dialog.getByRole('button', { name: 'Close' }).tap()
    await expect(dialog).toHaveCount(0)
    expect(requests).toEqual([])
    await review.tap()
    await dialog.getByRole('button', { name: /^Send order for/ }).tap()
    await expect(page.locator('[data-id=send]')).toHaveAccessibleName('All covered')
    expect(requests).toEqual([5])
  })
})
