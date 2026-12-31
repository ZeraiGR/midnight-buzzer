const playerOrigin = 'https://music.yandex.ru'

// Only the official player's visible controls are used.
function volume({origin, level}) {
  if (location.origin !== origin) return null
  const slider = document.querySelector('input[type="range"][max="1"][aria-label="Управление громкостью"],input[type="range"][max="1"][class*="ChangeVolume_slider"]')
  if (!slider || slider.disabled) return null
  if (level != null && Math.abs(slider.valueAsNumber - level) >= 0.005) {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
    set.call(slider,String(level))
    slider.dispatchEvent(new Event('input',{bubbles:true}))
    slider.dispatchEvent(new Event('change',{bubbles:true}))
  }
  return slider.valueAsNumber
}

const bar = 'section[class*="PlayerBar"]'
const playlistButton = '[class*="PageHeaderPlaylist_mainControls"] button[aria-label="Воспроизведение"]'

export async function connectMixer(show, player, showURL, playlistURL) {
  let base, quiet = false, ramp, timer, stopped = false
  const isShow = () => show.url().split(/[?#]/)[0] === showURL.split(/[?#]/)[0]
  const isPlaylist = (tab = player) => playlistURL && !tab.isClosed() &&
    tab.url().split(/[?#]/)[0] === playlistURL.split(/[?#]/)[0] && new URL(playlistURL).origin === playerOrigin
  let started = false, connecting = false

  async function ensurePlaylist() {
    if (!playlistURL || new URL(playlistURL).origin !== playerOrigin) return false
    if (isPlaylist()) return true
    const existing = show.context().pages().find(isPlaylist)
    if (existing) {
      player = existing
      started = false
      return true
    }
    // Leave sign-in and unrelated tabs untouched.
    if (!player.isClosed() && !['about:blank','chrome-error://chromewebdata/'].includes(player.url())) return false
    started = false
    if (player.isClosed()) {
      player = await show.context().newPage()
      if (stopped || !isShow()) return false
      await show.bringToFront()
    }
    await player.goto(playlistURL,{waitUntil:'domcontentloaded',timeout:12000})
    return isPlaylist()
  }

  const buttons = new Map([
    ['previous', 'Предыдущая песня'], ['next', 'Следующая песня'],
    ['pause', 'Пауза'], ['play', 'Воспроизведение']
  ])
  await show.exposeBinding('mandarinMusic', async ({frame}, command) => {
    if (frame !== show.mainFrame() || !isShow() || stopped || connecting) return false
    if (command !== 'connect' && !buttons.has(command)) return false
    connecting = true
    try {
      if (command === 'connect' || command === 'play') {
        if (!await ensurePlaylist()) return false
        if (command === 'connect') return true
        if (await player.locator(bar + ' button[aria-label="Пауза"]').isVisible()) return true
      }
      if (!isPlaylist() || (!started && command !== 'play')) return false
      const first = command === 'play' && !started
      const button = player.locator(first ? playlistButton : bar + ' button[aria-label="' + buttons.get(command) + '"]')
      if (first) await button.waitFor({state:'visible',timeout:12000})
      if (stopped || !isShow() || !isPlaylist() || await button.count() !== 1 || !await button.isVisible()) return false
      await button.click({timeout:1800})
      return true
    } catch {
      return false
    } finally {
      connecting = false
    }
  })
  const adjust = level => {
    if (player.isClosed() || !player.url().startsWith(playerOrigin + '/')) return null
    return player.evaluate(volume, {origin:playerOrigin, level}).catch(() => null)
  }

  function fade(ms, capture = false) {
    ramp = {ms, capture, target:base * (quiet ? 0.08 : 1)}
    schedule(0)
  }

  function schedule(ms) {
    clearTimeout(timer)
    if (!stopped) timer = setTimeout(tick, ms)
  }

  async function tick() {
    const current = ramp
    let value
    if (current?.start != null) {
      const progress = Math.min(1, (performance.now() - current.start) / current.ms)
      value = current.from + (current.target - current.from) * progress
      if (progress === 1) ramp = null
    }
    const actual = await adjust(value)
    if (stopped || (ramp && current !== ramp)) return
    if (actual == null) ramp = null
    if (actual != null) {
      if (current && current.start == null) {
        // The user may have moved the player slider since our last idle poll.
        if (current.capture) {
          base = actual
          current.target = base * 0.08
        }
        current.start = performance.now()
        current.from = actual
      } else if (!current && !ramp && !quiet) base = actual
      if (quiet && !ramp && base != null && actual > base * 0.08 + 0.01) fade(180)
    }
    if (!ramp && isShow()) {
      const state = isPlaylist() ? await player.evaluate(({bar,playlistButton}) => {
        const panel = document.querySelector(bar)
        const paused = !panel?.querySelector('button[aria-label="Пауза"]')
        if (!panel || (paused && !panel.querySelector('button[aria-label="Воспроизведение"]'))) return null
        return {paused, canStart:!!document.querySelector(playlistButton)}
      }, {bar,playlistButton}).catch(() => null) : null
      if (state && !state.paused) started = true
      await show.evaluate(({available, base, transport}) => {
        const status = document.getElementById('external-music')
        if (!status) return
        const text = transport ? (available ? 'Яндекс Музыка' : 'Яндекс Музыка · для регулировки громкости разверните Chrome') :
          available ? 'Яндекс Музыка · запускайте песни во второй вкладке. Приглушение подключено.' :
          'Регулятор Яндекса недоступен. Разверните окно Chrome и проверьте вторую вкладку. Если вкладка закрыта, нажмите «Подключить Яндекс Музыку» на пульте.'
        if (status.textContent !== text) status.textContent = text
        status.dispatchEvent(new CustomEvent('transport',{detail:transport}))
        const bg = document.getElementById('bg-level')
        if (available && base != null && !bg.matches(':active')) bg.value = Math.round(base * 100)
      }, {available:actual != null, base, transport:state && (started || state.canStart) ? state : null}).catch(() => {})
    }
    schedule(ramp && actual != null ? 24 : 400)
  }

  await show.exposeBinding('mandarinMix', ({frame}, value) => {
    if (frame !== show.mainFrame() || !isShow() || stopped || player.isClosed() || base == null) return
    if (typeof value === 'boolean') {
      if (quiet === value) return
      quiet = value
      fade(quiet ? 420 : 1050, quiet && !ramp)
    } else if (Number.isFinite(value) && value >= 0 && value <= 1) {
      base = value
      fade(80)
    }
  })

  function restore() {
    if (quiet || ramp) {
      quiet = false
      ramp = null
      if (base != null) return adjust(base)
    }
  }
  show.on('framenavigated', frame => { if (frame === show.mainFrame()) restore() })
  show.on('crash', restore)
  show.on('close', () => {
    stopped = true
    clearTimeout(timer)
    restore()
  })
  schedule(0)
}
