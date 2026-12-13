let engine
let queue = Promise.resolve()

async function infer({ id, kind, input }) {
  const progress_callback = (p) => {
    if (p.status === 'progress' && p.total > 1e6)
      self.postMessage({ id, progress: Math.round(p.progress) })
  }
  try {
    if (kind === 'listen') {
      if (!engine) {
        const { pipeline, env } =
          await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js')
        env.allowLocalModels = false
        env.useBrowserCache = 'caches' in self
        env.backends.onnx.wasm.numThreads = 1
        engine = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en', {
          device: 'wasm',
          dtype: 'q8',
          progress_callback,
        })
      }
      const result = input ? (await engine(input, { return_timestamps: false })).text.trim() : true
      self.postMessage({ id, result })
    } else {
      if (!engine) {
        const { KokoroTTS } =
          await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js')
        engine = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
          device: 'wasm',
          dtype: 'q8',
          progress_callback,
        })
      }
      if (!input) return self.postMessage({ id, result: true })
      const speech = await engine.generate(input.text, { voice: input.voice, speed: 0.98 * input.pace })
      const samples = new Float32Array(speech.audio)
      self.postMessage({ id, result: { samples, rate: speech.sampling_rate || 24000 } }, [
        samples.buffer,
      ])
    }
  } catch {
    engine = null
    self.postMessage({ id, error: true })
  }
}

self.onmessage = ({ data }) => {
  queue = queue.then(() => infer(data))
}
