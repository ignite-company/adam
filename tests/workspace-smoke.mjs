import { JSDOM } from 'jsdom'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
const app = new JSDOM(readFileSync('index.html', 'utf8'), { url: 'https://app.example/' })
const w = app.window
w.HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
w.HTMLDialogElement.prototype.close = function () {
  this.open = false
}
Object.assign(globalThis, {
  document: w.document,
  window: w,
  localStorage: w.localStorage,
  Option: w.Option,
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: () => {},
  OffscreenCanvas: class {
    getContext() {
      return {}
    }
  },
  confirm: () => true,
})
w.HTMLCanvasElement.prototype.getContext = () => ({})
let history = [],
  notes = [],
  work = [],
  calls = []
let connected = false
globalThis.fetch = async (path, opts) => {
  const { op, args } = JSON.parse(opts.body)
  calls.push(op)
  if (op === 'login') connected = true
  if (op === 'logout') connected = false
  if (!connected && op !== 'logout') return Response.json({ error: 'signed out' }, { status: 401 })
  if (op === 'sync')
    return Response.json({ history, notes, work, sources: [{ name: 'GitHub', configured: true }] })
  if (op === 'context')
    return Response.json({
      today: '2026-04-15',
      goal: 1000,
      collection: { recorded_gross_payments_usd: 350 },
      reports: [],
      delivery: { overdue: 2 },
    })
  if (op === 'exchange') history.push({ ...args, question: args.text })
  if (op === 'note') notes.push({ ...args, body: args.text })
  if (op === 'propose')
    work.push({
      id: args.id,
      lane: args.lane,
      title: args.text,
      instructions: args.plan,
      status: 'draft',
      approval: 'pending',
    })
  if (op === 'approve') {
    work[0].status = 'ready'
    work[0].approval = 'approved'
  }
  return Response.json({ verified: true, id: args.id, revoked: true })
}
await import('../app.js')
const el = (x) => document.getElementById(x),
  click = async (x) => {
    el(x).click()
    await delay(15)
  }
const btn = async (name) => {
  let b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === name)
  assert(b, name)
  b.click()
  await delay(15)
}
await delay(25)
assert.equal(el('mode').textContent, 'Sign in')
await click('mic')
assert(el('options').open)
el('owner-email').value = 'test@example.invalid'
el('owner-password').value = 'test'
await click('owner-submit')
assert(!el('options').open)
await click('sound')
for (const text of [
  'Hey Adam, how are you?',
  'How are we doing this month?',
  'Why are we behind?',
  'What would you do about it?',
  "Okay, let's do that.",
]) {
  await click('type')
  el('input').value = text
  await click('send')
  console.log(el('headline').textContent.slice(0, 40))
}
assert.equal(history.length, 5)
await click('mode')
await btn('Submit for review')
await btn('Approve internal task')
assert.equal(work[0].status, 'ready')
await btn('History')
await btn('Save to memory')
await btn('Save memory')
assert.equal(notes.length, 1)
await btn('Sources')
assert(el('entries').textContent.includes('GitHub'))
el('transcript').close()
await click('settings')
await click('owner-logout')
assert(el('entries').textContent === '')
// Simulate a returning owner with prior device consent. No weights or GPU required.
Object.defineProperty(navigator, 'gpu', { value: {} })
globalThis.Worker = class extends EventTarget {
  postMessage({ id, kind }) {
    assert.equal(kind, 'load')
    this.dispatchEvent(new MessageEvent('message', { data: { kind: 'ready', id } }))
  }
  terminate() {}
}
localStorage.setItem('adam-model-autoload', 'yes')
await click('mic')
el('owner-email').value = 'test@example.invalid'
el('owner-password').value = 'test'
await click('owner-submit')
assert.equal(el('load').textContent, 'Stop local AI')
await click('load')
assert.equal(localStorage.getItem('adam-model-autoload'), 'no')
await click('owner-logout')
console.log(calls.join(', '))
process.exit()
