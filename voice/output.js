import { Model } from './models.js'

// Emit at sentence boundaries, or split a long clause at a word boundary.
// Avoid splitting decimals and currency values as new tokens arrive.
export function splitSpeech(text, done = false) {
  const parts = []
  while (text) {
    const end = text.search(/(?<=[.!?])\s+/)
    let cut = end > 0 && end <= 165 ? end : 0
    if (!cut && text.length > 165) {
      const space = text.lastIndexOf(' ', 165)
      cut = space > 0 ? space : 165
    }
    if (!cut && !done) break
    if (!cut) cut = text.length
    parts.push(text.slice(0, cut).trim())
    text = text.slice(cut).trimStart()
  }
  return { parts: parts.filter(Boolean), rest: text }
}

export class Output {
  model = new Model('speak')
  clips = new Map()
  sources = new Set()
  until = 0
  context = null

  unlock() {
    if (!this.context || this.context.state === 'closed') {
      const AC = window.AudioContext || window.webkitAudioContext
      if (!AC) throw Error('This browser has no audio support. Try Safari or Chrome.')
      this.context = new AC({ latencyHint: 'interactive' })
      this.analyser = this.context.createAnalyser()
      this.analyser.fftSize = 512
      this.data = new Float32Array(512)
      this.analyser.connect(this.context.destination)
      this.clips.clear()
    }
    const ctx = this.context
    const resumed = ctx.resume()
    // Initiate playback directly inside the gesture, including on Safari.
    const source = ctx.createBufferSource()
    source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate)
    source.connect(ctx.destination)
    source.start()
    return resumed
  }

  meter() {
    if (!this.sources.size) return 0
    this.analyser.getFloatTimeDomainData(this.data)
    let power = 0
    for (const x of this.data) power += x * x
    return Math.min(1, Math.sqrt(power / this.data.length) * 5)
  }

  clip(id) {
    if (!this.clips.has(id)) {
      const pending = fetch('/clips/' + id + '.mp3', { signal: AbortSignal.timeout(15000) })
        .then((r) => {
          if (!r.ok) throw Error()
          return r.arrayBuffer()
        })
        .then((bytes) => this.context.decodeAudioData(bytes))
        .catch(() => {
          this.clips.delete(id)
          throw Error('Couldn’t load audio. Check your connection and replay from History.')
        })
      this.clips.set(id, pending)
    }
    return this.clips.get(id)
  }

  stop() {
    for (const s of this.sources) {
      s.onended = null
      try {
        s.stop()
      } catch {}
      s.disconnect()
    }
    this.sources.clear()
    this.until = 0
    this.cancelDevice?.()
  }

  async schedule({ text, clip, voice, pace, device, signal, onStart }) {
    if (signal.aborted) return
    if (voice === 'system') return this.deviceSpeech(text, device, pace, signal, onStart)
    const ctx = this.context
    let buffer
    if (clip && voice === 'am_michael') buffer = await this.clip(clip)
    else {
      const clean = text.replace(/[*#_`]/g, '').replace(/\bADAM\b/g, 'Adam')
      if (!clean.trim()) return
      const { samples, rate } = await this.model.run({ text: clean, voice, pace })
      if (signal.aborted) return
      buffer = ctx.createBuffer(1, samples.length, rate)
      buffer.copyToChannel(samples, 0)
    }
    if (signal.aborted) return
    if (ctx.state !== 'running') throw Error('Audio paused. Tap replay in History to resume.')
    const s = ctx.createBufferSource()
    s.buffer = buffer
    s.playbackRate.value = clip && voice === 'am_michael' ? pace : 1
    s.connect(this.analyser)
    const when = Math.max(ctx.currentTime, this.until)
    this.until = when + buffer.duration / s.playbackRate.value
    this.sources.add(s)
    s.onended = () => {
      this.sources.delete(s)
      s.disconnect()
      if (!this.sources.size) this.drained?.()
    }
    s.start(when)
    onStart()
  }

  async drain(signal) {
    if (!this.sources.size || signal.aborted) return
    await new Promise((resolve, reject) => {
      const finish = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', finish)
        this.drained = null
        resolve()
      }
      const timer = setTimeout(
        () => {
          reject(Error('Playback paused. Tap replay in History.'))
          finish()
        },
        3000 + 1000 * Math.max(0, this.until - this.context.currentTime),
      )
      this.drained = finish
      signal.addEventListener('abort', finish, { once: true })
    })
  }

  deviceSpeech(text, device, pace, signal, onStart) {
    const synth = window.speechSynthesis
    if (!synth) throw Error('No device voices available. Choose Michael in Settings.')
    return new Promise((resolve, reject) => {
      const u = new SpeechSynthesisUtterance(text)
      const voices = synth.getVoices()
      const picked =
        voices.find((v) => v.voiceURI === device) ||
        voices.find((v) => /^(en)/i.test(v.lang) && /daniel|alex|aaron|guy|andrew|oliver/i.test(v.name))
      u.lang = picked?.lang || 'en-US'
      if (picked) u.voice = picked
      u.rate = pace
      const finish = (error) => {
        clearTimeout(timer)
        u.onstart = u.onend = u.onerror = null
        this.cancelDevice = null
        if (error) reject(Error('Device speech failed. Choose Michael in Settings.'))
        else resolve()
      }
      const timeout = () => {
        finish(true)
        synth.cancel()
      }
      let timer = setTimeout(timeout, 6500)
      this.cancelDevice = () => {
        finish()
        synth.cancel()
      }
      u.onstart = () => {
        clearTimeout(timer)
        timer = setTimeout(timeout, Math.max(12000, text.length * 160))
        onStart()
      }
      u.onend = () => finish()
      u.onerror = () => finish(true)
      if (signal.aborted) return finish()
      if (synth.paused) synth.resume()
      synth.speak(u)
    })
  }
}
