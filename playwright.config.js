import { defineConfig } from '@playwright/test'

const baseURL = process.env.SMOKE_URL || 'http://127.0.0.1:41377'

export default defineConfig({
  testDir: './e2e',
  use: { baseURL, channel: 'chrome' },
  webServer: process.env.SMOKE_URL ? undefined : {
    command: 'node src/server.js',
    env: { HOST: '127.0.0.1', PORT: '41377', DB_PATH: ':memory:', PUBLIC_URL: '', PARENT_ORIGIN: '' },
    url: baseURL + '/health'
  }
})
