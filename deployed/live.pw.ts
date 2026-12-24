import { test, expect, type APIRequestContext } from '@playwright/test'
import type { Detail } from '../src/log'
import type { Receiver, Result } from '../src/simulator'

const tag = 'DEMO-' + crypto.randomUUID().slice(0, 8)
async function receiver(
  request: APIRequestContext,
  mode: string,
  endpoint = '/mock/orders',
) {
  const res = await request.put('/mock/settings', { data: { endpoint, mode } })
  expect(res.status()).toBe(200)
  expect((await res.json()).mock_mode).toBe(mode)
}
async function details(
  request: APIRequestContext,
  id: string,
): Promise<Detail> {
  const response = await request.get('/dashboard/events/' + id)
  expect(response.status()).toBe(200)
  return response.json()
}

test('public demo, retries, slow response, replay and mobile inspection', async ({
  page,
  request,
}) => {
  const original: Receiver[] = await (
    await request.get('/mock/settings')
  ).json()
  expect(original).toHaveLength(2)
  const ingest = async (suffix: string) => {
    const r = await request.post('/ingest/stripe', {
      data: { type: 'payment_intent.succeeded', order_id: tag + suffix },
    })
    expect(r.status()).toBe(202)
    const receipt = await r.json()
    expect(receipt.delivery_count).toBe(2)
    return receipt.event_id as string
  }
  const states = async (id: string) =>
    (await details(request, id)).routes.map((r) => r.status)
  const wait = { intervals: [1000, 2000, 3000], timeout: 85000 }
  try {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Event log' })).toBeVisible()
    expect((await request.post('/ingest/unknown', { data: {} })).status()).toBe(
      404,
    )
    await receiver(request, 'healthy', '/mock/analytics')
    await receiver(request, 'down')
    const short = await ingest('-short')
    await expect
      .poll(() => states(short), wait)
      .toEqual(['retrying', 'delivered'])
    await receiver(request, 'healthy')
    await expect
      .poll(() => states(short), wait)
      .toEqual(['delivered', 'delivered'])
    const recovered = await details(request, short)
    expect(recovered.routes[0].attempts.at(-1)?.http_status).toBe(500)
    expect(recovered.routes[1].attempts).toHaveLength(1)
    await receiver(request, 'slow')
    const slow = await ingest('-slow')
    await expect
      .poll(() => states(slow), wait)
      .toEqual(['delivered', 'delivered'])
    const latency = (await details(request, slow)).routes[0].attempts[0]
      .latency_ms
    expect(latency).toBeGreaterThanOrEqual(3900)
    console.log('Automatic recovery and slow receiver verified', latency, 'ms')
    await receiver(request, 'down')
    const ids = await Promise.all(['-a', '-b', '-c'].map(ingest))
    await expect
      .poll(() => Promise.all(ids.map(states)), wait)
      .toEqual(ids.map(() => ['dead', 'delivered']))
    await receiver(request, 'healthy')
    await page.keyboard.press('/')
    await page.getByRole('searchbox').fill(ids[0])
    await expect(page.locator('.entry')).toHaveCount(1)
    await page.locator('.entry').first().click()
    await expect(page.getByRole('dialog').getByText(/HTTP 500/)).toHaveCount(4)
    await page.getByRole('button', { name: 'Retry Orders' }).click()
    await expect
      .poll(() => states(ids[0]), wait)
      .toEqual(['delivered', 'delivered'])
    await page.keyboard.press('Escape')
    const targets = await Promise.all(
      ids.slice(1).map(async (id) => {
        const { id: delivery, version } = (await details(request, id)).routes[0]
        return { id: delivery, version }
      }),
    )
    const replay = async () =>
      (await request.post('/dashboard/replay', { data: targets })).json()
    expect(await replay()).toHaveLength(2)
    expect(await replay()).toHaveLength(0)
    await expect
      .poll(() => Promise.all(ids.map(states)), wait)
      .toEqual(ids.map(() => ['delivered', 'delivered']))
    for (const id of ids) {
      const event = await details(request, id)
      expect(event.routes.map((r) => r.attempts.length)).toEqual([5, 1])
      for (const a of event.routes[0].attempts)
        expect(JSON.parse(a.response_excerpt!).event_id).toBe(id)
    }
    await page.setViewportSize({ width: 375, height: 812 })
    await page.locator('.entry').first().click()
    await expect(
      page.getByRole('dialog').getByText(tag + '-a', { exact: true }),
    ).toBeVisible()
    expect(
      await page
        .getByRole('dialog')
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)
    await page.keyboard.press('Escape')
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    console.log(
      'Single and bulk replay, duplicate suppression and phone layout verified',
    )
  } finally {
    for (const r of original) await receiver(request, r.mock_mode, r.endpoint)
  }
})

test('100 browser submissions and exactly 200 successful deliveries', async ({
  page,
  request,
}) => {
  await page.goto('/#simulator')
  await expect(
    page.getByRole('button', { name: 'Healthy 200', pressed: true }),
  ).toHaveCount(2)
  await page.getByLabel('Event source').selectOption('Shopify')
  await page.getByRole('button', { name: 'Send 100 events' }).click()
  await expect(page.getByText('100 of 100 accepted')).toBeVisible({
    timeout: 30000,
  })
  const summary = await page.locator('.summary').innerText()
  const elapsed = Number(summary.match(/(\d+) ms/)?.[1])
  console.log(summary)
  await page.getByText('Accepted event IDs (100)').click()
  const ids = (await page.locator('.results pre').innerText()).split('\n')
  expect(new Set(ids).size).toBe(100)
  // A closed dashboard must not stop scheduled work.
  await page.close()
  await expect
    .poll(
      async () => {
        const result: Result[] = await (
          await request.post('/mock/results', { data: ids })
        ).json()
        return result
          .filter((r) => r.status === 'delivered')
          .map((r) => [r.name, r.total, r.attempts])
      },
      { timeout: 210000, intervals: [5000, 10000] },
    )
    .toEqual([
      ['Orders', 100, 100],
      ['Analytics', 100, 100],
    ])
  console.log('200 deliveries reconciled with dashboard closed')
  expect(elapsed).toBeLessThanOrEqual(10000)
})
