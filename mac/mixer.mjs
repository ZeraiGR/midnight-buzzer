const playerOrigin = 'https://music.yandex.ru'

// Operate only the volume slider. The user starts playback in the official player.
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

export async function connectMixer(show, player, showURL) {
  let base, quiet = false, ramp, timer, stopped = false
  const isShow = () => show.url().split(/[?#]/)[0] === showURL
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
      await show.evaluate(({available, base}) => {
        const status = document.getElementById('external-music')
        if (!status) return
        const text = available ? 'Яндекс Музыка · приглушение подключено' :
          'Регулятор Яндекса недоступен. Разверните окно Chrome и проверьте вторую вкладку. Если закрыли её, перезапустите приложение.'
        if (status.textContent !== text) status.textContent = text
        const bg = document.getElementById('bg-level')
        if (available && base != null && !bg.matches(':active')) bg.value = Math.round(base * 100)
      }, {available:actual != null, base}).catch(() => {})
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
