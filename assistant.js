// Each preview utterance has a matching generated recording in clips/.
export const lines = {
  intro: "I'm here. What's on your mind?",
  hear: "Loud and clear. Try talking over me now, and I'll stop so you can take the lead.",
  test: "You're coming through clearly. Let's try a longer conversation. What would you like to work on?",
  identity:
    "I'm Adam. I can help you think through a decision or practice a sales call. Which sounds useful?",
  help: "Try saying, let's practice a sales call. Or ask me to challenge a decision.",
  brief: "I don't have access to your live numbers yet. Want to walk through a sample morning plan?",
  morning:
    "Start with the deal closest to payment. Then protect an hour for new conversations. What's most likely to get in the way?",
  focus:
    "Let's narrow it down. Is the bigger issue getting enough conversations, or turning them into sales?",
  pipeline:
    'Start with people who already asked for a quote. Call the most recent ones first. Want to rehearse the opening?',
  closing: "Let's practice. I'll play the buyer. I like the idea, but why should I pay up front?",
  sales:
    "I'll be the contractor. I've paid for leads before, and half of them never answered. How is this different?",
  objection: "Okay, but what happens if the homeowner doesn't show up?",
  close: 'That helps. What would you need from me to get started?',
  feedback:
    "Good place to pause. Lead with the customer's concern, give one concrete example, then ask a short question. Want to try again?",
  challenge: "What's the strongest evidence that your plan could be wrong?",
  decide:
    'Try a small test first. Pick one result that would change your mind, and set a deadline to check it.',
  thanks: 'Of course. What else is on your mind?',
  bye: 'Talk soon.',
  ready: "I'm ready. Go ahead.",
  limits:
    "I'm in preview mode. For an open conversation, turn on local AI in settings. Or we can practice a sales call right here.",
  again: 'We can try a different example. Say, challenge my plan, or give me a morning plan.',
  sample: "Good morning. Let's start with one decision that could make today count.",
}

export function scenario(input, previous) {
  const q = input
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .trim()
  if (/^(bye|goodbye|stop|end (the )?(call|conversation)|that s all|talk later)\b/.test(q)) return 'bye'
  if (/hear me|sound check|how do i sound/.test(q)) return 'hear'
  if (/\btest(ing)?\b/.test(q)) return 'test'
  if (/who are you|your name|what are you/.test(q)) return 'identity'
  if (/what can you|help$/.test(q)) return 'help'
  if (/thank|appreciate/.test(q)) return 'thanks'
  if (/^(hi|hey|hello|yo|good (evening|morning|afternoon))( adam)?$/.test(q)) return 'intro'
  if (/brief|catch me up|calendar|numbers|revenue|my schedule|wins|losses|update/.test(q)) return 'brief'
  if (/morning|plan (my|the) day|today|start my day/.test(q)) return 'morning'
  if (/challenge|strategy|decision/.test(q)) return 'challenge'
  if (/feedback|how did i do/.test(q)) return 'feedback'
  if (/practice|role ?play|rehearse|sales call|try again/.test(q)) return 'sales'
  if (/^(yes|sure|ok|okay|let s|go ahead|please|yeah|absolutely)/.test(q)) {
    if (previous === 'brief') return 'morning'
    if (['feedback', 'pipeline', 'help', 'limits'].includes(previous)) return 'sales'
  }
  const follow = {
    sales: 'objection',
    closing: 'objection',
    objection: 'close',
    close: 'feedback',
    challenge: 'decide',
  }
  if (follow[previous]) return follow[previous]
  if (/close|closing|conversion|turning/.test(q)) return 'closing'
  if (/lead|conversation|pipeline|prospect|cold call/.test(q)) return 'pipeline'
  if (/next|focus|priorit|sales|what should|plan/.test(q)) return 'focus'
  if (/^(are you there|adam|ready|can we talk)/.test(q)) return 'ready'
  return previous === 'limits' ? 'again' : 'limits'
}

// Production integrations belong behind an authenticated server adapter.
// Identity, record lookup and briefings are deliberately absent in preview.
/**
 * @typedef {{
 *   session(signal: AbortSignal): Promise<{id:string}|null>,
 *   briefings(signal: AbortSignal): Promise<Array<{asOf:string, summary:string}>>,
 *   stream(turns: Array<{role:string,content:string}>, signal: AbortSignal): AsyncIterable<string>
 * }} ExecutiveGateway
 */
export class LocalAssistant {
  async load(id, progress) {
    if (!navigator.gpu || !(await navigator.gpu.requestAdapter()))
      throw Error('Local AI needs WebGPU. Try a compatible desktop browser.')
    const { CreateMLCEngine } = await import('https://esm.sh/@mlc-ai/web-llm@0.2.89')
    this.model = await CreateMLCEngine(id, {
      initProgressCallback: (p) => progress(Math.round(p.progress * 100)),
    })
  }
  async *stream(turns, signal) {
    const messages = [
      {
        role: 'system',
        content:
          'You are Adam, a direct, thoughtful business partner in a local preview. Speak naturally in one or two short sentences. No markdown. Never claim access to records, live information, or ability to act. Never invent business facts.',
      },
      ...turns
        .filter((t) => t.mode === 'local')
        .slice(-6)
        .map((t) => ({ role: t.role, content: t.content.slice(0, 800) })),
    ]
    const stop = () => this.model?.interruptGenerate()
    signal.addEventListener('abort', stop, { once: true })
    try {
      const stream = await this.model.chat.completions.create({
        messages,
        stream: true,
        temperature: 0.4,
        max_tokens: 128,
      })
      for await (const chunk of stream) {
        if (signal.aborted) return
        yield chunk.choices[0]?.delta.content || ''
      }
    } finally {
      signal.removeEventListener('abort', stop)
    }
  }
}
