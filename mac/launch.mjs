import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { connectMixer } from './mixer.mjs'
import { videoRoute } from './video-route.mjs'

const [site, playlist, directory] = process.argv.slice(2)
const showURL = new URL('/example.html',site)
const musicURL = new URL(playlist)
if (showURL.protocol !== 'https:' || musicURL.origin !== 'https://music.yandex.ru' ||
    !musicURL.pathname.startsWith('/playlists/')) throw Error('Проверьте адреса шоу и плейлиста')

// Keep Chrome's normal sandbox and Keychain. Use a private pipe, never a TCP listener.
const profile = resolve(directory)
mkdirSync(profile,{recursive:true, mode:0o700})
const context = await chromium.launchPersistentContext(profile, {
  channel:'chrome', headless:false, viewport:null, ignoreDefaultArgs:true,
  // Narrow windows get a mobile player with no volume control.
  args:['--user-data-dir=' + profile, '--remote-debugging-pipe', '--window-size=1280,800',
    '--no-first-run', '--no-default-browser-check', ...videoRoute(process.env.MANDARIN_VIDEO_PORT), 'about:blank']
})
try {
  const show = context.pages()[0]
  const music = await context.newPage()
  await connectMixer(show, music, showURL.href)
  await show.goto(showURL.href,{waitUntil:'domcontentloaded'})
  // Open the official UI only. Playback and sign-in are manual.
  await music.goto(musicURL.href,{waitUntil:'commit'})
  context.on('page', watch)
  for (const page of context.pages()) watch(page)
  function watch(page) {
    page.once('close', () => {
      if (!context.pages().length) context.close().catch(() => {})
    })
  }
} catch (error) {
  await context.close()
  throw error
}
