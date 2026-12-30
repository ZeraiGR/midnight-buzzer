import { test, expect } from '@playwright/test'
import { generations, mainWords } from '../public/rounds.js'
import { stubHints } from './hint-player.js'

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

test('A failed embed leaves the original poster and replay keeps the answer hidden', async ({page}) => {
  await stubHints(page)
  await page.route('https://www.youtube-nocookie.com/**',route => route.fulfill({
    contentType:'text/html',body:`<script>window.onmessage = e => parent.postMessage('{"event":"onError","info":101}', e.origin)</script>`
  }),{times:1})
  await page.goto('/example.html')
  await page.click('[data-game=generations]')
  await page.click('#next')
  await expect(page.locator('#youtube-hint')).toHaveCount(0)
  await expect(page.locator('#hint-source output')).toHaveText('Не удалось запустить видео YouTube.')
  await expect(page.locator('#hint-image')).toBeVisible()
  await expect(page.locator('#hint-source')).toHaveAttribute('href','https://www.youtube.com/watch?v=1R3e7XdEtSY')
  await page.click('#meme-replay')
  await expect(page.locator('#youtube-hint')).toBeVisible()
  await expect.poll(() => page.frames().find(f => f.url().includes('youtube-nocookie'))?.evaluate(() => window.level)).toBeGreaterThan(0)
  await expect(page.locator('#solution')).toBeHidden()
  await page.click('#reveal')
  await expect(page.locator('#youtube-hint')).toBeVisible()
  await page.click('#back')
  await expect(page.locator('#youtube-hint')).toHaveCount(0)
})

test('A stalled player explains the poster and clears the error on the next word', async ({page}) => {
  await page.addInitScript(() => Object.defineProperty(navigator,'platform',{value:'MacIntel'}))
  await stubHints(page)
  await page.route('https://www.youtube-nocookie.com/**',route => route.abort())
  await page.clock.install()
  await page.goto('/example.html')
  await page.click('[data-game=generations]')
  await page.click('#next')
  const note = page.locator('#hint-source output')
  await expect(note).toHaveText('Загружаем видео…')
  await page.clock.fastForward(12500)
  await expect(note).toContainText('YouTube не ответил')
  await expect(page.locator('#open-show')).toHaveAttribute('href','mandarin-buzzer://word/1')
  await expect(page.locator('#open-show')).toBeVisible()
  await expect(page.locator('#solution')).toBeHidden()
  await page.click('#next')
  await expect(note).toBeEmpty()
  await expect(page.locator('#open-show')).toBeHidden()
})

test('A show link starts the requested video question without revealing its answer', async ({page}) => {
  await stubHints(page)
  await page.goto('/example.html#word=13')
  await expect(page.locator('#title')).toHaveText('Флексить едой')
  await expect(page.locator('#solution')).toBeHidden()
  await expect(page.locator('#youtube-hint')).toBeVisible()
  await page.click('#next')
  await expect(page.locator('#title')).toHaveText('Пижон')
  await page.goto('/example.html?new#word=0')
  await expect(page.locator('main')).toBeVisible()
  await page.goto('/example.html?again#word=2')
  await expect(page.locator('main')).toBeVisible()
})

test('A slow image never shows the previous word’s hint', async ({page}) => {
  await stubHints(page)
  let release
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/word-hints/02.jpg', async route => {
    await pending
    await route.fallback()
  })
  await page.goto('/example.html')
  await page.click('[data-game=generations]')
  await page.click('#next')
  await page.locator('#hint-image').evaluate(img => img.decode())
  try {
    await page.click('#next')
    await expect(page.locator('#title')).toHaveText('Халтурщик')
    await expect(page.locator('#hint-image')).toBeHidden({timeout:500})
  } finally { release() }
  await page.locator('#hint-image').evaluate(img => img.decode())
  await expect(page.locator('#hint-image')).toBeVisible()
})

test('Four contests, alternating turns and a local music clip', async ({page}) => {
  await stubHints(page)
  await page.setViewportSize({width:375,height:720})
  await page.goto('/example.html')
  await expect(page.locator('[data-game]')).toHaveCount(4)
  await expect(page.locator('time')).toContainText('До Нового года')
  await page.click('[data-game=generations]')
  await expect(page.locator('#text')).toContainText('по 7 ходов')
  expect(generations).toHaveLength(24)
  expect(generations.slice(0,mainWords).map(([word]) => word)).toEqual([
    'Краш','Халтурщик','Душнила','Лабать','Флексить','Хапуга','Заскамить',
    'Сачковать','Кринж','Патлы','Вайб','Тунеядец','Флексить едой','Пижон'
  ])
  await page.click('#next')
  for (const [i, [word, hint, answer]] of generations.entries()) {
    await expect(page.locator('#tag')).toContainText(i%2 ? 'Молодые' : 'Вечно молодые')
    await expect(page.locator('#title')).toHaveText(word)
    await expect(page.locator('#text')).toBeEmpty()
    await expect(page.locator('#solution')).toBeHidden()
    await expect(page.locator('#meme')).toBeVisible()
    if (i < mainWords) {
      await expect(page.locator('#hint-source')).toHaveAttribute('href',hint)
      if (i%2 === 0) {
        const id = new URL(hint).searchParams.get('v')
        await expect(page.locator('#youtube-hint')).toHaveAttribute('src',new RegExp('/embed/'+id+'[?]'))
      } else {
        await expect(page.locator('#hint-image')).toBeVisible()
        await expect(page.locator('#meme-replay')).toBeHidden()
      }
    } else await expect(page.locator('#meme video')).toHaveAttribute('src',hint)
    await page.click('#reveal')
    await expect(page.locator('#solution')).toBeVisible()
    await expect(page.locator('#solution')).toHaveText(answer)
    if (i === mainWords-1) await expect(page.locator('#next')).toHaveText('К конкурсам')
    await page.click(i === mainWords-1 ? '#bonus' : '#next')
  }
  await page.click('[data-game=secret]')
  await page.click('#next')
  await expect(page.locator('#text')).toContainText('записку')
  await page.click('#back')
  await page.click('#open-player')
  await page.getByText('Угадай песню ·', {exact:false}).first().click()
  const first = page.locator('#answers input').first()
  await first.setInputFiles(silence(5))
  await expect(page.locator('#answers')).toContainText('короче')
  await first.setInputFiles(silence(45))
  await expect(page.locator('#answer-note')).toContainText('сохранены')
  await page.reload()
  await expect(page.locator('#ready-count')).toHaveText('1 из 8')
  await page.click('[data-game=songs]')
  await page.click('#next')
  for (let i=0;i<8;i++) {
    await expect(page.locator('#solution')).toBeHidden()
    await page.click('#reveal')
    await expect(page.locator('#solution')).toBeVisible()
    if (i===0) {
      await expect(page.locator('article input[type=file]:visible,#play,#file')).toHaveCount(0)
      const clip = page.locator('#song-clip')
      await expect.poll(() => clip.evaluate(c => !c.paused && c.currentTime >= 10)).toBe(true)
      await clip.evaluate(c => { c.currentTime = 39.9 })
      await expect.poll(() => clip.evaluate(c => c.paused && c.currentTime >= 40)).toBe(true)
    } else {
      await expect(page.locator('#feedback')).toBeEmpty()
      await expect(page.locator('#song-clip')).toHaveJSProperty('paused',true)
    }
    await page.click('#next')
  }
  await page.click('[data-game=mandarin]')
  await expect(page.frameLocator('iframe').locator('[data-action=create]')).toBeVisible()
})

test('Show logo returns to contests and asks before leaving a room', async ({page}) => {
  await page.goto('/example.html')
  const logo = page.getByRole('button', {name:'Семейное шоу — к конкурсам'})
  const quiz = page.locator('[data-game=mandarin]')
  const game = page.frameLocator('iframe')
  await expect(page.getByText('В меню', {exact:true})).toHaveCount(0)
  await quiz.click()
  await expect(game.locator('[data-action=create]')).toBeVisible()
  await expect(game.locator('footer')).toHaveCount(0)
  await expect(game.locator('.brand')).toBeHidden()
  await logo.click()
  await expect(quiz).toBeVisible()
  await quiz.click()
  await game.locator('[data-action=create]').click()
  const code = game.locator('aside b')
  await expect(code).toHaveText(/^\d{5}$/)
  await logo.click()
  await game.locator('#confirm [data-action=close]').click()
  await expect(code).toBeVisible()
  await logo.click()
  await game.locator('[data-action=confirm-leave]').click()
  await expect(quiz).toBeVisible()
})
