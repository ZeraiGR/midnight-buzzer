const canvas = document.querySelector('#snow')
const ctx = canvas.getContext('2d')
const tree = document.querySelector('.spruce')
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const palette = ['#ffc939', '#ff475b', '#68edff', '#fff3a7', '#ff8b38']
const bulbs = []
// Квадратичные дуги повторяют провод на ёлке в spruce.svg.
for (const [x0, y0, x1, y1, x2, y2, count] of [
  [135,141,190,200,245,192,5],
  [241,191,198,256,96,264,7],
  [92,264,125,343,293,338,9],
  [293,338,223,432,48,419,11],
  [48,419,93,540,336,517,13],
]) {
  for (let i = 0; i < count; i++) {
    const t = (i + .5) / count
    const u = 1 - t
    bulbs.push([u*u*x0 + 2*u*t*x1 + t*t*x2, u*u*y0 + 2*u*t*y1 + t*t*y2])
  }
}

function glow(color) {
  const sprite = document.createElement('canvas')
  sprite.width = sprite.height = 64
  const g = sprite.getContext('2d')
  const gradient = g.createRadialGradient(32,32,1,32,32,32)
  gradient.addColorStop(0, '#ffffff')
  gradient.addColorStop(.21, color)
  gradient.addColorStop(.27, color + 'aa')
  gradient.addColorStop(.55, color + '45')
  gradient.addColorStop(1, color + '00')
  g.fillStyle = gradient
  g.fillRect(0,0,64,64)
  return sprite
}

const lamps = palette.map(glow)
const frost = glow('#daffff')
let width, height, flakes, origin, frame, last = 0

function layout() {
  const bounds = canvas.getBoundingClientRect()
  const spruce = tree.getBoundingClientRect()
  width = bounds.width
  height = bounds.height
  // The SVG has extra space above the star. Anchor the lights to the foot of the tree.
  const scale = spruce.width / 360
  origin = { x:spruce.left - bounds.left, y:spruce.bottom - bounds.top - 640 * scale, scale }
  const ratio = Math.min(devicePixelRatio, 1.5)
  canvas.width = width * ratio
  canvas.height = height * ratio
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  flakes = Array.from({length:Math.min(460, Math.ceil(width * height / 4200))}, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    depth: Math.random() ** 2,
    drift: Math.random() * 6.28,
  }))
  start()
}

function draw(now) {
  ctx.clearRect(0,0,width,height)
  ctx.save()
  ctx.translate(origin.x,origin.y)
  ctx.scale(origin.scale,origin.scale)
  bulbs.forEach(([x,y], i) => {
    ctx.globalAlpha = .67 + .33 * Math.sin(now / 410 - i * .87)
    ctx.drawImage(lamps[i % lamps.length], x-32, y-32, 64, 64)
  })
  ctx.globalAlpha = .58 + Math.sin(now / 860) * .19
  ctx.drawImage(lamps[0], 91, -28, 178, 178)
  ctx.restore()

  const step = Math.min(now - last, 80) / 1000
  ctx.fillStyle = '#faffff'
  for (const flake of flakes) {
    const near = flake.depth
    flake.y = (flake.y + (18 + 76 * near) * step) % (height + 14)
    const x = flake.x + Math.sin(now / 2100 + flake.drift) * (8 + 30 * near)
    const y = flake.y - 7
    ctx.globalAlpha = .28 + .43 * near
    if (near > .85) {
      ctx.drawImage(frost, x-10, y-10, 20, 20)
    } else {
      ctx.beginPath()
      ctx.arc(x, y, .7 + near * 2.8, 0, 2 * Math.PI)
      ctx.fill()
    }
  }
  ctx.globalAlpha = 1
  last = now
}

function animate(now) {
  if (now - last >= 32) draw(now)
  frame = requestAnimationFrame(animate)
}

function start() {
  cancelAnimationFrame(frame)
  if (document.hidden || !width || !height) return
  draw(performance.now())
  if (!motion.matches) frame = requestAnimationFrame(animate)
}

const observer = new ResizeObserver(layout)
observer.observe(canvas)
observer.observe(tree)
motion.addEventListener('change', start)
document.addEventListener('visibilitychange', start)
