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

export function inspectPCM(samples) {
  if (!(samples instanceof Float32Array) || samples.length < 240)
    throw Error('The voice engine returned no playable audio.')
  let peak = 0,
    energy = 0
  for (const x of samples) {
    if (!Number.isFinite(x)) throw Error('The voice engine returned invalid audio.')
    peak = Math.max(peak, Math.abs(x))
    energy += x * x
  }
  const rms = Math.sqrt(energy / samples.length)
  if (peak < 0.002 || rms < 0.0002)
    throw Error('The voice engine generated silence. Test the generated voice in Settings.')
  return { peak, rms }
}
function wavURL(samples, rate) {
  const b = new ArrayBuffer(44 + samples.length * 2),
    v = new DataView(b)
  const tag = (offset, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(offset + i, s.charCodeAt(i))
  }
  tag(0, 'RIFF')
  v.setUint32(4, b.byteLength - 8, true)
  tag(8, 'WAVE')
  tag(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  tag(36, 'data')
  v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++)
    v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, samples[i] * 32767)), true)
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))
}

export function trimPCM(samples, rate) {
  inspectPCM(samples)
  let start = 0,
    end = samples.length
  while (start < end && Math.abs(samples[start]) < 0.002) start++
  while (end > start && Math.abs(samples[end - 1]) < 0.002) end--
  return samples.subarray(Math.max(0, start - Math.ceil(rate * 0.025)), end + Math.ceil(rate * 0.105))
}
export class Output {
  rendered = new Map()
  // Cache eight recent utterances for immediate replay in this session only.
  async render(text, voice, pace, signal) {
    const key = JSON.stringify([text, voice, pace])
    if (this.rendered.has(key)) return this.rendered.get(key)
    const data = await this.model.run({ text, voice, pace })
    if (signal.aborted) return data
    if (this.rendered.size >= 8) this.rendered.delete(this.rendered.keys().next().value)
    this.rendered.set(key, data)
    return data
  }
  clearPrivate() {
    this.stop(true)
    this.rendered.clear()
    this.model.stop()
    this.diagnostic = 'No generated audio yet.'
  }
  model = new Model('speak')
  clips = new Map()
  sources = new Set()
  until = 0
  context = null
  diagnostic = 'No generated audio yet.'
  player = null
  playerURL = null
  playerCancel = null
  preparePlayer() {
    if (typeof Audio === 'undefined') return
    if (!this.player) {
      this.player = new Audio()
      this.player.preload = 'auto'
      this.player.volume = 1
      this.player.muted = false
      this.player.playsInline = true
    }
    if (this.playerURL) URL.revokeObjectURL(this.playerURL)
    this.playerURL = wavURL(new Float32Array(1600), 16000)
    this.player.src = this.playerURL
    this.player.play().catch(() => {})
  }
  async playMedia(buffer, signal, onStart) {
    if (signal.aborted) return
    if (!this.player) throw Error('Speaker player unavailable. Try Web Audio in Settings.')
    const p = this.player
    this.mediaBuffer = buffer
    p.pause()
    if (this.playerURL) URL.revokeObjectURL(this.playerURL)
    this.playerURL = wavURL(buffer.getChannelData(0), buffer.sampleRate)
    p.src = this.playerURL
    p.volume = 1
    p.muted = false
    await new Promise((resolve, reject) => {
      let started = false,
        done = false
      const finish = (error) => {
        if (done) return
        done = true
        clearTimeout(timer)
        p.onplaying = p.onended = p.onerror = null
        signal.removeEventListener('abort', cancel)
        this.playerCancel = null
        this.mediaBuffer = null
        if (error) reject(error)
        else resolve()
      }
      const cancel = () => {
        p.pause()
        finish()
      }
      let timer = setTimeout(() => {
        p.pause()
        finish(Error('Speaker playback did not start. Try Web Audio or check your audio output.'))
      }, 8000)
      this.playerCancel = cancel
      p.onplaying = () => {
        if (started || done) return
        started = true
        clearTimeout(timer)
        this.diagnostic += ' · Media playback started'
        onStart()
        timer = setTimeout(
          () => {
            p.pause()
            finish(Error('Speaker playback timed out.'))
          },
          10000 + 1000 * buffer.duration,
        )
      }
      p.onended = () => finish()
      p.onerror = () => finish(Error('Speaker could not play the generated audio.'))
      signal.addEventListener('abort', cancel, { once: true })
      if (signal.aborted) return cancel()
      p.play().catch(() => finish(Error('Browser blocked speaker playback. Try Web Audio in Settings.')))
    })
  }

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
    if (this.mediaBuffer && !this.player.paused) {
      const offset = Math.floor(this.player.currentTime * this.mediaBuffer.sampleRate)
      const pcm = this.mediaBuffer.getChannelData(0).subarray(offset, offset + 512)
      return Math.min(1, 5 * Math.sqrt(pcm.reduce((a, x) => a + x * x, 0) / (pcm.length || 1)))
    }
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

  stop(release = false) {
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
    this.playerCancel?.()
    this.mediaTail = null
    if (release && this.player) {
      this.player.pause()
      this.player.removeAttribute('src')
      this.player.load()
    }
    if (release && this.playerURL) {
      URL.revokeObjectURL(this.playerURL)
      this.playerURL = null
    }
  }

  async schedule({ text, clip, voice, pace, device, signal, onStart, playback = 'webaudio' }) {
    if (signal.aborted) return
    if (voice === 'system') return this.deviceSpeech(text, device, pace, signal, onStart)
    const ctx = this.context
    let buffer
    if (clip && voice === 'am_michael') buffer = await this.clip(clip)
    else {
      const clean = text.replace(/[*#_`]/g, '').replace(/\bADAM\b/g, 'Adam')
      if (!clean.trim()) return
      const { samples, rate } = await this.render(clean, voice, pace, signal)
      if (signal.aborted) return
      const stats = inspectPCM(samples)
      if (!Number.isFinite(rate) || rate < 8000 || rate > 96000)
        throw Error('Invalid generated audio sample rate.')
      this.diagnostic =
        'Neural audio: ' + (samples.length / rate).toFixed(1) + ' s, RMS ' + stats.rms.toFixed(4)
      const pcm = trimPCM(samples, rate)
      buffer = ctx.createBuffer(1, pcm.length, rate)
      buffer.copyToChannel(pcm, 0)
    }
    if (signal.aborted) return
    if (playback === 'speaker') {
      // Start generating the next sentence while this one is playing.
      if (this.mediaTail) await this.mediaTail
      if (signal.aborted) return
      this.mediaTail = this.playMedia(buffer, signal, onStart)
      this.mediaTail.catch(() => {})
      return
    }
    if (ctx.state !== 'running') {
      await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1200))])
      if (ctx.state !== 'running') return this.playMedia(buffer, signal, onStart)
    }
    if (signal.aborted) return
    this.diagnostic += ' · Web Audio ' + ctx.state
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
    if (!this.data) {
      onStart()
      return
    }
    // Confirm audio energy instead of treating a scheduled buffer as audible.
    const detect = () => {
      if (signal.aborted || !this.sources.has(s)) return
      if (ctx.currentTime >= when && this.meter() > 0.003) {
        onStart()
        return
      }
      setTimeout(detect, 16)
    }
    detect()
  }

  async drain(signal) {
    if (this.mediaTail) await this.mediaTail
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
