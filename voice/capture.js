// Keep the audio render thread free of inference and layout work.
// Hardware rates vary with Bluetooth and the active iOS audio route.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.ratio = sampleRate / 16000
    this.left = this.ratio
    this.sum = this.index = this.power = 0
    this.frame = new Float32Array(320)
  }
  process(inputs) {
    const channel = inputs[0][0]
    if (!channel) return true
    for (let i = 0; i < channel.length; i++) {
      const sample = channel[i]
      const weight = Math.min(1, this.left)
      this.sum += sample * weight
      this.left -= weight
      if (this.left <= 1e-6) {
        const value = this.sum / this.ratio
        this.power += value * value
        this.frame[this.index++] = value
        this.left = this.ratio - (1 - weight)
        this.sum = sample * (1 - weight)
        if (this.index === 320) {
          this.port.postMessage({ frame: this.frame, level: Math.sqrt(this.power / 320) }, [
            this.frame.buffer,
          ])
          this.frame = new Float32Array(320)
          this.index = this.power = 0
        }
      }
    }
    return true
  }
}
registerProcessor('capture', Capture)
