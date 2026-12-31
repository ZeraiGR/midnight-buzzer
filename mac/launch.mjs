import { chromium } from 'playwright'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { atMidnight, switchToLive } from './moscow-live.mjs'
import { connectRest } from './rest.mjs'
import { connectMixer } from './mixer.mjs'
import { connectFullscreen } from './fullscreen.mjs'
import { importChorus, importHints, importSongVideos } from './import-hints.mjs'

const [site, playlist, directory] = process.argv.slice(2)
const showURL = new URL('/example.html',site)
if (/^#word=(1|3|5|7|9|11|13|1[5-9]|20)$/.test(new URL(site).hash)) showURL.hash = new URL(site).hash
const musicURL = playlist === '-' ? null : new URL(playlist)
if (showURL.protocol !== 'https:' || (musicURL && (musicURL.origin !== 'https://music.yandex.ru' ||
    !musicURL.pathname.startsWith('/playlists/')))) throw Error('Проверьте адреса шоу и плейлиста')

// Keep Chrome's normal sandbox and Keychain. Use a private pipe, never a TCP listener.
const profile = resolve(directory)
mkdirSync(profile,{recursive:true, mode:0o700})
const context = await chromium.launchPersistentContext(profile, {
  channel:'chrome', headless:false, viewport:null, ignoreDefaultArgs:true,
  // Narrow windows get a mobile player with no volume control.
  args:['--user-data-dir=' + profile, '--remote-debugging-pipe', '--window-size=1280,800',
    '--no-first-run', '--no-default-browser-check', 'about:blank']
})
try {
  const show = context.pages()[0]
  if (process.env.MANDARIN_HINTS) {
    const { generations } = await import('../public/rounds.js')
    await importHints(show,showURL,process.env.MANDARIN_HINTS,generations.map(([word]) => word))
  }
  if (process.env.MANDARIN_SONGS) {
    const { songs } = await import('../public/rounds.js')
    await importSongVideos(show,showURL,process.env.MANDARIN_SONGS,songs)
    const chorus = resolve(process.env.MANDARIN_SONGS,'../Хор')
    if (existsSync(chorus)) await importChorus(show,showURL,chorus)
  }
  if (process.env.MANDARIN_REST) {
    await connectRest(show,site,process.env.MANDARIN_REST,process.env.MANDARIN_REST_EXTRA)
  }
  await connectFullscreen(context, site)
  const music = musicURL ? await context.newPage() : null
  if (music) await connectMixer(show, music, showURL.href, musicURL.href)
  await show.goto(showURL.href,{waitUntil:'domcontentloaded'})
  // Open the official UI only. Playback and sign-in are manual.
  if (music) {
    await music.goto(musicURL.href,{waitUntil:'commit'}).catch(() => {})
    await show.bringToFront()
  }
  atMidnight(() => switchToLive(show,showURL.href,musicURL?.href))
    .catch(() => console.warn('Откройте https://www.1tv.ru/live вручную'))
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
