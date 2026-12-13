import { visualize } from './core.js'
import { Session } from './voice/session.js'
import { LiveAssistant, request, timeline } from './executive/client.js'
import { OwnerReasoner } from './executive/reasoner.js'
import { lanes, alerts } from './executive/brief.js'
const $ = (id) => document.getElementById(id)
const hour = new Date().getHours()
const greetingOwner =
  'Good ' + (hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening') + ', Asher.'
let greeting = 'Welcome back.'
$('headline').textContent = greeting

const title = (button, name) => {
  button.setAttribute('aria-label', name)
  button.title = name
}
const icon = (button, id) => button.querySelector('use').setAttribute('href', '#' + id)
const fieldNames = ['pace', 'voice', 'follow', 'pause', 'interrupt', 'playback', 'model', 'persist']
const prefsKey = 'adam-preferences-6'
let prefs = {}
try {
  prefs = JSON.parse(localStorage.getItem(prefsKey)) || {}
} catch {}
let audible = true,
  typing = false,
  pendingAction = null
const consent = new Set()

for (const id of fieldNames) {
  const el = $(id)
  if (el.type === 'checkbox') {
    if (typeof prefs[id] === 'boolean') el.checked = prefs[id]
  } else if ([...el.options].some((o) => o.value === prefs[id])) el.value = prefs[id]
  el.onchange = () => {
    prefs[id] = el.type === 'checkbox' ? el.checked : el.value
    try {
      localStorage.setItem(prefsKey, JSON.stringify(prefs))
    } catch {}
    if (live) {
      live.persist = $('persist').checked
      if (id === 'persist' && live.persist) sync().catch(() => warn('Sync unavailable'))
    }
  }
}
function options() {
  return {
    voice: $('voice').value,
    pace: +$('pace').value,
    pause: +$('pause').value,
    method: 'local',
    follow: $('follow').checked,
    interrupt: $('interrupt').checked,
    playback: $('playback').value,
    audible,
  }
}
function caption(headline, hint, compact = false) {
  $('headline').textContent = headline
  $('hint').textContent = hint
  $('caption').classList.toggle('compact', compact)
  if (compact) $('headline').scrollTop = $('headline').scrollHeight
}
function show(phase, text) {
  document.body.dataset.phase = phase
  const idle = ['idle', 'error', 'reply'].includes(phase)
  const playing = ['speaking', 'thinking'].includes(phase)
  $('end').hidden = !session.active || ['opening', 'loading'].includes(phase)
  $('sound').hidden = session.active && !['opening', 'loading'].includes(phase)
  $('sound').disabled = ['opening', 'loading', 'thinking'].includes(phase)
  icon(
    $('mic'),
    idle
      ? 'microphone'
      : phase === 'listening'
        ? 'stop'
        : session.active && playing
          ? 'microphone'
          : 'stop',
  )
  const action = idle
    ? 'Start conversation'
    : session.active && playing
      ? 'Interrupt and listen'
      : 'Stop'
  title($('mic'), action)
  title($('orb'), action)
  switch (phase) {
    case 'idle':
      caption(greeting, session.ai ? 'Tap the mic to start a conversation' : 'Sign in to talk to ADAM')
      break
    case 'opening':
      caption('Connecting…', text)
      break
    case 'loading':
      caption(text, 'First use may take a minute. Keep this tab open.', true)
      break
    case 'error':
      caption(text, 'Open History to replay, or mute to use text.', true)
      break
    case 'listening':
      caption(text || 'Listening…', text ? 'Listening' : 'Speak naturally. Pause to send.', !!text)
      break
    case 'thinking':
      caption(
        text || 'Thinking…',
        session.active ? 'Tap the mic to interrupt' : 'Preparing a reply',
        !!text,
      )
      break
    case 'speaking':
      caption(
        text,
        session.active ? 'Speaking · Tap the mic to interrupt' : 'Speaking · Tap to stop',
        true,
      )
      break
    case 'reply':
      caption(text, 'Tap the mic to talk', true)
      break
  }
}
const session = new Session({
  show,
  timing({ end, source, offset }, time) {
    $('metrics').textContent =
      source +
      ' to playback signal: ' +
      Math.round(time - end) +
      ' ms' +
      (offset ? ' (includes ' + offset + ' ms of silence).' : '.') +
      ' Excludes speaker output delay.'
  },
  last(text) {
    caption(text, 'Listening for your reply', true)
  },
  heard() {
    caption('Listening…', 'Pause to send or tap to finish')
    title($('mic'), 'Finish speaking')
  },
})
session.stop()
visualize($('field'), () => session.meter())

function keyboard(open) {
  typing = open
  document.body.classList.toggle('typing', open)
  $('composer').hidden = !open
  $('controls').hidden = open
  if (open) {
    session.stop()
    caption('What’s on your mind?', 'Ask about your business')
    $('input').focus()
  } else $('input').blur()
}
window.visualViewport?.addEventListener('resize', () => {
  if (window.visualViewport.scale === 1)
    document.body.style.setProperty('--height', window.visualViewport.height + 'px')
})
function start({ mic = false, text = '', replay = null, preview = false } = {}) {
  if (!live && !preview) return open('options')
  const owner = live
  const config = options()
  if (preview || replay) config.audible = true
  config.preRecorded = false
  config.test = preview
  const notices = []
  if (mic && !consent.has('local'))
    notices.push({ key: 'local', message: 'Whisper uses about 60 MB on first use.' })
  if (config.audible && !consent.has('kokoro'))
    notices.push({ key: 'kokoro', message: 'Kokoro speech uses about 90 MB plus runtime files.' })
  const run = async () => {
    if (owner !== live) return
    notices.forEach((n) => consent.add(n.key))
    keyboard(false)
    if ((await session.prepare(config, mic)) && !mic && live === owner) {
      $('input').value = ''
      session.answer(text, undefined, replay)
    }
  }
  if (!notices.length) return run()
  pendingAction = run
  $('setupTitle').textContent = mic ? 'Talk to ADAM' : 'Enable voice'
  $('disclosure').textContent = notices.map((n) => n.message).join(' ')
  $('allow').textContent = mic ? 'Start listening' : 'Continue'
  $('setup').showModal()
}
$('allow').onclick = () => {
  $('setup').close()
  pendingAction?.()
  pendingAction = null
}
$('alternative').onclick = () => {
  $('setup').close()
  $('settings').click()
}
$('mic').onclick = $('orb').onclick = () => {
  if (typing) keyboard(false)
  if (['idle', 'error', 'reply'].includes(session.phase)) start({ mic: true })
  else session.action()
}
$('end').onclick = () => session.stop()
$('type').onclick = () => (live ? keyboard(true) : open('options'))
$('dismiss').onclick = () => {
  keyboard(false)
  session.stop()
}
$('composer').onsubmit = (e) => {
  e.preventDefault()
  const text = $('input').value.trim()
  if (text) start({ text })
}
$('sound').onclick = () => {
  audible = !audible
  icon($('sound'), audible ? 'volume' : 'mute')
  title($('sound'), audible ? 'Mute replies' : 'Unmute replies')
  if (!audible && session.phase === 'speaking') {
    const reply = $('headline').textContent
    session.stop()
    session.set('reply', reply)
  }
}
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close()
function open(id) {
  keyboard(false)
  session.stop()
  if (id === 'options') $('diagnostic').textContent = session.output.diagnostic
  $(id).showModal()
}
$('settings').onclick = () => open('options')
$('audition').onclick = () => {
  $('options').close()
  start({
    preview: true,
    replay: { content: 'I can hear the difference. This voice was generated here on your device.' },
  })
}
let live = null,
  state = { history: [], notes: [], work: [], sources: [] },
  suggestion = null,
  page = 'history',
  warning = '',
  notices = []
let lastCheck = 0,
  epoch = 0,
  reports = []

function badge() {
  $('mode').textContent = !live
    ? 'Sign in'
    : warning ||
      { task: 'Review task', note: 'Review memory', draft: 'Review draft' }[suggestion?.kind] ||
      (state.work.some((w) => w.approval === 'pending') ? 'Pending review' : notices[0]) ||
      (live.reasoner ? 'Private · Local AI' : 'Private · Records')
}
function display(item) {
  suggestion = item
  badge()
}
function warn(message) {
  warning = message
  badge()
}
function lock(message) {
  epoch++
  live?.close()
  live = null
  session.stop()
  session.ai = null
  session.output.clearPrivate()
  session.listener.stop()
  session.history = []
  state = { history: [], notes: [], work: [], sources: [] }
  suggestion = pendingAction = null
  notices = []
  reports = []
  warning = ''
  consent.clear()
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
  $('entries').replaceChildren()
  $('feedback').textContent = $('input').value = $('owner-password').value = $('owner-email').value = ''
  $('owner-login').hidden = false
  $('owner-logout').hidden = true
  $('owner-status').textContent = message
  $('load').disabled = true
  $('load').textContent = 'Download and start local AI'
  $('progress').textContent = ''
  $('model').disabled = false
  greeting = 'Welcome back.'
  keyboard(false)
  caption(greeting, 'Sign in to talk to ADAM')
  badge()
}
async function sync(owner = live) {
  if (!owner) return
  await owner.saving
  const data = await request('sync')
  if (owner !== live) return
  state = data
  if (owner.persist && !session.active && ['idle', 'reply', 'error'].includes(session.phase))
    session.history = timeline(data.history)
  badge()
}
async function check(owner = live) {
  if (!owner) return
  const c = await request('context', { query: '' })
  if (owner !== live) return
  lastCheck = Date.now()
  reports = c.reports || []
  notices = alerts(c)
  badge()
}
async function connect(credentials) {
  const ticket = ++epoch
  $('owner-submit').disabled = true
  try {
    if (credentials) await request('login', credentials)
    const data = await request('sync')
    if (ticket !== epoch) return
    state = data
    live = new LiveAssistant({ display, warn })
    live.persist = $('persist').checked
    session.ai = live
    greeting = greetingOwner
    session.history = live.persist ? timeline(state.history) : []
    $('load').disabled = false
    if (localStorageSafe() === 'yes' && navigator.gpu && !live.reasoner) $('load').click()
    $('owner-login').hidden = true
    $('owner-logout').hidden = false
    $('owner-status').textContent = 'Owner verified. Your business records are connected.'
    $('owner-email').value = ''
    $('options').close()
    session.stop()
    badge()
    check().catch(() => {})
  } catch (error) {
    if (ticket === epoch)
      lock(
        credentials
          ? 'Couldn’t verify this account. Check your sign-in and connection.'
          : 'Sign in to connect your business records.',
      )
    if (credentials && !$('options').open) open('options')
  } finally {
    $('owner-submit').disabled = false
  }
}
$('owner-login').onsubmit = (e) => {
  e.preventDefault()
  const password = $('owner-password').value
  $('owner-password').value = ''
  $('owner-status').textContent = 'Checking access…'
  connect({ email: $('owner-email').value.trim(), password })
}
$('owner-logout').onclick = async () => {
  changes?.postMessage('logout')
  lock('Signing out…')
  try {
    const data = await request('logout')
    $('owner-status').textContent = data.revoked
      ? 'Signed out.'
      : 'Local session cleared. Remote revocation was not verified.'
  } catch {
    $('owner-status').textContent = 'Sign-out failed. Reconnect and sign out again.'
    open('options')
  }
}
function localStorageSafe(value) {
  try {
    if (value) localStorage.setItem('adam-model-autoload', value)
    return localStorage.getItem('adam-model-autoload')
  } catch {
    return null
  }
}
$('load').onclick = async () => {
  if (!live) return
  const owner = live
  const status = $('progress')
  if (owner.reasoner) {
    localStorageSafe('no')
    owner.reasoner.close()
    owner.reasoner = null
    $('load').textContent = 'Download and start local AI'
    $('model').disabled = false
    status.textContent = 'On-device model stopped.'
    badge()
    return
  }
  if (!navigator.gpu) {
    status.textContent = 'WebGPU is unavailable. Records and internal tasks still work.'
    return
  }
  $('model').disabled = $('load').disabled = true
  let engine
  try {
    engine = new OwnerReasoner()
    status.textContent = 'Preparing private reasoning…'
    await engine.load($('model').value, (p) => {
      if (live === owner) status.textContent = 'Loading local AI · ' + p + '%'
    })
    if (owner !== live) {
      engine.close()
      return
    }
    owner.reasoner = engine
    localStorageSafe('yes')
    status.textContent = 'Ready. Advice is generated locally and may be wrong.'
    $('load').textContent = 'Stop local AI'
    badge()
  } catch {
    engine?.close()
    if (live !== owner) return
    localStorageSafe('no')
    status.textContent = 'This model could not load. Try the smaller model.'
  } finally {
    if (live === owner) {
      $('load').disabled = false
      $('model').disabled = !!owner.reasoner
    }
  }
}

const entries = $('entries')
function el(parent, tag, value, cls) {
  const node = document.createElement(tag)
  if (value != null) node.textContent = value
  if (cls) node.className = cls
  parent.append(node)
  return node
}
function action(parent, label, fn, cls = '') {
  const b = el(parent, 'button', label, cls)
  b.type = 'button'
  b.onclick = async () => {
    if (b.disabled || !live) return
    b.disabled = true
    try {
      await fn()
    } catch (error) {
      $('feedback').textContent = error.status
        ? error.message
        : 'Couldn’t verify that change. Refresh before retrying.'
    } finally {
      b.disabled = false
    }
  }
  return b
}
function select(parent, label, options, choice) {
  const node = el(el(parent, 'label', label), 'select')
  Object.entries(options).forEach(([key, value]) => node.add(new Option(value, key)))
  node.value = choice
  return node
}
function edit(parent, label, value, maxLength = 1000) {
  const node = el(parent, 'textarea')
  node.setAttribute('aria-label', label)
  node.placeholder = label
  node.value = value || ''
  node.maxLength = maxLength
  return node
}
async function change(op, args) {
  const owner = live
  const result = await request(op, args)
  if (owner !== live) return
  if (!result.verified || (result.id !== args.id && !result.duplicate)) throw Error()
  suggestion = null
  warning = ''
  await sync()
  if (owner !== live) return
  render()
  $('feedback').textContent = result.duplicate
    ? 'Already saved.'
    : {
        propose: 'Pending approval. No external action taken.',
        approve: 'Internal task activated.',
        reject: 'Task rejected.',
        finish: 'Marked complete by you.',
        note: 'Saved in memory.',
        forget_note: 'Removed from memory.',
        forget_exchange: 'Conversation entry removed.',
      }[op]
}
const kinds = Object.fromEntries(
  'preference event decision lesson goal commitment recommendation outcome client observation assumption'
    .split(' ')
    .map((k) => [k, k[0].toUpperCase() + k.slice(1)]),
)
function noteEdit(parent, n = {}) {
  const kind = select(parent, 'Memory type', kinds, n.kind || 'observation')
  const body = edit(parent, 'What should ADAM remember?', n.body)
  action(
    parent,
    'Save memory',
    () => {
      if (body.value.trim().length < 2) {
        $('feedback').textContent = 'Enter a memory first.'
        return
      }
      return change('note', {
        id: n.id || crypto.randomUUID(),
        text: body.value,
        kind: kind.value,
        version: n.updated_at,
      })
    },
    'primary',
  )
}
function taskEdit(parent, s = {}) {
  const lane = select(parent, 'Responsibility', lanes, s.lane || 'coo')
  const title = edit(parent, 'Task title', s.title, 240)
  title.rows = 1
  const body = edit(parent, 'Plan or draft', s.plan, 2000)
  const due = el(el(parent, 'label', 'Due · device time'), 'input')
  due.type = 'datetime-local'
  el(
    parent,
    'p',
    'Approval adds this to your internal list only. No external action or notification will run.',
  )
  action(
    parent,
    'Submit for review',
    () => {
      if (title.value.trim().length < 2 || body.value.trim().length < 2) {
        $('feedback').textContent = 'Add a title and plan.'
        return
      }
      return change('propose', {
        id: crypto.randomUUID(),
        text: title.value,
        plan: body.value,
        lane: lane.value,
        due: due.value ? new Date(due.value).toISOString() : null,
      })
    },
    'primary',
  )
}
function render() {
  entries.replaceChildren()
  $('feedback').textContent = warning
  for (const b of document.querySelectorAll('[data-page]'))
    b.setAttribute('aria-pressed', String(b.dataset.page === page))
  if (page === 'notes') {
    el(
      entries,
      'p',
      'Owner notes are separate from imported evidence. Edit an outdated note to replace it. Removing a note leaves conversation history intact.',
    )
    const form = el(entries, 'details')
    el(form, 'summary', 'Add memory')
    noteEdit(form, suggestion?.kind === 'note' ? suggestion : {})
    form.open = suggestion?.kind === 'note'
    for (const n of state.notes) {
      const group = el(entries, 'details')
      el(group, 'summary', kinds[n.kind] + ' · ' + n.body.slice(0, 72))
      noteEdit(group, n)
      action(group, 'Remove memory', () => {
        if (confirm('Delete this saved memory across devices?'))
          return change('forget_note', { id: n.id, version: n.updated_at })
      })
    }
  } else if (page === 'work') {
    for (const notice of notices) el(entries, 'p', notice)
    const form = el(entries, 'details')
    el(form, 'summary', suggestion?.kind === 'draft' ? 'Review private draft' : 'Prepare internal task')
    taskEdit(
      form,
      suggestion?.kind === 'draft'
        ? { title: 'Review follow-up', plan: suggestion.body, lane: 'cro' }
        : suggestion || {},
    )
    form.open = ['draft', 'task'].includes(suggestion?.kind)
    for (const w of state.work) {
      const group = el(entries, 'article')
      el(
        group,
        'small',
        lanes[w.lane] +
          ' · ' +
          (w.status === 'draft' ? 'Pending approval' : w.status) +
          (w.due_at ? ' · ' + new Date(w.due_at).toLocaleString() : ''),
      )
      el(group, 'h4', w.title)
      el(group, 'p', w.instructions)
      const row = el(group, 'div', '', 'row')
      if (w.status === 'draft') {
        action(row, 'Approve internal task', () => change('approve', { id: w.id }))
        action(row, 'Reject', () => change('reject', { id: w.id }))
      }
      if (w.status === 'ready') action(row, 'I completed this', () => change('finish', { id: w.id }))
    }
    const reportsBox = el(entries, 'details')
    el(reportsBox, 'summary', 'Executive reports')
    const reportType = select(reportsBox, 'Report', lanes, 'cfo')
    const info = el(reportsBox, 'p', 'Database snapshots. No external agents are running.')
    action(
      reportsBox,
      'Generate and save',
      async () => {
        const result = await request('report', { topic: reportType.value, id: crypto.randomUUID() })
        if (!result.verified || !result.id) throw Error()
        info.textContent = 'Saved · ' + result.summary
        await check()
      },
      'wide',
    )
    for (const r of reports)
      el(
        reportsBox,
        'p',
        new Date(r.created_at).toLocaleString() + ' · ' + r.review_status + ' · ' + r.findings,
      )
  } else if (page === 'sources') {
    el(
      entries,
      'p',
      'Supabase · Owner verified. Financial figures use imported records. External sources are checked only when requested.',
    )
    for (const source of state.sources) {
      const box = el(entries, 'article')
      el(box, 'strong', source.name)
      if (!source.configured) {
        el(box, 'small', 'Not configured')
        continue
      }
      const result = el(box, 'p', 'Configured · Unverified')
      action(box, 'Check recent records', async () => {
        const response = await request('source', { name: source.name })
        result.textContent = response.rows.join('\n') || 'Connected. No items returned.'
      })
    }
  } else {
    const turns = session.history
    if (!turns.length) el(entries, 'p', 'No conversation yet.')
    for (let i = turns.length - 1; i >= 0; i--) {
      const turn = turns[i]
      if (turn.role !== 'assistant') continue
      const box = el(entries, 'article')
      el(box, 'strong', turns[i - 1]?.content)
      el(box, 'p', turn.content)
      const row = el(box, 'div', '', 'row')
      action(row, 'Replay', () => {
        $('transcript').close()
        start({ replay: turn })
      })
      action(row, 'Save to memory', () => {
        display({ kind: 'note', body: turn.content.slice(0, 1000) })
        page = 'notes'
        render()
      })
      action(row, 'Delete', async () => {
        if (!confirm('Delete this exchange from conversation history? Pinned notes will remain.')) return
        if (state.history.some((x) => x.id === turn.id)) await change('forget_exchange', { id: turn.id })
        session.history = session.history.filter((x) => x.id !== turn.id)
        session.output.rendered.clear()
        render()
      })
    }
  }
}
async function workspace(target) {
  if (!live) return open('options')
  page = target
  open('transcript')
  render()
  try {
    await sync()
    if (live && $('transcript').open && !entries.contains(document.activeElement)) render()
  } catch {
    if (live) $('feedback').textContent = 'Sync unavailable. Showing this device’s last view.'
  }
}
for (const b of document.querySelectorAll('[data-page]'))
  b.onclick = () => {
    page = b.dataset.page
    render()
  }
$('mode').onclick = () => workspace(suggestion?.kind === 'note' ? 'notes' : 'work')
$('log').onclick = () => workspace('history')
const changes = typeof BroadcastChannel === 'function' ? new BroadcastChannel('adam-auth') : null
if (changes)
  changes.onmessage = (e) => {
    if (e.data === 'logout') lock('Signed out in another tab.')
  }
window.addEventListener('adam-expired', () => lock('Session expired. Please sign in again.'))
window.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return
  if (e.key === 'Escape') {
    keyboard(false)
    session.stop()
  }
  if (e.key === ' ' && e.target === document.body && !e.repeat) {
    e.preventDefault()
    $('mic').click()
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    session.stop()
    return
  }
  if (live) {
    sync().catch(() => {})
    check().catch(() => {})
  }
})
setInterval(() => {
  if (live && !document.hidden && Date.now() - lastCheck > 5 * 60000) check().catch(() => {})
}, 60000)
window.addEventListener('pagehide', () => lock('Session locked.'))
window.addEventListener('pageshow', (e) => {
  if (e.persisted) connect()
})
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
connect()
