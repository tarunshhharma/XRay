import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  timeout: 60000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:5197', channel: 'chrome' },
  globalSetup: './e2e/server.ts',
})
