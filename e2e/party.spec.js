import { expect, test } from '@playwright/test'

test('Manual room entry remains available after leaving a QR invitation', async ({page}) => {
  await page.goto('/?room=12345&mode=chorus')
  await page.getByRole('button',{name:'Назад'}).click()
  await page.getByRole('button',{name:'Войти по коду'}).click()
  await expect(page.getByLabel('Код игры')).toBeEditable()
  await expect(page.getByLabel('Код игры')).toHaveValue('')
})

test('Host in a party site, two phones, reconnect, second chance and final scores', async ({ page, browser }) => {
  // Only the future site's shell is a fixture. The frame, QR and sockets use the real app.
  await page.route('/party', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html>
      <iframe src="/" width="1200" height="680"></iframe>
      <script>
        window.finals = []
        const game = document.querySelector('iframe')
        addEventListener('message', event => {
          if (event.origin === location.origin && event.source === game.contentWindow &&
              event.data?.type === 'mandarin.finished') window.finals.push(event.data)
        })
      </script>`
  }))
  await page.goto('/party')
  const host = page.frameLocator('iframe')
  await host.locator('[data-action="create"]').click()
  await expect(host.locator('aside b')).toHaveText(/^\d{5}$/)
  const code = await host.locator('aside b').innerText()
  const qr = host.getByRole('img', { name: /QR/ })
  await expect(qr).toBeVisible()
  await expect.poll(() => qr.evaluate(img => img.naturalWidth)).toBeGreaterThan(0)
  await expect(host.locator('[data-action="start"]')).toBeDisabled()

  async function join(name) {
    const phone = await browser.newPage({ viewport: { width: 360, height: 740 }, hasTouch: true })
    await phone.goto('/?room=' + code)
    await expect(phone.locator('form input')).toHaveCount(1)
    await expect(phone.getByLabel('Код игры')).toHaveCount(0)
    await phone.getByLabel('Ваше имя').fill(name)
    await phone.getByRole('button', { name: 'Войти в игру' }).tap()
    await expect(host.getByRole('listitem').filter({ hasText: name })).toBeVisible()
    return phone
  }

  const first = await join('Маша')
  const second = await join('Лёва')
  await host.locator('[data-action="start"]').click()
  await expect(host.locator('[data-action="pick"]')).toHaveCount(12)
  const cell = host.getByRole('button', { name: /, 100$/ }).first()
  await cell.click()
  const buzz = '[data-action="buzz"]'
  await expect(first.locator(buzz)).toBeVisible()
  await first.reload()
  await first.locator(buzz).tap()
  await expect(host.getByText('Отвечает Маша')).toBeVisible()
  await host.locator('[data-action="miss"]').click()
  await expect(first.locator('.ranking .me b')).toHaveText('-100')
  await expect(first.locator(buzz)).toHaveCount(0)
  await second.locator(buzz).tap()
  await expect(host.getByText('Отвечает Лёва')).toBeVisible()
  await host.locator('[data-action="hit"]').click()
  await expect(second.locator('.ranking .me b')).toHaveText('100')
  await page.reload()
  await host.locator('[data-action="next"]').click()
  await expect(cell).toBeDisabled()
  await host.locator('[data-action="finish"]').click()
  await host.locator('[data-action="confirm-finish"]').click()
  for (const screen of [host, first, second]) {
    await expect(screen.getByRole('heading', { name: 'Лёва', exact: true })).toBeVisible()
  }
  await expect.poll(() => page.evaluate(() => window.finals)).toEqual([{
    type: 'mandarin.finished', version: 1, code,
    scores: expect.arrayContaining([{ name: 'Маша', score: -100 }, { name: 'Лёва', score: 100 }])
  }])
  await first.close()
  await second.close()
})
