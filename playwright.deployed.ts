import { defineConfig } from '@playwright/test'
const baseURL = process.env.XRAY_TEST_URL
if (!baseURL || !/^https:\/\/[a-z0-9-]+\.vercel\.app\/?$/.test(baseURL))
  throw Error('Set XRAY_TEST_URL to your XRay Vercel demo URL')
export default defineConfig({
  testDir: './deployed',
  testMatch: '**/*.pw.ts',
  workers: 1,
  timeout: 260000,
  use: { baseURL, channel: 'chrome', ignoreHTTPSErrors: false },
  expect: { timeout: 15000 },
})
