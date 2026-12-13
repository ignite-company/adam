const port = { on: process.on.bind(process), postMessage: process.send.bind(process) }
import { env, StyleTextToSpeech2Model, AutoTokenizer } from '@huggingface/transformers'
import { KokoroTTS } from 'kokoro-js'
if (process.env.ADAM_TEST_MODELS) {
  env.allowRemoteModels = false
  env.localModelPath = process.env.ADAM_TEST_MODELS
}
const repo = 'onnx-community/Kokoro-82M-v1.0-ONNX'
const voice = new KokoroTTS(
  await StyleTextToSpeech2Model.from_pretrained(repo, {
    dtype: 'q8',
    device: 'cpu',
    session_options: { intraOpNumThreads: 1 },
  }),
  await AutoTokenizer.from_pretrained(repo),
)
port.on('message', async ({ text }) => {
  const { audio, sampling_rate } = await voice.generate(text, { voice: 'am_michael', speed: 0.98 })
  port.postMessage({ samples: audio, rate: sampling_rate })
})
port.postMessage('ready')
