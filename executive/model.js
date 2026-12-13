let model = null,
  active = null
self.onmessage = async ({ data: m }) => {
  if (m.kind === 'cancel') {
    if (active === m.id)
      try {
        model?.interruptGenerate()
      } catch {}
    return
  }
  try {
    if (m.kind === 'load') {
      if (!self.navigator.gpu) throw Error('WebGPU unavailable on this device')
      const { CreateMLCEngine } = await import('https://esm.sh/@mlc-ai/web-llm@0.2.89')
      model = await CreateMLCEngine(m.model, {
        initProgressCallback: (p) =>
          self.postMessage({ id: m.id, kind: 'progress', value: Math.round(p.progress * 100) }),
      })
      self.postMessage({ id: m.id, kind: 'ready' })
      return
    }
    if (m.kind === 'generate') {
      if (!model || active) throw Error('Local reasoning is not ready')
      active = m.id
      try {
        const stream = await model.chat.completions.create({
          messages: m.messages,
          stream: true,
          temperature: 0.2,
          max_tokens: 220,
          extra_body: { enable_thinking: false },
        })
        for await (const c of stream) {
          const text = c.choices[0]?.delta?.content || ''
          if (text) self.postMessage({ id: m.id, kind: 'delta', text })
        }
        self.postMessage({ id: m.id, kind: 'done' })
      } finally {
        active = null
      }
    }
  } catch (e) {
    self.postMessage({ id: m.id, kind: 'error', message: String(e.message || e).slice(0, 140) })
  }
}
