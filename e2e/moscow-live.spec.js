import { test, expect } from '@playwright/test'
import { atMidnight, start, switchToLive } from '../mac/moscow-live.mjs'

test('Moscow handoff triggers once, catches wake-up and ignores a late launch', async () => {
  expect(new Date(start).toISOString()).toBe('2026-12-31T20:54:30.000Z')
  const runs = []
  let now = start-62000
  const arm = () => atMidnight(() => runs.push(now),() => now,ms => { now += ms })
  await arm()
  now = start+32000
  await arm()
  now = start+390000
  await arm()
  expect(runs).toEqual([start,start+32000])
})

test('Only show audio and the configured playlist pause before the official broadcast', async ({page,context,baseURL}) => {
  const site = baseURL+'/example.html'
  const playlist = 'https://music.yandex.ru/playlists/example'
  const official = 'https://www.1tv.ru/live'
  const player = 'https://static.1tv.ru/eump/embeds/1tv_live.html'
  await context.route(site,route => route.fulfill({contentType:'text/html; charset=utf-8',body:'<video></video>'}))
  await context.route(playlist,route => route.fulfill({contentType:'text/html; charset=utf-8',body:
    '<section class="PlayerBar"><button aria-label="Пауза" onclick="this.textContent=1">Pause</button></section>'}))
  await context.route(official,route => route.fulfill({contentType:'text/html; charset=utf-8',body:
    '<iframe allow="autoplay; fullscreen" src="'+player+'"></iframe>'}))
  await context.route(player,route => route.fulfill({contentType:'text/html; charset=utf-8',body:`
    <video muted autoplay></video>
    <script>
      const canvas=document.createElement('canvas'),v=document.querySelector('video')
      v.srcObject=canvas.captureStream(10)
      setInterval(()=>canvas.getContext('2d').fillRect(0,0,50,50),100)
    </script>
    <button class="eump-control-mute" onclick="v.muted=false">Sound</button>
    <button class="eump-control-fullscreen" onclick="v.requestFullscreen()">Full</button>`}))
  await page.goto(site)
  await page.evaluate(() => {document.querySelector('video').pause = () => document.title='Paused'})
  const music = await context.newPage()
  await music.goto(playlist)
  const other = await context.newPage()
  await other.goto('about:blank')
  expect(await switchToLive(page,site,playlist)).toBe(true)
  expect(other.url()).toBe('about:blank')
  await expect(page).toHaveTitle('Paused')
  await expect(music.locator('button')).toHaveText('1')
  const live=context.pages().at(-1)
  await expect(live).toHaveURL(official)
  await expect.poll(() => live.evaluate(()=>!!document.fullscreenElement)).toBe(true)
})
