// Dedicated workers avoid locking up the microphone, controls, and animation.
// Inference is serialized per model. Cancelled turns cannot schedule old speech.
export class Model {
  constructor(kind) {
    this.kind = kind
    this.jobs = new Map()
    this.id = 0
  }
  start() {
    const worker = (this.worker = new Worker(new URL('./inference.js', import.meta.url), {
      type: 'module',
    }))
    worker.onmessage = ({ data }) => {
      const job = this.jobs.get(data.id)
      if (!job) return
      if ('progress' in data) return job.progress?.(data.progress)
      this.jobs.delete(data.id)
      clearTimeout(job.timer)
      if (data.error) {
        this.ready = false
        job.reject(Error(this.message()))
      } else {
        this.ready = true
        job.resolve(data.result)
      }
    }
    worker.onerror = () => this.stop()
  }
  message() {
    return this.kind === 'listen'
      ? 'Whisper couldn’t start. Check your connection or choose Browser speech in Settings.'
      : 'Voice generation failed. Check your connection or try Device voice in Settings.'
  }
  stop() {
    this.worker?.terminate()
    this.worker = null
    this.ready = false
    for (const job of this.jobs.values()) {
      clearTimeout(job.timer)
      job.reject(Error(this.message()))
    }
    this.jobs.clear()
  }
  run(input, progress) {
    if (!this.worker) this.start()
    const id = ++this.id
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop(), this.ready ? 45000 : 180000)
      this.jobs.set(id, { resolve, reject, progress, timer })
      this.worker.postMessage(
        { id, kind: this.kind, input },
        input instanceof Float32Array ? [input.buffer] : [],
      )
    })
  }
}
