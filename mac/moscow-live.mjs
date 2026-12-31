export const start = Date.parse('2026-12-31T23:54:30+03:00')
const cutoff = Date.parse('2027-01-01T00:01:00+03:00')
const first = 'https://www.1tv.ru/live'
const backup = 'https://smotrim.ru/channel/1'

// Use absolute time after sleep, including when the Mac changes time zones.
export async function atMidnight(run, now = Date.now, wait = ms => new Promise(resolve => setTimeout(resolve,ms).unref())) {
  while (now() < start) await wait(Math.min(15000,start-now()))
  if (now() < cutoff) await run()
}

async function prepare(page, url) {
  try {
    await page.goto(url,{waitUntil:'commit',timeout:8500})
  } catch (error) {
    // Chrome can report an interrupted navigation while leaving its network error page.
    if (url !== backup) throw error
    await page.waitForURL(backup,{waitUntil:'commit',timeout:3000})
  }
  const deadline = Date.now() + (url === first ? 14500 : 25000)
  while (Date.now() < deadline) {
    const frame = url === first
      ? page.frames().find(f => f.url().startsWith('https://static.1tv.ru/eump/embeds/1tv_live.html'))
      : page.mainFrame()
    const video = frame?.locator('video:visible').first()
    if (video && (url !== backup || page.url() === backup) && await video.isVisible().catch(() => false)) {
      const ready = await video.evaluate(v => v.readyState >= 2 && !v.paused,{},{timeout:1300}).catch(() => false)
      if (ready) return {frame,video}
    }
    await page.waitForTimeout(250)
  }
  throw Error('Эфир не запустился')
}

export async function openLive(page) {
  await page.bringToFront()
  let player
  for (const url of [first,backup]) {
    try {
      player = await prepare(page,url)
      break
    } catch (error) {
      console.warn('Нет воспроизведения',url,error.message.split('\n')[0])
    }
  }
  if (!player) return false
  const {video,frame} = player
  const controls = {timeout:1600}
  const move = () => video.hover({...controls,force:true}).catch(() => {})
  await move()
  if (frame !== page.mainFrame() && await video.evaluate(v => v.muted || !v.volume)) {
    await frame.locator('.eump-control-mute').click(controls).catch(() => {})
  }
  await move()
  if (frame !== page.mainFrame()) {
    await frame.locator('.eump-control-fullscreen').click(controls).catch(() => {})
  }
  // Native video controls also support broadcasters without the Channel One toolbar.
  await video.evaluate(async v => {
    if (v.muted || !v.volume) {
      v.muted = false
      if (!v.volume) v.volume = .8
    }
    if (v.paused) await v.play().catch(() => {})
    if (!document.fullscreenElement && document.fullscreenEnabled) {
      await v.requestFullscreen().catch(() => {})
    }
    if (v.muted || v.paused) v.controls = true
  }).catch(() => {})
  return video.evaluate(v => !v.paused && !v.muted && v.volume > 0).catch(() => false)
}

export async function switchToLive(show,showURL,musicURL) {
  const context = show.context()
  const exact = (page,url) => url && !page.isClosed() && page.url().split(/[?#]/)[0] === url.split(/[?#]/)[0]
  const pause = async tab => {
    if (exact(tab,musicURL)) {
      const button = tab.locator('section[class*="PlayerBar"] button[aria-label="Пауза"]')
      if (await button.isVisible()) await button.click({timeout:1200})
    }
    if (exact(tab,showURL) || exact(tab,musicURL)) {
      await tab.evaluate(() => {
        for (const media of document.querySelectorAll('audio,video')) media.pause()
        if (document.getElementById('presenter')?.getAttribute('aria-pressed') === 'true') {
          document.getElementById('presenter').click()
        }
      })
    }
  }
  const pausing = Promise.allSettled(context.pages().map(pause))
  const live = await context.newPage()
  const playing = await openLive(live)
  await pausing
  return playing
}
