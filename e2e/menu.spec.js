import { test, expect } from '@playwright/test'
import { generations, songs } from '../public/rounds.js'
import { mkdir, writeFile } from 'node:fs/promises'
import { importChorus } from '../mac/import-hints.mjs'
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

test('No external players or source links on any main card', async ({page}) => {
  await stubHints(page)
  const external = []
  page.on('request',req => { if (/youtube|ytimg|googlevideo/.test(req.url())) external.push(req.url()) })
  await page.goto('/example.html')
  await page.click('[data-game=generations]')
  for (let i=0; i<generations.length; i++) {
    await page.click('#next')
    await expect(page.locator(i < 14 ? '#hint-image' : '#meme video')).toBeVisible()
    await expect(page.locator('#meme iframe,#meme a')).toHaveCount(0)
    await expect(page.locator('#meme-replay')).toBeVisible({visible:i >= 14})
    await expect(page.locator('#solution')).toBeHidden()
  }
  expect(external).toEqual([])
})

test('A missing image leaves navigation available and clears on the next word', async ({page}) => {
  await stubHints(page)
  await page.route('**/word-hints/01.jpg',route => route.abort())
  await page.goto('/example.html#word=1')
  await expect(page.locator('#meme-error')).toHaveText('Подсказка недоступна.')
  await expect(page.locator('#solution')).toBeHidden()
  await page.click('#next')
  await expect(page.locator('#hint-image')).toBeVisible()
  await expect(page.locator('#meme-error')).toBeEmpty()
})

test('A show link starts the requested video question without revealing its answer', async ({page}) => {
  await stubHints(page)
  await page.goto('/example.html#word=13')
  await expect(page.locator('#title')).toHaveText('Флексить едой')
  await expect(page.locator('#solution')).toBeHidden()
  await expect(page.locator('#hint-image')).toBeVisible()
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

test('Five contests, alternating turns and a local music clip', async ({page}) => {
  await stubHints(page)
  await page.setViewportSize({width:375,height:720})
  await page.goto('/example.html')
  await expect(page.locator('[data-game]')).toHaveCount(5)
  await expect(page.locator('time')).toContainText('До Нового года')
  await page.click('[data-game=generations]')
  await expect(page.locator('#text')).toContainText('по 10 ходов')
  expect(generations).toHaveLength(20)
  expect(generations.map(([word]) => word)).toEqual([
    'Краш','Халтурщик','Душнила','Лабать','Флексить','Хапуга','Заскамить',
    'Сачковать','Кринж','Патлы','Вайб','Тунеядец','Флексить едой','Пижон',
    'Прайм','Фарцовщик','Сигма','Авоська','Рофл','Несун'
  ])
  await page.click('#next')
  for (const [i, [word, hint, answer]] of generations.entries()) {
    await expect(page.locator('#tag')).toContainText(i%2 ? 'Молодые' : 'Вечно молодые')
    await expect(page.locator('#title')).toHaveText(word)
    await expect(page.locator('#text')).toBeEmpty()
    await expect(page.locator('#solution')).toBeHidden()
    await expect(page.locator('#meme')).toBeVisible()
    if (i < 14) {
      const file = String(i+1).padStart(2,'0') + (i === 3 ? '.png' : '.jpg')
      await expect(page.locator('#hint-image')).toHaveAttribute('src','./word-hints/'+file)
      await expect(page.locator('#hint-image')).toBeVisible()
      await expect(page.locator('#meme-replay')).toBeHidden()
    } else await expect(page.locator('#meme video')).toHaveAttribute('src',hint)
    await page.click('#reveal')
    await expect(page.locator('#solution')).toBeVisible()
    await expect(page.locator('#solution')).toHaveText(answer)
    await expect(page.locator('#next')).toHaveText(i === 19 ? 'К конкурсам' : 'Дальше')
    await page.click('#next')
  }
  await page.click('[data-game=secret]')
  await expect(page.locator('#text')).toContainText('Сканируйте QR-код')
  await expect(page.locator('#secret-invite img')).toBeVisible()
  await expect(page.locator('#secret-examples')).toBeHidden()
  await page.getByRole('button',{name:'Показать примеры'}).click()
  await expect(page.locator('#text')).toBeHidden()
  await expect(page.locator('#title')).toHaveText('Примеры записок')
  await expect(page.locator('#secret-examples li')).toHaveText([
    'В детстве я пытался продать собственного брата.',
    'Я тайно репетирую интервью, когда принимаю душ.',
    'Однажды я случайно сел в чужую машину.',
    'Я умею шевелить ушами.',
    'В школе я подделывал подписи родителей.'
  ])
  await expect(page.locator('#secret-start')).toBeInViewport({ratio:1})
  await expect(page.locator('#secret-start')).toBeDisabled()
  await page.click('#back')
  await page.click('#open-player')
  await page.click('#settings > summary')
  await page.getByText('Угадай песню ·', {exact:false}).first().click()
  const first = page.locator('#answers input').first()
  await first.setInputFiles(silence(5))
  await expect(page.locator('#answers')).toContainText('короче')
  await first.setInputFiles(silence(45))
  await expect(page.locator('#answer-note')).toContainText('сохранены')
  await page.reload()
  await expect(page.locator('#ready-count')).toHaveText('1 из 14')
  await page.click('[data-game=songs]')
  await page.click('#next')
  for (const [i,song] of songs.entries()) {
    await expect(page.locator('#text')).toHaveText(song.text)
    await expect(page.locator('#solution')).toBeHidden()
    await page.click('#reveal')
    await expect(page.locator('#solution')).toBeVisible()
    await expect(page.locator('#solution')).toHaveText(song.solution)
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

test('Chorus takes a single singer and keeps the answer on the remote', async ({page,browser,baseURL}, info) => {
  await stubHints(page)
  await page.goto('/example.html')
  await page.click('[data-game=chorus]')
  await expect(page.locator('#chorus-error')).toContainText('Нет видео')
  await page.click('#back')
  const folder = info.outputPath('chorus')
  await mkdir(folder,{recursive:true})
  await writeFile(folder+'/01.mp4',silence(20).buffer)
  await writeFile(folder+'/quiz.json',JSON.stringify([{
    file:'01.mp4',start:0,reveal:12,end:17,choices:['Раз','Два','Три','Четыре'],correct:1
  }]))
  await importChorus(page,baseURL,folder)
  await page.goto('/example.html')
  const remote = await browser.newPage()
  await page.click('#pair-start')
  const link = page.locator('#pair a')
  await expect(link).toBeVisible()
  await remote.goto(await link.getAttribute('href'))
  await remote.click('[data-id=chorus]')
  await expect(page.locator('#chorus-code')).toHaveText(/^\d{5}$/)
  const code = await page.locator('#chorus-code').textContent()
  const guests = []
  for (const name of ['Лиза','Кирилл']) {
    const guest = await browser.newPage({viewport:{width:360,height:720}})
    guests.push(guest)
    await guest.goto('/?room=' + code + '&mode=chorus')
    await expect(guest.locator('form input')).toHaveCount(1)
    await expect(guest.locator('form')).not.toContainText('Код игры')
    await guest.fill('[name=name]',name)
    await guest.click('form .primary')
    await expect(guest.locator('h1')).toHaveText('Вы в хоре!')
  }
  await expect(page.locator('#chorus-names')).toContainText('Лиза, Кирилл')
  await remote.click('[data-id=start]')
  const video = page.locator('#chorus-video')
  await expect(video).toBeVisible()
  await expect(guests[0].locator('.buzz')).toBeVisible()
  await expect(guests[0].locator('[data-choice]')).toHaveCount(0)
  await Promise.all(guests.map(g => g.evaluate(() => document.querySelector('.buzz')?.click())))
  await expect(page.locator('#chorus-title')).toHaveText(/^(Лиза|Кирилл)$/)
  const singer = await page.locator('#chorus-title').textContent()
  await expect(remote.locator('#answer')).toContainText('Два')
  await expect(page.locator('#chorus')).not.toContainText('Два')
  await guests[1].reload()
  for (const g of guests) {
    await expect(g.locator('h1')).toHaveText(/Ваша очередь|Отвечает/)
    await expect(g.locator('main')).not.toContainText('Два')
    await expect(g.locator('.buzz')).toHaveCount(0)
  }
  const first = singer === 'Лиза' ? 0 : 1
  const other = 1-first
  await expect(video).toBeVisible()
  await expect(video).toHaveJSProperty('paused',true)
  await expect(video).toHaveJSProperty('currentTime',7)
  await remote.click('[data-id=miss]')
  await expect(guests[other].locator('.buzz')).toBeVisible()
  await guests[first].reload()
  await expect(guests[first].locator('h1')).toHaveText('Ход у других')
  await expect(guests[first].locator('.buzz')).toHaveCount(0)
  await expect(video).toBeVisible()
  await expect(video).toHaveJSProperty('currentTime',7)
  await guests[other].click('.buzz')
  await expect(remote.locator('#answer')).toContainText('Два')
  await expect(video).toHaveJSProperty('paused',true)
  await expect(video).toHaveJSProperty('currentTime',7)
  await remote.click('[data-id=hit]')
  await expect(page.locator('#chorus-title')).toHaveText(['Лиза','Кирилл'][other] + ' +1!')
  await expect.poll(() => video.evaluate(a => a.currentTime)).toBeGreaterThan(12)
  await remote.click('[data-id=next]')
  await expect(page.locator('#chorus-board strong').first()).toContainText('1 место')
  await expect(page.locator('#chorus-board b')).toHaveText(['1','0'])
  await expect(guests[0].locator('.ranking li')).toHaveCount(2)
  await expect(remote.locator('#title')).toHaveText('Звёзды нашего хора')
  await remote.click('#home')
  await expect(page.locator('main')).toBeVisible()
  for (const guest of [...guests,remote]) await guest.close()
})

test('Countdown omits zero days during the last day', async ({page}) => {
  await page.clock.setFixedTime(new Date(2026,11,30,20,15,32))
  await page.goto('/example.html')
  await expect(page.locator('time')).toHaveText('До Нового года 1 дн. 03:44:28')
  await page.clock.setFixedTime(new Date(2026,11,31,20,15,32))
  await expect(page.locator('time')).toHaveText('До Нового года 03:44:28')
})
