import { expect, test } from '@playwright/test'
import { stubHints } from './hint-player.js'

// Mono PCM silence. Different lengths let us verify which file Chrome is playing.
function silence(name, seconds) {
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
  return { name, mimeType: 'audio/wav', buffer }
}

async function playing(media) {
  await expect.poll(() => media.evaluate(el => !el.paused && el.currentTime > 0)).toBe(true)
}

async function finish(media) {
  // Let the browser dispatch a real ended event without waiting for the whole clip.
  await media.evaluate(el => { el.currentTime = Math.max(0, el.duration - 0.15) })
}

test.use({ viewport: { width: 375, height: 720 } })

test('Menu is quiet, local playlist fits a phone and advances without an upload', async ({ page }) => {
  const uploads = []
  page.on('request', request => {
    if (['POST', 'PUT', 'PATCH'].includes(request.method())) uploads.push(request.url())
  })
  await page.goto('/example.html')
  const track = page.locator('#background-track')
  const player = page.locator('dialog#player')
  await expect(track).toHaveJSProperty('paused', true)
  await page.click('#toggle-music')
  await expect(player).toBeVisible()
  await expect(track).toHaveJSProperty('paused', true)
  await page.setInputFiles('#playlist-files', [silence('first.wav', 12), silence('second.wav', 30)])
  await playing(track)
  await expect(track).toHaveJSProperty('duration', 12)
  await expect(page.locator('#storage-note')).toContainText('сохранён')
  const first = await track.evaluate(el => el.currentSrc)
  expect(first).toMatch(/^blob:/)
  await expect.poll(() => player.evaluate(dialog => {
    const box = dialog.getBoundingClientRect()
    return box.left >= 0 && box.right <= innerWidth && dialog.scrollWidth <= dialog.clientWidth &&
      document.documentElement.scrollWidth <= innerWidth
  })).toBe(true)
  await page.click('#close-player')
  await expect(player).toBeHidden()
  await page.click('#toggle-music')
  await expect(track).toHaveJSProperty('paused', true)
  await page.click('#toggle-music')
  await playing(track)
  await finish(track)
  await expect(track).toHaveJSProperty('duration', 30)
  await playing(track)
  const second = await track.evaluate(el => el.currentSrc)
  expect(second).toMatch(/^blob:/)
  expect(second).not.toBe(first)
  await page.reload()
  await expect(page.locator('#queue button')).toHaveCount(2)
  await expect(track).toHaveJSProperty('paused', true)
  await page.click('#toggle-music')
  await playing(track)
  await expect(track).toHaveJSProperty('duration', 12)
  await page.click('#open-player')
  await page.click('#forget-music')
  await expect(page.locator('#storage-note')).toContainText('удалена')
  await expect(track).toHaveJSProperty('paused', true)
  await page.reload()
  await page.click('#toggle-music')
  await expect(player).toBeVisible()
  await expect(page.locator('#queue button')).toHaveCount(0)
  expect(uploads).toEqual([])
})

test('Framed portrait stays in the top left and the music button stays round', async ({page}) => {
  for (const [width, height] of [[375,720], [1440,810]]) {
    await page.setViewportSize({width,height})
    await page.goto('/example.html')
    const portrait = page.locator('.portrait-frame')
    const box = await portrait.boundingBox()
    expect(box.height).toBeGreaterThan(box.width)
    expect(box.x).toBeLessThan(30)
    expect(box.y).toBeLessThan(30)
    const button = await page.locator('#toggle-music').boundingBox()
    expect(button.width).toBe(button.height)
    await page.click('[data-game=secret]')
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    expect(await portrait.boundingBox()).toEqual(box)
    await page.click('#back')
    await page.click('[data-game=mandarin]')
    const frame = page.frameLocator('iframe')
    await expect(frame.locator('[data-action=create]')).toBeVisible()
    await expect(frame.locator('.portrait-frame')).toBeHidden()
    expect(await portrait.boundingBox()).toEqual(box)
    await page.goto('/')
    await expect(portrait).toBeVisible()
  }
})

test('A local hint ducks music before the answer, then replay and navigation stop cleanly', async ({ page,browser }) => {
  await stubHints(page)
  await page.addInitScript(() => {
    const createGain = AudioContext.prototype.createGain
    const channels = []
    AudioContext.prototype.createGain = function () {
      const node = createGain.call(this)
      channels.push(node)
      return node
    }
    // The second gain controls ducking independently of the volume slider.
    document.addEventListener('playing', event => {
      if (event.target.tagName === 'VIDEO') window.atStart = channels[1].gain.value
    }, true)
    document.addEventListener('ended', event => {
      if (event.target.tagName !== 'VIDEO') return
      setTimeout(() => { window.recovering = channels[1].gain.value }, 220)
      window.background = channels[1].gain
    }, true)
  })
  await page.goto('/example.html')
  await page.click('#open-player')
  await page.setInputFiles('#playlist-files', silence('background.wav', 60))
  const track = page.locator('#background-track')
  await playing(track)
  await page.click('#close-player')
  const phone = await browser.newPage()
  await enableEditor(page,phone)
  await phone.click('[data-id=generations]')
  await phone.click('[data-id=next]')
  const meme = page.locator('#meme')
  const video = meme.locator('video')
  await expect(meme).toBeVisible()
  await expect(page.locator('#solution')).toBeHidden()
  const before = await track.evaluate(el => el.currentTime)
  await page.setInputFiles('#meme-file','public/memes/15.mp4')
  await expect(video).toBeVisible()
  await playing(video)
  const first = await video.evaluate(el => el.currentSrc)
  await video.evaluate(el => el.addEventListener('loadstart', () => { window.reloaded = true }))
  await phone.click('[data-id=reveal]')
  await expect(page.locator('#solution')).toBeVisible()
  expect(await page.evaluate(() => window.atStart)).toBeLessThan(0.15)
  expect(await page.evaluate(() => window.reloaded)).toBeUndefined()
  await finish(video)
  await expect(video).toHaveJSProperty('ended', true)
  await page.waitForFunction(() => window.recovering !== undefined)
  const recovering = await page.evaluate(() => window.recovering)
  expect(recovering).toBeGreaterThan(0.1)
  expect(recovering).toBeLessThan(0.7)
  await page.waitForFunction(() => window.background.value > 0.99)
  await expect.poll(() => track.evaluate(el => el.paused ? 0 : el.currentTime)).toBeGreaterThan(before)
  await phone.click('[data-id=repeat]')
  await playing(video)
  await expect(video).toHaveJSProperty('currentSrc', first)

  // Keep the original media element so removing its DOM node alone cannot pass the test.
  const replay = await video.elementHandle()
  await phone.click('[data-id=next]')
  await expect(page.locator('#hint-image')).toBeVisible()
  await expect.poll(() => replay.evaluate(el => el.paused)).toBe(true)
  await page.setInputFiles('#meme-file','public/memes/16.mp4')
  await playing(video)
  const second = await video.elementHandle()
  await page.click('#back')
  await expect(meme).toBeHidden()
  await expect.poll(() => second.evaluate(el => el.paused)).toBe(true)
  await playing(track)
  await phone.close()
})

async function enableEditor(page, phone) {
  await page.click('#pair-start')
  await expect(page.locator('#pair a')).toBeVisible()
  await phone.goto(await page.getAttribute('#pair a','href'))
  await page.click('#pair .approve')
  await phone.click('#editor')
  await expect(page.locator('#presenter')).toBeVisible()
}

test('Presenter speaks on request, respects the slide and uses local takes', async ({page,browser}) => {
  await stubHints(page)
  await page.addInitScript(() => {
    window.reads = []
    localStorage.setItem('mandarin-host', 'Елена')
    localStorage.setItem('mandarin-announcer', 'Иван')
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
    Object.defineProperty(window, 'speechSynthesis', { value: {
      addEventListener() {},
      getVoices: () => ['Елена','Иван'].map(name => ({name, voiceURI:name, lang:'ru-RU'})),
      speak: u => window.reads.push([u.voice.name, u.text]), cancel() {}
    }})
    window.Audio = class extends Audio { constructor(src) { super(src); window.take = this } }
  })
  await page.goto('/example.html')
  const mic = page.locator('#presenter')
  const reads = () => page.evaluate(() => window.reads)
  const phone = await browser.newPage()
  await enableEditor(page, phone)
  expect(await reads()).toEqual([])
  await mic.click()
  expect((await reads())[0]).toEqual(['Елена',expect.stringContaining('Добрый вечер')])
  await page.click('[data-game=generations]')
  await expect(mic).toHaveAttribute('aria-pressed','false')
  await mic.click()
  expect((await reads())[1][0]).toBe('Иван')
  await phone.click('[data-id=next]')
  await expect(page.locator('#title')).toHaveText('Краш')
  await mic.click()
  expect((await reads())[2][1]).not.toContain('нравится')
  await phone.click('[data-id=reveal]')
  await expect(mic).toHaveAttribute('aria-pressed','false')
  await mic.click()
  expect((await reads())[3][1]).toContain('нравится')
  await mic.click()
  await expect(mic).toHaveAttribute('aria-pressed','false')
  await page.click('#back')
  await page.click('#open-player')
  await page.setInputFiles('#recordings',silence('welcome.wav',8))
  await page.click('#close-player')
  await mic.click()
  await page.waitForFunction(() => window.take?.currentTime > 0)
  await page.click('[data-game=mandarin]')
  await expect.poll(() => page.evaluate(() => window.take.paused)).toBe(true)
  await expect(mic).toBeEnabled()
  await mic.click()
  expect((await reads())[4][1]).toContain('Мандарин!')
  const game = page.frameLocator('iframe')
  await game.locator('.rules').click()
  await expect(mic).toHaveAttribute('aria-pressed','false')
  await mic.click()
  expect((await reads())[5][1]).toContain('Подключайтесь')
  await phone.close()
})

test('Matching playlist track starts on reveal and stops at the next slide', async ({page}) => {
  await page.goto('/example.html')
  await page.click('#open-player')
  await page.setInputFiles('#playlist-files',[silence('bed.wav',60),silence('01 - 5 минут.wav',50)])
  await expect(page.locator('#ready-count')).toHaveText('1 из 8')
  await page.click('#close-player')
  await page.click('[data-game=songs]')
  await page.click('#next')
  const clip = page.locator('#song-clip')
  await expect(clip).toHaveJSProperty('paused',true)
  await page.click('#reveal')
  await playing(clip)
  await page.click('#next')
  await expect(clip).toHaveJSProperty('paused',true)
  await playing(page.locator('#background-track'))
})

test('Default voice plays a recorded line without system TTS and stops on navigation', async ({page,browser}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', {value:undefined})
    window.Audio = class extends Audio { constructor(src) { super(src); window.take = this } }
  })
  const requests = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/voice/')) requests.push(path)
  })
  await page.goto('/example.html')
  const mic = page.locator('#presenter')
  const phone = await browser.newPage()
  await enableEditor(page, phone)
  expect(requests).toEqual([])
  await mic.click()
  await page.waitForFunction(() => window.take?.currentTime > 0)
  expect([...new Set(requests)]).toEqual(['/voice/welcome.mp3'])
  await page.click('[data-game=songs]')
  await expect(mic).toHaveAttribute('aria-pressed','false')
  expect(await page.evaluate(() => window.take.paused)).toBe(true)
  await phone.click('[data-id=next]')
  await expect(page.locator('#tag')).toHaveText('1 из 8')
  await mic.click()
  await page.waitForFunction(() => window.take.src.includes('/song-1.mp3') && window.take.currentTime > 0)
  expect(await page.evaluate(() => window.take.playbackRate)).toBeCloseTo(0.93)
  expect(requests.at(-1)).toBe('/voice/song-1.mp3')
  await mic.click()
  await expect(mic).toHaveAttribute('aria-pressed','false')
  await page.goto('/')
  await expect(page.locator('#voice')).toBeHidden()
  await expect(phone.locator('[data-id=create]')).toBeVisible()
  await phone.click('#speak')
  await page.waitForFunction(() => window.take?.currentTime > 0)
  expect(requests.at(-1)).toBe('/voice/quiz-home.mp3')
  await phone.close()
})

test('Remote controls audio on the screen without playing music on the handset', async ({page,browser}) => {
  const phone = await browser.newPage()
  await page.goto('/example.html')
  await page.click('#open-player')
  await page.setInputFiles('#playlist-files',[silence('first.wav',60),silence('second.wav',55)])
  await page.click('#manage-remote')
  await expect(page.locator('#pair a')).toBeVisible()
  await phone.goto(await page.getAttribute('#pair a','href'))
  await page.click('#pair .approve')
  await expect(phone.locator('#track')).toHaveText('first')
  await phone.click('[data-id=next-track]')
  await expect(phone.locator('#track')).toHaveText('second')
  const track = page.locator('#background-track')
  await playing(track)
  await phone.click('[data-id=toggle-music]')
  await expect(track).toHaveJSProperty('paused',true)
  await expect(phone.locator('[data-id=toggle-music]')).toHaveText('Играть')
  await phone.click('[data-id=toggle-music]')
  await playing(track)
  await expect(phone.locator('audio,video')).toHaveCount(0)
  await phone.close()
})
