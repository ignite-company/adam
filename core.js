const { PI, cos, sin, min, max, pow } = Math
const tau = PI * 2
// Draw in units of the core radius. A low-resolution second pass adds optical bloom.
export function renderer(canvas) {
  const ctx = canvas.getContext('2d')
  const bloom =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(100, 100)
      : document.createElement('canvas')
  bloom.width = bloom.height = 100
  const glow = bloom.getContext('2d')

  let seed = 9876
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const stars = Array.from({ length: 3600 }, () => [random() * tau, random(), random(), random()])
  let width,
    height,
    radius,
    last = 0,
    time = 0,
    amp = 0,
    focus = 0,
    active = 0
  function resize(w, h, scale) {
    width = canvas.width = Math.round(w * scale)
    height = canvas.height = Math.round(h * scale)
    radius = min(width * 0.332, height * 0.284, scale * 234)
    draw()
  }

  function halo(r, stops) {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
    for (const [at, color] of stops) g.addColorStop(at, color)
    ctx.fillStyle = g
    ctx.fillRect(-r, -r, 2 * r, 2 * r)
  }

  function arc(r, from, to, alpha, weight = 0.003) {
    ctx.lineWidth = weight
    ctx.strokeStyle = 'rgba(255,70,72,' + alpha + ')'
    ctx.beginPath()
    ctx.arc(0, 0, r, from, to)
    ctx.stroke()
  }

  function dial() {
    arc(1.28, 0, tau, 0.18)
    arc(1.34, 0, tau, 0.085)
    for (let i = 0; i < 240; i++) {
      const a = (tau * i) / 240
      const major = i % 10 === 0
      const size = major ? 0.052 : 0.018
      ctx.strokeStyle = major ? '#ff615980' : '#ff565449'
      ctx.lineWidth = major ? 0.005 : 0.003
      ctx.beginPath()
      ctx.moveTo(1.3 * cos(a), 1.3 * sin(a))
      ctx.lineTo((1.3 + size) * cos(a), (1.3 + size) * sin(a))
      ctx.stroke()
    }
    for (let i = 0; i < 4; i++) {
      const a = (i * PI) / 2
      arc(1.205, a + 0.16, a + 1.42, 0.19)
      arc(1.28, a - 0.07, a + 0.07, 0.9, 0.007)
      arc(1.34, a + 0.46 + time * 0.06, a + 0.8 + time * 0.06, 0.46, 0.005)
      ctx.fillStyle = '#ff504f'
      ctx.beginPath()
      ctx.arc(cos(a) * 1.28, sin(a) * 1.28, 0.014, 0, tau)
      ctx.fill()
    }
  }
  const count = 164
  const xy = Array.from({ length: count }, (_, i) => [
    (tau * i) / count,
    cos((tau * i) / count),
    sin((tau * i) / count),
  ])
  function filaments() {
    // Sweeping folded sheets. Adjacent contours collect into bright caustics.
    const t = time
    for (let layer = 0; layer < 5; layer++) {
      const offset = layer * 1.257
      const front = layer < 3
      const rows = front ? 32 : 21
      for (let j = 0; j < rows; j++) {
        const u = j / rows
        const v = u * 2 - 1
        const phase = offset + t * (layer % 2 ? 0.46 : -0.38) + v * 0.54
        const opacity = (front ? 0.32 : 0.155) * (0.45 + u) + amp * 0.05
        ctx.strokeStyle = 'rgba(255,' + (front ? 39 : 21) + ',23,' + opacity + ')'
        ctx.lineWidth = j % 13 === 0 ? 0.006 : 0.0032
        ctx.beginPath()
        for (let i = 0; i < count; i++) {
          const [a, x, y] = xy[i]
          const wave = sin(a * 3 + phase + t * 0.21 + sin(a * 2 - offset + t * 0.28))
          const twist = cos(2 * a + offset - t * 0.43 + wave * 0.66)
          const fold = sin(5 * a + offset + t * 0.5 + u * 1.5)
          const r =
            0.822 +
            0.132 * wave +
            0.089 * twist +
            0.035 * fold +
            v * (0.087 + 0.046 * twist) +
            0.018 * sin(8 * a + phase * 2 + v * 2) +
            amp * (0.052 * fold + 0.045 * sin(a * 9 + t * 4 + offset))
          ctx.lineTo(x * r, y * r)
        }
        ctx.closePath()
        ctx.stroke()
      }
    }
  }
  function draw() {
    if (!radius) return
    ctx.setTransform(radius, 0, 0, radius, width / 2, height / 2)
    ctx.clearRect(-width / radius, -height / radius, (width * 2) / radius, (height * 2) / radius)
    ctx.globalCompositeOperation = 'lighter'
    halo(2.25, [
      [0, '#090001'],
      [0.35, '#260003'],
      [0.64, '#21000388'],
      [1, '#16000000'],
    ])
    dial()
    ctx.save()
    ctx.scale(
      1 + active * 0.035 + amp * 0.085 - focus * 0.09,
      1 + active * 0.035 + amp * 0.085 - focus * 0.09,
    )
    ctx.rotate(time * 0.11)
    halo(1.22, [
      [0, '#00000000'],
      [0.45, '#18000155'],
      [0.72, '#ff000440'],
      [1, '#ff000000'],
    ])
    filaments()
    ctx.restore()
    for (const [angle, d, p, size] of stars) {
      const r = p < 0.37 ? pow(d, 0.36) * 1.02 : 0.78 + pow(d, 2.7) * 2.8
      const a = angle + time * (0.045 + p * 0.09)
      const x = r * cos(a) * (r > 1.6 ? 1.45 : 1),
        y = r * sin(a)
      const s = 0.002 + size ** 5 * 0.01
      ctx.globalAlpha = min(1, (0.5 + 0.44 * sin(angle * 8 + time * 1.3)) * (r > 1.4 ? 0.56 : 0.94))
      ctx.fillStyle = p > 0.83 ? '#ff9d80' : '#ff2229'
      ctx.fillRect(x, y, s, s)
    }
    ctx.globalAlpha = 1
    glow.clearRect(0, 0, 100, 100)
    glow.drawImage(
      canvas,
      width / 2 - radius * 1.5,
      height / 2 - radius * 1.5,
      radius * 3,
      radius * 3,
      0,
      0,
      100,
      100,
    )
    glow.globalCompositeOperation = 'destination-in'
    const mask = glow.createRadialGradient(50, 50, 35, 50, 50, 50)
    mask.addColorStop(0, 'white')
    mask.addColorStop(1, 'transparent')
    glow.fillStyle = mask
    glow.fillRect(0, 0, 100, 100)
    glow.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 0.62
    ctx.drawImage(bloom, -1.5, -1.5, 3, 3)
    ctx.globalAlpha = 1
  }
  return ({ now, level, phase, reduced, w, h, scale }) => {
    const dt = now - last
    last = now
    amp += (level - amp) * (level > amp ? 0.48 : 0.18)
    focus += ((phase === 'thinking' ? 1 : 0) - focus) * 0.12
    active += ((phase === 'listening' ? 1 : 0) - active) * 0.16
    if (!reduced) time += min(60, dt) * (0.00061 + focus * 0.00175 + amp * 0.0014)
    if (width !== Math.round(w * scale) || height !== Math.round(h * scale)) resize(w, h, scale)
    else if (!reduced || amp >= 0.01 || level) draw()
  }
}

// The audio thread never depends on a paint. Only one frame may be in flight.
export function visualize(canvas, meter) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let worker,
    render,
    busy = false,
    last = -Infinity
  const fallback = () => {
    worker?.terminate()
    worker = null
    busy = false
    const replacement = canvas.cloneNode()
    canvas.replaceWith(replacement)
    canvas = replacement
    render = renderer(canvas)
  }
  if (canvas.transferControlToOffscreen && typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./paint.js', import.meta.url), { type: 'module' })
      worker.onmessage = () => {
        busy = false
      }
      worker.onerror = fallback
      const surface = canvas.transferControlToOffscreen()
      worker.postMessage({ surface }, [surface])
    } catch {
      fallback()
    }
  } else render = renderer(canvas)
  function frame(now) {
    requestAnimationFrame(frame)
    if (
      busy ||
      document.hidden ||
      now - last < (motion.matches ? 100 : 22) ||
      document.querySelector('dialog[open]')
    )
      return
    last = now
    const data = {
      now,
      phase: document.body.dataset.phase,
      level: meter(),
      reduced: motion.matches,
      w: canvas.clientWidth,
      h: canvas.clientHeight,
      scale: min(devicePixelRatio, 2, 1800 / canvas.clientWidth),
    }
    if (worker) {
      busy = true
      worker.postMessage(data)
    } else render(data)
  }
  requestAnimationFrame(frame)
}
