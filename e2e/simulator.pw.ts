import { test, expect, type Page } from '@playwright/test'
function mode(page: Page, receiver: string, name: string) {
  return page
    .getByRole('group', { name: receiver })
    .getByRole('button', { name: new RegExp(name) })
}
async function choose(page: Page, name: string) {
  const button = mode(page, 'Orders', name)
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
}
test.beforeEach(async ({ page }) => {
  await page.goto('/#simulator')
})
test('orders fails, analytics delivers, then orders retries with the same receipt', async ({
  page,
}) => {
  await choose(page, 'Down')
  await page.getByRole('button', { name: 'Send 1 event' }).click()
  await expect(page.getByText('1 of 1 accepted')).toBeVisible()
  await expect(page.getByText(/HTTP 500/)).toBeVisible()
  await expect(page.getByText(/HTTP 200/)).toBeVisible()
  await page.reload()
  await expect(mode(page, 'Orders', 'Down')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await choose(page, 'Healthy')
  await expect(page.getByText('1 Delivered')).toHaveCount(2, { timeout: 20000 })
  await expect(page.getByText('2 attempts')).toBeVisible()
  await expect(page.getByText('1 attempt', { exact: true })).toBeVisible()
})
test('phone, keyboard and slow receiver', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByLabel('Event source').selectOption('GitHub')
  await mode(page, 'Orders', 'Slow').press('Space')
  await expect(mode(page, 'Orders', 'Slow')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: 'Send 1 event' }).press('Enter')
  await expect(page.getByText('1 Sending')).toBeVisible()
  await expect(page.getByText('1 Delivered')).toHaveCount(2, { timeout: 10000 })
  await expect(page.getByText(/HTTP 200 · 4\d{3} ms/)).toBeVisible()
  await page.getByText('Sample payload').click()
  await page.getByText('Accepted event IDs (1)').click()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await choose(page, 'Healthy')
})
test('Shopify burst records 100 distinct IDs and 200 deliveries', async ({
  page,
}) => {
  await choose(page, 'Healthy')
  await page.getByLabel('Event source').selectOption('Shopify')
  await page.getByRole('button', { name: 'Send 100 events' }).click()
  await expect(page.getByText('100 of 100 accepted')).toBeVisible({
    timeout: 10000,
  })
  console.log(await page.locator('.summary').innerText())
  await page.getByText('Accepted event IDs (100)').click()
  const ids = (await page.locator('.results pre').innerText()).split('\n')
  expect(new Set(ids).size).toBe(100)
  await expect(page.getByText('100 Delivered')).toHaveCount(2, {
    timeout: 35000,
  })
  await expect(page.getByText('100 attempts')).toHaveCount(2)
})

test('rejects invalid receiver settings and oversized result lookups', async ({
  request,
}) => {
  for (const data of [
    { endpoint: '/mock/orders', mode: 'broken' },
    { endpoint: '/missing', mode: 'healthy' },
  ]) {
    expect((await request.put('/mock/settings', { data })).status()).toBe(400)
  }
  const data = Array(101).fill('00000000-0000-0000-0000-000000000000')
  expect((await request.post('/mock/results', { data })).status()).toBe(400)
})
