const el = id => document.getElementById(id)
const video = el('rest-video')
const wink = el('wink')
let session = 0, storyTimer, winkTimer, movieTimer
let story = 0, movie = 0, nextWink = 0
const positions = new Map()

export function restClock(now) {
  const remaining = Math.ceil((new Date(2027,0,1) - now)/1000)
  const hours = Math.floor(remaining/3600)
  el('rest-date').textContent = remaining > 0 ? 'До Нового года' : 'С Новым годом!'
  const clock = el('rest-clock')
  clock.classList.toggle('long', hours >= 100)
  clock.textContent = remaining > 0
    ? [hours,Math.floor(remaining/60)%60,remaining%60].map(n => String(n).padStart(2,'0')).join(':')
    : '2027'
}

function clearMovie(node) {
  node.hidden = true
  node.onended = node.onplaying = node.onloadedmetadata = node.onerror = null
  node.pause()
  if (node.hasAttribute('src')) {
    URL.revokeObjectURL(node.src)
    node.removeAttribute('src')
    node.load()
  }
}

function startVideos(files, current) {
  if (files[0]?.name === 'wink.mp4') {
    wink.src = URL.createObjectURL(files.shift())
    wink.muted = true
    wink.onplaying = () => { wink.hidden = false }
    wink.onended = wink.onerror = () => { wink.hidden = true }
    const playWink = () => {
      if (current !== session) return
      if (!wink.closest('.portrait-frame').hidden) {
        wink.currentTime = 0
        wink.play().catch(() => { wink.hidden = true })
        nextWink = Date.now() + 300000
      }
      winkTimer = setTimeout(playWink, 300000)
    }
    winkTimer = setTimeout(playWink, Math.max(3000, nextWink - Date.now()))
  }
  let failures = 0
  function next() {
    clearTimeout(movieTimer)
    clearMovie(video)
    if (!files.length || current !== session || failures >= files.length) return
    const file = files[movie++ % files.length]
    const key = file.name + '/' + file.lastModified
    const src = URL.createObjectURL(file)
    video.src = src
    video.muted = true
    video.onloadedmetadata = () => {
      const offset = positions.get(key)
      if (offset && offset < video.duration - 3) video.currentTime = offset
    }
    video.onplaying = () => { failures = 0; video.hidden = false }
    video.onended = () => { positions.delete(key); next() }
    const skip = () => {
      if (current !== session || video.src !== src) return
      failures++
      next()
    }
    video.onerror = skip
    movieTimer = setTimeout(() => {
      positions.set(key,video.currentTime)
      next()
    },45000)
    video.play().catch(skip)
  }
  next()
}

export async function restMode(enabled) {
  const current = ++session
  clearInterval(storyTimer)
  clearTimeout(movieTimer)
  clearTimeout(winkTimer)
  clearMovie(wink)
  clearMovie(video)
  if (!enabled) return
  import('./facts.js').then(({facts}) => {
    if (session !== current) return
    const rotate = () => {
      const item = facts[story++ % facts.length]
      el('rest-topic').textContent = item.topic + '  ·  2026'
      el('rest-fact').textContent = item.text
    }
    rotate()
    storyTimer = setInterval(rotate, 15000)
  }).catch(() => { el('rest-topic').textContent = 'Семейное шоу' })
  if (!window.mandarinRest) return
  const loaded = await window.mandarinRest().catch(() => false)
  if (session !== current || !loaded) return
  const input = el('rest-files')
  startVideos(Array.from(input.files),current)
  input.value = ''
}
