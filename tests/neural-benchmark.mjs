import { fork } from 'node:child_process'
import { Worker } from 'node:worker_threads'
import { AudioContext } from 'node-web-audio-api'
import { Session } from '../voice/session.js'
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
const boot = performance.now()
const synth = fork(new URL('./kokoro-worker.mjs', import.meta.url), [], { serialization: 'advanced' })
const synthReady = new Promise((res) => synth.once('message', res))
const worker = new Worker(new URL('./whisper-worker.mjs', import.meta.url))
await new Promise((res) => worker.once('message', res))
await synthReady
console.log('Models loaded from disk in ms', Math.round(performance.now() - boot))
const clock = () => performance.now()
const ctx = new AudioContext({ sinkId: { type: 'none' }, sampleRate: 16000 })
let at
const session = new Session({
  show(phase, msg) {
    if (phase === 'error') throw Error(msg)
  },
  heard() {},
  last() {},
  timing({ end }, now) {
    at = now - end
  },
})
const out = session.output
out.context = ctx
out.analyser = ctx.createAnalyser()
out.analyser.connect(ctx.destination)
out.data = new Float32Array(512)
let seq = 0
worker.on('message', ({ id, text }) => {
  session.listener.jobs.get(id)(text)
  session.listener.jobs.delete(id)
})
session.listener.run = (pcm) =>
  new Promise((resolve) => {
    const id = ++seq
    session.listener.jobs.set(id, resolve)
    worker.postMessage({ pcm, id })
  })
session.options = {
  audible: true,
  voice: 'am_michael',
  method: 'local',
  pause: 680,
  follow: true,
  interrupt: true,
  pace: 1,
}
session.ai = {
  async *stream(turns) {
    const words = turns.at(-1).content.split(/ +/).length
    yield 'I heard ' + words + ' words this time.'
  },
}
out.model.run = (input) =>
  new Promise((resolve) => {
    synth.once('message', resolve)
    synth.send(input)
  })
globalThis.fetch = async (path) => new Response(readFileSync('.' + path))
await Promise.all(
  ['intro', 'limits', 'pipeline', 'focus', 'sales', 'challenge', 'thanks', 'hear', 'bye'].map((id) =>
    out.clip(id),
  ),
)
for (const file of ['intro', 'thanks', 'challenge', 'test']) {
  session.stop()
  out.rendered.clear()
  at = 0
  session.active = true
  session.listen()
  const b = await out.clip(file)
  const samples = b.getChannelData(0)
  const initial = clock()
  let lastLoud = initial
  let heard = false
  for (let i = 0; i < samples.length + 16000; i += 320) {
    const frame = new Float32Array(320)
    frame.set(samples.slice(i, i + 320))
    const level = Math.sqrt(frame.reduce((s, x) => s + x * x, 0) / 320)
    await wait(Math.max(0, initial + i / 16 - clock()))
    session.frame({ frame, level })
    if (level > 0.008) lastLoud = clock()
    if (session.phase === 'thinking') break
  }
  for (let i = 0; i < 10000; i++) {
    await wait(5)
    if (out.meter() > 0.03 && at) {
      heard = true
      break
    }
  }
  if (!heard) throw Error('No response audio for ' + file)
  console.log(file, session.history.at(-2)?.content, {
    jobs: seq,
    start: Math.round(at),
    meter: Math.round(clock() - lastLoud),
    heard,
  })
}
session.stop()
await ctx.close()
await worker.terminate()
synth.kill()
