// Browser recognition has its own endpoint detector and may use a remote service.
export function recognize({ onText, onDone, onError }) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!Recognition)
    throw Error('Choose on-device recognition in Settings. Browser speech is unavailable here.')
  const r = new Recognition()
  let text = '',
    timer
  const cleanup = () => {
    clearTimeout(timer)
    r.onstart = r.onresult = r.onerror = r.onend = null
  }
  const abort = () => {
    cleanup()
    try {
      r.abort()
    } catch {}
  }
  r.lang = 'en-US'
  r.interimResults = true
  r.continuous = false
  r.onstart = () => clearTimeout(timer)
  r.onresult = (e) => {
    text = Array.from(e.results, (v) => v[0].transcript)
      .join(' ')
      .trim()
    onText(text)
  }
  r.onend = () => {
    cleanup()
    onDone(text)
  }
  r.onerror = (e) => {
    cleanup()
    if (e.error === 'no-speech') return onDone(text)
    onError(
      Error(
        e.error === 'not-allowed'
          ? 'Allow speech recognition in browser settings or use Whisper.'
          : 'Browser speech stopped. Switch to Whisper in Settings or type instead.',
      ),
    )
  }
  timer = setTimeout(() => {
    abort()
    onError(Error('Browser speech timed out. Try Whisper in Settings.'))
  }, 9500)
  try {
    r.start()
  } catch {
    abort()
    throw Error('Couldn’t start browser speech. Try Whisper in Settings.')
  }
  return abort
}
