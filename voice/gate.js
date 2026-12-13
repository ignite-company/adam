// Consume 20 ms frames at 16 kHz. Preserve consonants before onset and
// distinguish a short knock from sustained speech over the loudspeaker.
export class Gate {
  constructor() {
    this.floor = 0.002
    this.reset()
  }
  reset() {
    this.frames = []
    this.started = false
    this.hot = this.quiet = 0
  }
  push(frame, level, { playing, pause }) {
    const limit = playing ? Math.max(0.032, this.floor * 5) : Math.max(0.008, this.floor * 3)
    const loud = level > limit
    if (!this.started && !playing) {
      const estimate = Math.min(level, 0.02)
      this.floor += (estimate - this.floor) * (loud ? 0.004 : 0.055)
    }
    this.frames.push(frame)
    if (!this.started) {
      if (this.frames.length > 18) this.frames.shift()
      this.hot = loud ? this.hot + 1 : Math.max(0, this.hot - 2)
      if (this.hot < (playing ? 8 : 4)) return
      this.started = true
      return 'start'
    }
    this.quiet = loud ? 0 : this.quiet + 20
    const threshold = pause + (this.frames.length < 65 ? 120 : 0)
    if (this.quiet >= threshold || this.frames.length >= 1350) return 'end'
  }
  samples() {
    const frames = this.frames.slice(0, this.frames.length - Math.max(0, this.quiet / 20 - 7))
    const pcm = new Float32Array(frames.length * 320)
    frames.forEach((frame, i) => pcm.set(frame, i * 320))
    return pcm
  }
  take() {
    const samples = this.samples()
    this.reset()
    return samples
  }
}
