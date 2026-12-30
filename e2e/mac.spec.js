import { expect, test } from '@playwright/test'
import { connectMixer } from '../mac/mixer.mjs'
import { stubHints } from './hint-player.js'
import { importHints } from '../mac/import-hints.mjs'
import { copyFile, mkdir } from 'node:fs/promises'

test('Desktop imports an MP4 for a word without a network player and remembers reset', async ({page,baseURL}, info) => {
  const folder = info.outputPath('hints')
  await mkdir(folder,{recursive:true})
  await copyFile('public/memes/15.mp4',folder+'/01.mp4')
  const requests = []
  page.on('request',req => requests.push(req.url()))
  await importHints(page,baseURL,folder,['Краш'])
  await page.goto('/example.html')
  await page.click('[data-game=generations]')
  await page.click('#next')
  await expect.poll(() => page.locator('#meme video').evaluate(v => v.currentTime)).toBeGreaterThan(0)
  expect(requests.some(url => url.includes('youtube'))).toBe(false)
  await page.evaluate(async () => (await import('/media.js')).setVideoEditor(true))
  await page.click('#meme-reset')
  await expect(page.locator('#meme-storage')).toHaveText('Локальная копия удалена.')
  await stubHints(page)
  await importHints(page,baseURL,folder,['Краш'])
  await page.goto('/example.html#word=1')
  await expect(page.locator('#youtube-hint')).toBeVisible()
})

test('Mac fades the background tab before a clip and restores it on stop and close', async ({page,context,baseURL}) => {
  const music = await context.newPage()
  await stubHints(page)
  await music.route('**/*', route => route.fulfill({contentType:'text/html; charset=utf-8', body:`
    <input type="range" max="1" step="0.01" value="0.72" aria-label="Управление громкостью">
    <script>
      window.levels = []
      document.oninput = e => levels.push(e.target.valueAsNumber)
    </script>`}))
  await music.goto('https://music.yandex.ru/')
  const slider = music.locator('input')
  const level = () => slider.evaluate(el => el.valueAsNumber)
  await connectMixer(page,music,new URL('/example.html',baseURL).href)
  await page.goto('/example.html')
  await page.bringToFront()
  await expect(page.locator('#bg-level')).toHaveValue('72')
  await page.click('[data-game=generations]')
  await page.click('#next')
  await expect(page.locator('#youtube-hint')).toBeVisible()
  await expect(page.locator('#solution')).toBeHidden()
  await expect.poll(level).toBe(0.06)
  expect(await music.evaluate(() => new Set(levels).size)).toBeGreaterThan(3)
  await page.click('#next')
  await expect.poll(level).toBe(0.72)

  const say = () => page.locator('#presenter').evaluate(button => button.click())
  await say()
  await expect.poll(level).toBeLessThan(0.7)
  await say()
  await expect.poll(level).toBe(0.72)
  await expect(page.locator('#presenter')).toHaveAttribute('aria-pressed','false')
  await say()
  await expect.poll(level).toBe(0.06)
  await page.locator('#bg-level').evaluate(el => {
    el.value = 50
    el.dispatchEvent(new Event('input'))
  })
  await expect.poll(level).toBe(0.04)
  await page.close()
  await expect.poll(level).toBe(0.5)
})

test('An unrelated tab cannot be adjusted', async ({page,context,baseURL}) => {
  const other = await context.newPage()
  await other.setContent('<input type="range" max="1" step="0.01" value="0.82" aria-label="Управление громкостью">')
  await connectMixer(page,other,new URL('/example.html',baseURL).href)
  await page.goto('/example.html')
  await expect(page.locator('#external-music')).toContainText('недоступен')
  await page.evaluate(() => window.mandarinMix(true))
  await expect(other.locator('input')).toHaveValue('0.82')
})
