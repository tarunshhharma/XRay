import type { Detail, Log } from '../src/log'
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
  const ids: string[] = []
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
  await expect(page.getByText('Verify 1, then retry 3')).toBeVisible({
    timeout: 55000,
  })
  await page.getByText(/2 distinct order IDs/).click()
  await expect(page.getByText('ORD-A × 2')).toBeVisible()
  await page.getByText('ORD-A × 2').click()
  await expect(page.locator('.entry')).toHaveCount(2)
  const history = async (): Promise<Detail[]> =>
    Promise.all(
      ids.map(async (id) =>
        (await request.get('/dashboard/events/' + id)).json(),
      ),
    )
  const failures = async () =>
    ((await (await request.get('/dashboard/events')).json()) as Log).failures
  const oldest = (await failures())[0].id
  await test.step('500 aborts after one immediate attempt and leaves the rest dead', async () => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.getByRole('button', { name: 'Verify 1, then retry 3' }).click()
    await expect(page.locator('.incident [role=alert]')).toContainText(
      'HTTP 500. No other deliveries queued.',
    )
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    for (const { routes, id } of await history()) {
      const [orders, analytics] = routes
      expect(orders.status).toBe('dead')
      expect(orders.attempts).toHaveLength(orders.id === oldest ? 5 : 4)
      if (orders.id === oldest) {
        expect(orders.attempts[0]).toMatchObject({
          canary: true,
          http_status: 500,
        })
        expect(JSON.parse(orders.attempts[0].response_excerpt!).event_id).toBe(
          id,
        )
      }
      expect(analytics.attempts).toHaveLength(1)
    }
  })
  await configure('healthy')
  await page.locator('.entry').first().focus()
  await page.keyboard.press('r')
  await expect(page.getByText('Verify 1, then retry 2')).toBeVisible()
  await expect(page.getByText(/1 of 1 delivered/)).toBeVisible()
  await test.step('only the probe runs until 2xx, then the two remaining deliveries drain', async () => {
    const next = (await failures())[0].id
    await configure('slow')
    await page.getByRole('button', { name: 'Verify 1, then retry 2' }).click()
    await expect(
      page.getByRole('button', { name: 'Verifying oldest…' }),
    ).toBeDisabled()
    await expect
      .poll(async () =>
        (await history())
          .filter((e) => e.routes[0].status === 'processing')
          .map((e) => e.routes[0].id),
      )
      .toEqual([next])
    expect(await failures()).toHaveLength(2)
    await expect(page.getByText(/3 of 3 delivered/)).toBeVisible({
      timeout: 15000,
    })
    await expect(page.locator('.incident')).toHaveCount(0)
    await configure('healthy')
    for (const { routes } of await history()) {
      const [orders, analytics] = routes
      expect(orders.attempts).toHaveLength(orders.id === oldest ? 6 : 5)
      expect(orders.attempts[0]).toMatchObject({
        canary: orders.id === next,
        http_status: 200,
      })
      expect(analytics.attempts).toHaveLength(1)
    }
  })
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
