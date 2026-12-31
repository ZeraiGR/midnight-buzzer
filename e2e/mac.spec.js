import { expect, test } from '@playwright/test'
import { copyFile } from 'node:fs/promises'
import { connectMixer } from '../mac/mixer.mjs'
import { stubHints, seedVideo } from './hint-player.js'
import { importHints } from '../mac/import-hints.mjs'

test('Named clips follow the word after reordering, including macOS decomposed names', async ({page,baseURL}, info) => {
  const folder = await seedVideo(page,baseURL,info)
  for (const name of ['Прайм','Сигма','Другое','16']) {
    await copyFile(folder+'/01.mp4',folder+'/'+name.normalize('NFD')+'.mp4')
  }
  const words = ['Краш','Прайм','Сигма',...Array(13).fill('Лишнее')]
  await importHints(page,baseURL,folder,words)
  await importHints(page,baseURL,folder,['Краш','Сигма','Прайм'])
  const clips = await page.evaluate(async () => {
    const db = await new Promise(resolve => {
      const req = indexedDB.open('mandarin-player')
      req.onsuccess = () => resolve(req.result)
    })
    const req = db.transaction('music').objectStore('music').get('word-hints')
    return new Promise(resolve => {
      req.onsuccess = () => resolve(Object.fromEntries(req.result.map(([word,file]) => [word,file.name.normalize()])))
    })
  })
  expect(clips).toEqual({Краш:'01.mp4',Прайм:'Прайм.mp4',Сигма:'Сигма.mp4'})
})

test('Desktop imports an MP4 for a word without a network player and remembers reset', async ({page,baseURL}, info) => {
  const requests = []
  page.on('request',req => requests.push(req.url()))
  const folder = await seedVideo(page,baseURL,info)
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
  await expect(page.locator('#hint-image')).toBeVisible()
  await expect(page.locator('#meme-replay')).toBeHidden()
})

test('Mac fades the background tab before a clip and restores it on stop and close', async ({page,context,baseURL}, info) => {
  await seedVideo(page,baseURL,info)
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
  await expect(page.locator('#meme video')).toBeVisible()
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

test('Phone controls the selected playlist through the official UI only', async ({page,context,baseURL,browser}) => {
  const music = await context.newPage()
  const playlist = 'https://music.yandex.ru/playlists/example'
  await music.route('**/*', route => route.fulfill({contentType:'text/html; charset=utf-8',body:`
    <div class="PageHeaderPlaylist_mainControls"><button aria-label="Воспроизведение">Слушать</button></div>
    <section class="PlayerBar_root">
      <button aria-label="Предыдущая песня">−</button>
      <button id="toggle" aria-label="Воспроизведение">▶</button>
      <button aria-label="Следующая песня">+</button>
      <input type="range" max="1" step="0.01" value="0.6" aria-label="Управление громкостью">
    </section>
    <script>
      window.commands = []
      document.onclick = e => {
        commands.push(e.target.textContent)
        if (['Слушать','▶'].includes(e.target.textContent))
          toggle.ariaLabel = toggle.ariaLabel === 'Пауза' ? 'Воспроизведение' : 'Пауза'
      }
    </script>`}))
  await music.goto(playlist)
  await connectMixer(page,music,new URL('/example.html',baseURL).href,playlist)
  await page.goto('/example.html')
  const phone = await browser.newPage()
  await page.click('#pair-start')
  await expect(page.locator('#pair a')).toBeVisible()
  await phone.goto(await page.getAttribute('#pair a','href'))
  await expect(phone.locator('#track')).toHaveText('Хиты Нового года')
  const toggle = phone.locator('[data-id=toggle-music]')
  await expect(phone.locator('#actions button').first()).toHaveText('▶ Включить Яндекс Музыку')
  await phone.click('[data-id=yandex-play]')
  await expect(toggle).toHaveText('Пауза')
  await expect(phone.locator('[data-id=yandex-pause]')).toBeVisible()
  await phone.click('[data-id=next-track]')
  await expect.poll(() => music.evaluate(() => commands.length)).toBe(2)
  await phone.click('[data-id=prev-track]')
  await expect.poll(() => music.evaluate(() => commands.length)).toBe(3)
  await page.click('#toggle-music')
  await expect(toggle).toHaveText('Играть')
  await toggle.click()
  await expect(toggle).toHaveText('Пауза')
  expect(await music.evaluate(() => commands)).toEqual(['Слушать','+','−','▶','▶'])
  expect(await page.evaluate(() => window.mandarinMusic('unknown'))).toBe(false)
  await music.close()
  await expect(phone.locator('#transport')).toBeHidden()
  await expect(phone.locator('#actions button').first()).toHaveText('Подключить Яндекс Музыку')
  await phone.close()
})

test('A narrow player without a volume slider can start and pause the playlist and reconnect', async ({page,context,baseURL,browser}) => {
  const playlist = 'https://music.yandex.ru/playlists/narrow'
  await context.route(playlist,route => route.fulfill({contentType:'text/html; charset=utf-8',body:`
    <div class="PageHeaderPlaylist_mainControls"><button aria-label="Воспроизведение">▶</button></div>
    <section class="PlayerBarMobile_root"><button id="toggle" aria-label="Воспроизведение">▶</button></section>
    <script>document.onclick = () => { toggle.ariaLabel = toggle.ariaLabel === 'Пауза' ? 'Воспроизведение' : 'Пауза' }</script>`}))
  const music = await context.newPage()
  await music.goto(playlist)
  await connectMixer(page,music,new URL('/example.html',baseURL).href,playlist)
  await page.goto('/example.html')
  const phone = await browser.newPage({viewport:{width:360,height:720}})
  await page.click('#pair-start')
  await expect(page.locator('#pair a')).toBeVisible()
  await phone.goto(await page.getAttribute('#pair a','href'))
  await phone.click('[data-id=yandex-play]')
  await expect(music.locator('#toggle')).toHaveAttribute('aria-label','Пауза')
  await phone.click('[data-id=generations]')
  await phone.click('[data-id=yandex-pause]')
  await expect(music.locator('#toggle')).toHaveAttribute('aria-label','Воспроизведение')
  await music.close()
  await phone.click('[data-id=yandex-connect]')
  await expect(phone.locator('[data-id=yandex-play]')).toBeVisible()
  expect(context.pages().filter(p => p.url() === playlist)).toHaveLength(1)
  await phone.click('[data-id=yandex-play]')
  await expect(phone.locator('[data-id=yandex-pause]')).toBeVisible()
  await expect(phone.locator('#title')).toHaveText('Битва поколений')
  await phone.close()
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

test('Play restores a closed tab and connect reuses a reopened playlist in the show profile', async ({page,context,baseURL}) => {
  const playlist = 'https://music.yandex.ru/playlists/reopen'
  let loads = 0
  await context.route(playlist,route => {
    loads++
    return route.fulfill({contentType:'text/html; charset=utf-8',body:`
      <section class="PlayerBarMobile_root"><button id="toggle" aria-label="Воспроизведение">▶</button></section>
      <script>
        setTimeout(() => {
          document.body.insertAdjacentHTML('beforeend','<div class="PageHeaderPlaylist_mainControls"><button aria-label="Воспроизведение">▶</button></div>')
          document.onclick = () => { toggle.ariaLabel = 'Пауза' }
        },250)
      </script>`})
  })
  const music = await context.newPage()
  await music.goto(playlist)
  await connectMixer(page,music,new URL('/example.html',baseURL).href,playlist)
  await page.goto('/example.html')
  await music.close()
  const send = command => page.evaluate(cmd => window.mandarinMusic(cmd),command)
  expect(await send('unknown')).toBe(false)
  expect(await send('pause')).toBe(false)
  expect(context.pages()).toHaveLength(1)
  const attempts = await Promise.all([send('play'),send('play')])
  expect(attempts).toContain(true)
  expect(context.pages()).toHaveLength(2)
  const restored = context.pages().find(p => p !== page)
  await expect(restored.locator('#toggle')).toHaveAttribute('aria-label','Пауза')
  expect(await send('connect')).toBe(true)
  expect(loads).toBe(2)
  await restored.close()
  const manual = await context.newPage()
  await manual.goto(playlist + '#now')
  expect(await send('connect')).toBe(true)
  expect(context.pages()).toHaveLength(2)
  expect(loads).toBe(3)
  await expect(manual).toHaveURL(playlist + '#now')
})
