import { test, expect } from '@playwright/test'

test('film and original designs persist across views and reloads', async ({
  page,
}) => {
  await page.goto('/')
  const original = page.getByRole('button', {
    name: 'Switch to original design',
  })
  const film = page.getByRole('button', { name: 'Switch to X-ray film' })
  await expect(original).toBeVisible()
  await expect(page.locator('.film')).toHaveCount(1)
  await original.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.film')).toHaveCount(0)
  await page.getByRole('link', { name: 'Simulator', exact: true }).click()
  await page.reload()
  await expect(film).toBeVisible()
  await page.setViewportSize({ width: 320, height: 720 })
  await film.click()
  await page.reload()
  await expect(original).toBeVisible()
  await expect(page.locator('.film')).toHaveCount(1)
  await page.getByRole('link', { name: 'Event log', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Event log', exact: true }),
  ).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  )
})
