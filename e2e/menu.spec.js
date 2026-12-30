import { test, expect } from '@playwright/test'
import { generations } from '../public/rounds.js'

// Use silence to exercise the media element without any song or network requests.
function silence(seconds) {
  const size = seconds * 8000
  const buffer = Buffer.alloc(44 + size, 128)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + size, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(8000, 24)
  buffer.writeUInt32LE(8000, 28)
  buffer.writeUInt16LE(1, 32)
  buffer.writeUInt16LE(8, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(size, 40)
  return {name:'silence.wav',mimeType:'audio/wav',buffer}
}

test('Four contests, alternating turns and a local music clip', async ({page}) => {
  await page.setViewportSize({width:375,height:720})
  await page.addInitScript(() => {
    window.Audio = class extends Audio {
      constructor(url) { super(url); window.clip = this }
    }
  })
  await page.goto('/example.html')
  await expect(page.locator('[data-game]')).toHaveCount(4)
  await expect(page.locator('time')).toContainText('До Нового года')
  await page.click('[data-game=generations]')
  await expect(page.locator('#text')).toContainText('по 11 ходов')
  expect(generations).toHaveLength(22)
  expect(new Set(generations.map(([word]) => word.split(' ')[0])).size).toBe(22)
  await page.click('#next')
  for (const [i, [word, hint, answer]] of generations.entries()) {
    await expect(page.locator('#tag')).toContainText(i%2 ? 'Молодые' : 'Вечно молодые')
    await expect(page.locator('#title')).toHaveText(word)
    await expect(page.locator('#text')).toHaveText(hint)
    await expect(page.locator('#solution')).toBeHidden()
    await expect(page.locator('#meme')).toBeHidden()
    await page.click('#reveal')
    await expect(page.locator('#solution')).toBeVisible()
    await expect(page.locator('#solution')).toHaveText(answer)
    await expect(page.locator('#meme video')).toHaveAttribute('src', './memes/' + String(i+1).padStart(2,'0') + '.mp4')
    await page.click('#next')
  }
  await page.click('[data-game=secret]')
  await page.click('#next')
  await expect(page.locator('#text')).toContainText('записку')
  await page.click('#back')
  await page.click('[data-game=songs]')
  await page.click('#next')
  for (let i=0;i<8;i++) {
    await expect(page.locator('#solution')).toBeHidden()
    await page.click('#reveal')
    await expect(page.locator('#solution')).toBeVisible()
    if (i===0) {
      await page.setInputFiles('#file',silence(5))
      await expect(page.locator('#feedback')).toContainText('короче')
      await page.setInputFiles('#file',silence(45))
      await page.click('#play')
      await page.waitForFunction(() => !clip.paused && clip.currentTime >= 10)
      await page.evaluate(() => { clip.currentTime = 39.9 })
      await page.waitForFunction(() => clip.paused && clip.currentTime >= 40)
    }
    await page.click('#next')
  }
  await page.click('[data-game=mandarin]')
  await expect(page.frameLocator('iframe').locator('[data-action=create]')).toBeVisible()
})
