export class OwnerReasoner {
  constructor() {
    this.worker = new Worker(new URL('./model.js', import.meta.url), { type: 'module' })
  }
  async load(model, progress) {
    const id = crypto.randomUUID()
    return new Promise((resolve, reject) => {
      let timer = setTimeout(() => finish(new Error('Model download timed out')), 180000)
      const finish = (e) => {
        clearTimeout(timer)
        this.worker.removeEventListener('message', on)
        this.worker.removeEventListener('error', fail)
        e ? reject(e) : resolve()
      }
      const fail = () => finish(new Error('Local model worker failed'))
      const on = ({ data: m }) => {
        if (m.id !== id) return
        if (m.kind === 'progress') progress(m.value)
        else if (m.kind === 'ready') finish()
        else if (m.kind === 'error') finish(new Error(m.message))
      }
      this.worker.addEventListener('message', on)
      this.worker.addEventListener('error', fail)
      this.worker.postMessage({ kind: 'load', id, model })
    })
  }
  async *stream(messages, signal) {
    if (signal.aborted) return
    const id = crypto.randomUUID(),
      queue = []
    let wake,
      done = false,
      error = null
    const notify = () => {
      if (wake) {
        const fn = wake
        wake = null
        fn()
      }
    }
    const on = ({ data: m }) => {
      if (m.id !== id) return
      if (m.kind === 'delta') queue.push(m.text)
      else if (m.kind === 'done') done = true
      else if (m.kind === 'error') {
        error = new Error(m.message)
        done = true
      }
      notify()
    }
    const cancel = () => {
      done = true
      this.worker.postMessage({ kind: 'cancel', id })
      notify()
    }
    const fail = () => {
      error = new Error('Local reasoning worker stopped')
      done = true
      notify()
    }
    const timer = setTimeout(() => {
      error = new Error('Local reasoning timed out')
      cancel()
    }, 60000)
    this.worker.addEventListener('message', on)
    this.worker.addEventListener('error', fail)
    signal.addEventListener('abort', cancel, { once: true })
    this.worker.postMessage({ kind: 'generate', id, messages })
    try {
      while (!done || queue.length) {
        if (signal.aborted) return
        if (queue.length) yield queue.shift()
        else await new Promise((r) => (wake = r))
      }
      if (error && !signal.aborted) throw error
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      this.worker.removeEventListener('message', on)
      this.worker.removeEventListener('error', fail)
    }
  }
  close() {
    this.worker.terminate()
  }
}
