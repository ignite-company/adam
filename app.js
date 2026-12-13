import { visualize } from './core.js'
import { Session } from './voice/session.js'
import { lines, LocalAssistant } from './assistant.js'
const $ = (id) => document.getElementById(id)
const hour = new Date().getHours()
const greeting = 'Good ' + (hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening') + ', Asher.'
$('headline').textContent = greeting

const title = (button, name) => {
  button.setAttribute('aria-label', name)
  button.title = name
}
const icon = (button, id) => button.querySelector('use').setAttribute('href', '#' + id)
const fieldNames = ['method', 'pace', 'voice', 'follow', 'pause', 'interrupt', 'device', 'model']
const prefsKey = 'adam-preferences-6'
let prefs = {}
try {
  prefs = JSON.parse(localStorage.getItem(prefsKey)) || {}
} catch {}
let audible = true,
  typing = false,
  pendingAction = null
const consent = new Set()

function devices() {
  const voices = window.speechSynthesis?.getVoices() || []
  $('device').replaceChildren(
    new Option('Automatic', ''),
    ...voices.filter((v) => /^en/i.test(v.lang)).map((v) => new Option(v.name, v.voiceURI)),
  )
  if (voices.some((v) => v.voiceURI === prefs.device)) $('device').value = prefs.device
}
devices()
window.speechSynthesis?.addEventListener('voiceschanged', devices)
function updateOptions() {
  const local = $('method').value === 'local'
  $('deviceLabel').hidden = $('voice').value !== 'system'
  $('pause').disabled = !local
  $('methodNote').textContent = local
    ? 'English speech stays on this device. The first use downloads Whisper.'
    : 'Your browser may send audio to its speech provider and controls the pause length. Tap to interrupt if it misses your first word.'
}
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
    updateOptions()
  }
}
updateOptions()
function options() {
  return {
    voice: $('voice').value,
    device: $('device').value,
    pace: +$('pace').value,
    pause: +$('pause').value,
    method: $('method').value,
    follow: $('follow').checked,
    interrupt: $('interrupt').checked,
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
      caption(greeting, 'Tap the mic to start a conversation')
      break
    case 'opening':
      caption('Connecting…', text)
      break
    case 'loading':
      caption(text, 'First use may take a minute. Keep this tab open.', true)
      break
    case 'error':
      caption(text, 'Tap to try again or use the keyboard', true)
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
      ' to first playback start: ' +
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
    caption(
      'What’s on your mind?',
      session.ai ? 'Local AI · Use sample information only' : 'Try “Let’s practice a sales call.”',
    )
    $('input').focus()
  } else $('input').blur()
}
window.visualViewport?.addEventListener('resize', () => {
  if (window.visualViewport.scale === 1)
    document.body.style.setProperty('--height', window.visualViewport.height + 'px')
})
function start({ mic = false, text = '', replay = null, preview = false } = {}) {
  const config = options()
  if (preview || replay) config.audible = true
  config.preRecorded = config.voice === 'am_michael' && (replay ? !!replay.clip : !session.ai)
  const notices = []
  function disclose(key, message) {
    if (!consent.has(key)) notices.push({ key, message })
  }
  if (mic) {
    if (config.method === 'local')
      disclose(
        'local',
        'Download Whisper for on-device English recognition. Allow about 60 MB on first use. The microphone stays on until you end the conversation or leave this screen.',
      )
    else
      disclose(
        'browser',
        'Browser speech may send your audio to its provider. The mic stays on during the conversation.',
      )
  }
  if (config.audible) {
    if (config.voice === 'system')
      disclose('system', 'Device voices may send text to your speech provider.')
    else if (!config.preRecorded)
      disclose('kokoro', 'Download the Kokoro voice model (about 90 MB) for on-device speech.')
  }
  const run = async () => {
    notices.forEach((n) => consent.add(n.key))
    keyboard(false)
    if ((await session.prepare(config, mic)) && !mic) {
      $('input').value = ''
      session.answer(text, undefined, replay)
    }
  }
  if (!notices.length) return run()
  pendingAction = run
  $('setupTitle').textContent = mic ? 'Talk to ADAM' : 'Enable voice'
  $('disclosure').textContent = notices.map((n) => n.message).join(' ')
  $('allow').textContent = mic ? 'Start listening' : 'Continue'
  $('quickStart').hidden = !(
    mic &&
    config.method === 'local' &&
    (window.SpeechRecognition || window.webkitSpeechRecognition)
  )
  $('setup').showModal()
}
$('allow').onclick = () => {
  $('setup').close()
  pendingAction?.()
  pendingAction = null
}
$('quickStart').onclick = () => {
  $('setup').close()
  $('method').value = 'browser'
  $('method').onchange()
  start({ mic: true })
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
$('type').onclick = () => keyboard(true)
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
  $(id).showModal()
}
$('settings').onclick = () => open('options')
$('audition').onclick = () => {
  $('options').close()
  start({ preview: true, replay: { content: lines.sample, clip: 'sample' } })
}
function renderHistory() {
  $('turns').replaceChildren()
  for (const entry of session.history) {
    const p = document.createElement('p'),
      name = document.createElement('strong')
    name.textContent =
      entry.role === 'user' ? 'You' : entry.mode === 'local' ? 'Adam · Local AI' : 'Adam · Preview'
    p.append(name, entry.content)
    $('turns').append(p)
  }
  if (!session.history.length) $('turns').textContent = 'No messages yet.'
  $('save').disabled = $('clear').disabled = !session.history.length
  $('replay').disabled = !session.history.some((e) => e.role === 'assistant')
  $('turns').scrollTop = $('turns').scrollHeight
}
$('log').onclick = () => {
  open('transcript')
  renderHistory()
}
$('clear').onclick = () => {
  if (confirm('Clear this session’s conversation?')) {
    session.history = []
    renderHistory()
  }
}
$('save').onclick = () => {
  const link = document.createElement('a')
  link.download = 'adam-conversation.json'
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(session.history, null, 2)], { type: 'application/json' }),
  )
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
$('replay').onclick = () => {
  $('transcript').close()
  start({ replay: session.history.findLast((e) => e.role === 'assistant') })
}
$('load').onclick = async () => {
  const button = $('load')
  button.disabled = true
  $('model').disabled = true
  try {
    if (session.ai) {
      const ai = session.ai
      session.ai = null
      await ai.model.unload()
    } else {
      const ai = new LocalAssistant()
      $('progress').textContent = 'Checking this device…'
      await ai.load($('model').value, (p) => ($('progress').textContent = 'Loading model · ' + p + '%'))
      session.stop()
      session.ai = ai
    }
    $('progress').textContent = session.ai
      ? 'Local AI ready. Voice generation may require an additional download.'
      : ''
  } catch (e) {
    $('progress').textContent = e.message.startsWith('Local AI needs')
      ? e.message
      : 'Couldn’t load this model. Check WebGPU, storage and your connection.'
  } finally {
    $('mode').textContent = session.ai ? 'Local AI' : 'Voice preview'
    button.textContent = session.ai ? 'Return to preview' : 'Download and start local AI'
    $('model').disabled = !!session.ai
    button.disabled = false
  }
}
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
  if (document.hidden) session.stop()
})
window.addEventListener('pagehide', () => session.stop())
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
