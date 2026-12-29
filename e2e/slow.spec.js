import { test, expect } from '@playwright/test'

test('Create pressed before the socket opens still enters the lobby', async ({page}) => {
  let resume
  const gate = new Promise(resolve => { resume = resolve })
  await page.routeWebSocket('**/ws', async route => {
    await gate
    route.connectToServer()
  })
  await page.goto('/')
  await page.locator('[data-action=create]').click()
  resume()
  await expect(page.locator('aside b')).toHaveText(/^\d{5}$/)
})
