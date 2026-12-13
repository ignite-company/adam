import test from 'node:test'
import assert from 'node:assert/strict'
import { route, pace, finances, evidence, alerts } from '../executive/brief.js'
import { LiveAssistant, timeline } from '../executive/client.js'
import { inspectPCM, trimPCM, Output } from '../voice/output.js'
import handler from '../api/adam.js'
import { readSource } from '../server/sources.mjs'

const records = {
  today: '2026-06-15',
  goal: 1200,
  collection: { recorded_gross_payments_usd: 300, latest_payment_at: '2026-06-14' },
  forecast: { projected_new_sales_usd: 890 },
  prospects: [{ company: 'Sample Co', stage: 'hot', next_action: 'Check timeline' }],
  risks: [],
  memory: [],
  trend: { days: 14, week: 40, prior: 20 },
}
async function answer(engine, turns, text) {
  turns.push({ role: 'user', content: text })
  let msg = ''
  for await (const d of engine.stream(turns, new AbortController().signal)) msg += d
  turns.push({ role: 'assistant', content: msg })
  engine.remember(turns, text, msg)
  await engine.saving
  return msg
}
test('cash measures never substitute forecast, missing or booked revenue', () => {
  assert.match(finances(records), /\$300 .*\$900/)
  assert.doesNotMatch(finances(records), /890/)
  assert.match(pace(records), /300 behind.+60 per remaining day/)
  assert.match(finances({ ...records, collection: null }), /can’t verify/)
  assert.equal(route('How are we doing this month?'), 'pace')
  assert.equal(route('How much have we collected this month?'), 'cash')
  assert.equal(route('How much did we collect last month?'), 'other')
  assert.equal(route('How much profit did we make?'), 'other')
  assert.equal(route('What if we doubled ad spend?'), 'scenario')
  assert.match(
    evidence('scenario', { scenario: { double_spend: 100, double_ad_sales: 200, double_total: 300 } }),
    /assumes no saturation/,
  )
  assert.equal(alerts(records).length, 1)
})
test('dialogue remembers the subject and prepares work without executing', async () => {
  const requests = [],
    notes = [],
    turns = []
  const ai = new LiveAssistant({
    call: async (op, a) => {
      requests.push(op)
      return op === 'context' ? records : { id: a.id, verified: true }
    },
    display: (x) => notes.push(x),
  })
  ai.persist = true
  assert.match(await answer(ai, turns, 'Hey Adam, how are you?'), /here/)
  assert.match(await answer(ai, turns, 'How are we doing this month?'), /behind/)
  assert.match(await answer(ai, turns, "Why do you think we're behind?"), /Sample Co/)
  assert.match(await answer(ai, turns, 'What would you do about it?'), /timeline/)
  assert.match(await answer(ai, turns, "Okay, let's do that."), /review/)
  assert.equal(notes.at(-1).kind, 'task')
  assert.match(await answer(ai, turns, 'Send an email to everybody'), /haven’t sent/)
  assert.ok(requests.every((x) => ['context', 'exchange'].includes(x)))
  assert.equal(timeline([{ id: 't', question: 'hi', answer: 'hello', topic: 'greet' }]).length, 2)
})
test('only evidence tools can be selected by the model', async () => {
  const used = []
  const ai = new LiveAssistant({
    call: async (op) => {
      used.push(op)
      return records
    },
  })
  ai.reasoner = {
    async *stream() {
      yield '{"tool":"send","search":"approved"}'
    },
  }
  assert.doesNotMatch(await answer(ai, [], 'Thoughts?'), /approved/)
  assert.deepEqual(used, ['context'])
})
test('reports require verified persistence and return the stored result', async () => {
  const ai = new LiveAssistant({
    call: async (op, a) => {
      assert.equal(op, 'report')
      assert.equal(a.topic, 'cfo')
      return { id: 'x', verified: true, summary: 'Stored.' }
    },
  })
  assert.match(await answer(ai, [], 'Create a finance report'), /Stored/)
  ai.call = async () => ({ verified: false })
  await assert.rejects(answer(ai, [], 'Run a CFO report'), /not verified/)
})
test('speech rejects silent output and trims padded inference', () => {
  assert.throws(() => inspectPCM(new Float32Array(5000)), /silence/)
  const samples = new Float32Array(30000)
  samples.fill(0.2, 6000, 13000)
  assert.equal(trimPCM(samples, 24000).length, 10120)
})
test('the gesture-activated player survives a turn boundary but is released on stop', () => {
  const out = new Output()
  let resets = 0
  out.player = {
    pause() {},
    removeAttribute() {
      resets++
    },
    load() {},
  }
  out.stop()
  assert.equal(resets, 0)
  out.stop(true)
  assert.equal(resets, 1)
})
const headers = {
  host: 'app.example',
  origin: 'https://app.example',
  'x-adam': '1',
  'content-type': 'application/json',
}
async function hit(op, args = {}, extra = {}) {
  const res = {
    headers: {},
    status(code) {
      this.code = code
      return this
    },
    setHeader(k, v) {
      this.headers[k] = v
    },
    json(data) {
      this.body = data
    },
  }
  await handler({ method: 'POST', headers: { ...headers, ...extra }, body: { op, args } }, res)
  return res
}
test('server rejects cross-origin, unknown tools and missing sessions', async () => {
  assert.equal((await hit('context', {}, { origin: 'https://malicious.example' })).code, 403)
  assert.equal((await hit('send')).code, 400)
  assert.equal((await hit('sync')).code, 401)
  await assert.rejects(readSource('__proto__'))
})
test('server gates cookies behind owner checks and rotates expired tokens', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push(url)
    if (url.includes('token?'))
      return Response.json({
        access_token: 'sample-access',
        refresh_token: 'sample-refresh',
        expires_in: 600,
      })
    if (opts.headers.Authorization === 'Bearer stale') return new Response('', { status: 401 })
    if (opts.headers.Authorization === 'Bearer denied') return new Response('', { status: 403 })
    return Response.json({ ok: true })
  })
  const login = await hit('login', { email: 'test@example.invalid', password: 'fake' })
  assert.equal(login.code, 200)
  assert.equal(login.body.access_token, undefined)
  assert.ok(
    login.headers['Set-Cookie'].every((x) =>
      ['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/'].every((flag) => x.split('; ').includes(flag)),
    ),
  )
  assert.equal(
    (await hit('sync', {}, { cookie: '__Host-adam-a=stale; __Host-adam-r=sample' })).code,
    200,
  )
  assert.ok(calls.some((x) => x.endsWith('grant_type=refresh_token')))
  assert.equal((await hit('source', { name: 'GitHub' }, { cookie: '__Host-adam-a=denied' })).code, 403)
  assert.ok(!calls.some((x) => x.includes('api.github.com')))
})
