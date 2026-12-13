import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { setImmediate as tick } from 'node:timers/promises'
import { lines, scenario } from '../assistant.js'
import { Gate } from '../voice/gate.js'
import { Output, splitSpeech } from '../voice/output.js'
import { Session } from '../voice/session.js'

function session() {
  const s = new Session({ show() {}, heard() {}, last() {}, timing() {} })
  s.options = { method: 'local', follow: true, interrupt: true, pause: 680, audible: true }
  s.active = true
  return s
}
function feed(s, count, level) {
  for (let i = 0; i < count; i++) s.frame({ frame: new Float32Array(320).fill(level), level })
}

test('every built-in reply has an MP3', () => {
  for (const key in lines) {
    const file = readFileSync(new URL('../clips/' + key + '.mp3', import.meta.url))
    assert.ok(file.length > 5000)
    assert.equal(file.toString('ascii', 0, 3), 'ID3')
  }
  assert.equal(scenario("Let's practice a sales call."), 'sales')
  assert.equal(scenario('We book the appointment.', 'sales'), 'objection')
  assert.equal(scenario('Stop', 'objection'), 'bye')
})

for (const sampleRate of [44100, 48000]) {
  test('worklet outputs 20 ms mono PCM at ' + sampleRate + ' Hz', () => {
    const frames = []
    let Capture
    runInNewContext(readFileSync(new URL('../voice/capture.js', import.meta.url), 'utf8'), {
      sampleRate,
      AudioWorkletProcessor: class {},
      registerProcessor(_, klass) {
        Capture = klass
      },
    })
    const processor = new Capture()
    processor.port = { postMessage: (data) => frames.push(data) }
    for (let i = 0; i < sampleRate; i += 128)
      processor.process([[new Float32Array(Math.min(128, sampleRate - i)).fill(0.25)]])
    assert.equal(frames.length, 50)
    assert.ok(frames.every((x) => x.frame.length === 320 && Math.abs(x.level - 0.25) < 0.0001))
  })
}
test('silence and taps are ignored, a pause keeps the start of an utterance', () => {
  const gate = new Gate()
  function push(level) {
    return gate.push(new Float32Array(320).fill(level), level, { playing: false, pause: 680 })
  }
  for (let i = 0; i < 220; i++) assert.equal(push(0.002), undefined)
  push(0.1)
  push(0.001)
  assert.equal(gate.started, false)
  for (let i = 0; i < 60; i++) push(0.1)
  for (let i = 0; i < 25; i++) assert.equal(push(0.002), undefined)
  push(0.1)
  for (let i = 0; i < 33; i++) assert.equal(push(0.001), undefined)
  assert.equal(push(0.001), 'end')
  const samples = gate.take()
  assert.ok(samples[0] < 0.01)
  assert.ok(samples.length > 320 * 85)
})

test('a resumed thought invalidates the early transcript', async () => {
  const s = session()
  let calls = 0
  s.listener.run = async () => (++calls === 1 ? 'partial' : 'complete')
  s.output.schedule = async ({ onStart }) => onStart()
  s.listen()
  feed(s, 70, 0.09)
  feed(s, 25, 0)
  feed(s, 35, 0.09)
  feed(s, 34, 0)
  await tick()
  assert.equal(s.history[0].content, 'complete')
  assert.equal(s.phase, 'listening')
  s.stop()
})

test('sustained speech cancels playback, keeps onset and reopens capture', async () => {
  const s = session()
  s.output.schedule = async ({ onStart }) => onStart()
  s.output.drain = (signal) =>
    new Promise((resolve) => signal.addEventListener('abort', () => resolve()))
  const task = s.answer('Can you hear me?')
  await tick()
  const old = s.turn.signal
  feed(s, 2, 0.08)
  feed(s, 3, 0)
  assert.equal(s.phase, 'speaking')
  feed(s, 8, 0.08)
  await task
  assert.equal(s.phase, 'listening')
  assert.equal(old.aborted, true)
  assert.ok(s.gate.frames.length >= 8)
  s.stop()
})

test('stop during transcription discards its late result and releases the microphone', async () => {
  const s = session()
  let done,
    released = false
  s.listener.run = () => new Promise((resolve) => (done = resolve))
  s.stream = {
    getTracks: () => [
      {
        stop() {
          released = true
        },
      },
    ],
  }
  s.listen()
  feed(s, 70, 0.12)
  feed(s, 34, 0)
  assert.equal(s.phase, 'thinking')
  s.stop()
  done('hello')
  await tick()
  assert.equal(s.history.length, 0)
  assert.ok(released)
  assert.equal(s.phase, 'idle')
})
test('text streaming preserves numbers and does not wait for the entire reply', async () => {
  assert.deepEqual(splitSpeech('About 2.5 hours. I would'), {
    parts: ['About 2.5 hours.'],
    rest: 'I would',
  })
  const s = session()
  const seen = []
  let next
  s.ai = {
    async *stream() {
      yield 'Start here. Second'
      await new Promise((resolve) => (next = resolve))
      yield ' sentence.'
    },
  }
  s.output.schedule = async ({ text, onStart }) => {
    seen.push(text)
    onStart()
  }
  const task = s.answer('Where to begin?')
  await tick()
  assert.deepEqual(seen, ['Start here.'])
  next()
  await task
  assert.deepEqual(seen, ['Start here.', 'Second sentence.'])
  assert.equal(s.phase, 'listening')
  s.stop()
})

test('Web Audio schedules adjacent buffers and drops stale generation', async () => {
  const out = new Output()
  const starts = [],
    stops = []
  out.context = {
    state: 'running',
    currentTime: 1,
    createBufferSource: () => ({
      playbackRate: {},
      connect() {},
      disconnect() {},
      start(t) {
        starts.push(t)
      },
      stop() {
        stops.push(1)
      },
    }),
  }
  out.clip = async () => ({ duration: 2.5 })
  const ctrl = new AbortController()
  const part = { clip: 'test', voice: 'am_michael', pace: 1, signal: ctrl.signal, onStart() {} }
  await out.schedule(part)
  await out.schedule(part)
  assert.deepEqual(starts, [1, 3.5])
  const pending = out.schedule(part)
  ctrl.abort()
  out.stop()
  await pending
  assert.deepEqual(starts, [1, 3.5])
  assert.equal(stops.length, 2)
})
