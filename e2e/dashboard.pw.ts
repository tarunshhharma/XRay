import { test, expect } from '@playwright/test'
test('event log, keyboard, impact, single and bulk recovery after exhaustion', async ({
  page,
  request,
}) => {
  test.setTimeout(100000)
  const configure = async (mode: string) =>
    expect(
      (
        await request.put('/mock/settings', {
          data: { endpoint: '/mock/orders', mode },
        })
      ).ok(),
    ).toBeTruthy()
  await page.goto('/')
  await expect(page.getByText('Waiting for the first event')).toBeVisible()
  await configure('down')
  const ids = []
  for (const order_id of ['ORD-A', 'ORD-A', 'ORD-B', null]) {
    const r = await request.post('/ingest/stripe', {
      data: { type: 'payment_intent.succeeded', order_id },
    })
    ids.push((await r.json()).event_id)
  }
  await expect(page.locator('.entry')).toHaveCount(4)
  await page.keyboard.press('j')
  await expect(page.locator('.entry').first()).toBeFocused()
  await page.keyboard.press('j')
  await expect(page.locator('.entry').nth(1)).toBeFocused()
  await page.keyboard.press('k')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(ids[3], { exact: true })).toBeVisible()
  await expect(dialog.getByText(/HTTP 500/).first()).toBeVisible()
  await dialog
    .locator('summary')
    .filter({ hasText: 'HTTP 500' })
    .first()
    .click()
  await expect(dialog.getByText(/"received":false/).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('/')
  const search = page.getByRole('searchbox')
  await expect(search).toBeFocused()
  await search.fill('ORD-A')
  await expect(page.locator('.entry')).toHaveCount(2)
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(page.getByText('Retry 4 to Orders')).toBeVisible({
    timeout: 55000,
  })
  await page.getByText(/2 distinct order IDs/).click()
  await expect(page.getByText('ORD-A × 2')).toBeVisible()
  await page.getByText('ORD-A × 2').click()
  await expect(page.locator('.entry')).toHaveCount(2)
  await configure('healthy')
  await page.locator('.entry').first().focus()
  await page.keyboard.press('r')
  await expect(page.getByText('Retry 3 to Orders')).toBeVisible()
  await expect(page.getByText(/1 of 1 delivered/)).toBeVisible()
  await page.getByRole('button', { name: 'Retry 3 to Orders' }).click()
  await expect(page.getByText(/3 of 3 delivered/)).toBeVisible({
    timeout: 10000,
  })
  await expect(page.locator('.incident')).toHaveCount(0)
  for (const id of ids) {
    const { routes } = await (
      await request.get('/dashboard/events/' + id)
    ).json()
    expect(
      routes.map((r: { attempts: unknown[] }) => r.attempts.length),
    ).toEqual([5, 1])
  }
})
test('mobile shows long values and bounded payload preview without overflow', async ({
  page,
  request,
}) => {
  const receipt = await request.post('/ingest/github', {
    data: { type: 'x'.repeat(180), text: 'a'.repeat(100000) },
  })
  const { event_id } = await receipt.json()
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  await page.getByRole('searchbox').fill(event_id)
  await page.locator('.entry').first().click()
  await expect(page.getByText(/Preview limited/)).toBeVisible()
  expect(
    await page
      .getByRole('dialog')
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true)
  await page.getByLabel('Close details').click()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
})
