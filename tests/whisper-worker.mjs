import { pipeline, env } from '@huggingface/transformers'
import { parentPort as port } from 'node:worker_threads'
if (process.env.ADAM_TEST_MODELS) {
  env.allowRemoteModels = false
  env.localModelPath = process.env.ADAM_TEST_MODELS
}
const transcribe = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en', {
  device: 'cpu',
  dtype: 'q8',
  session_options: { intraOpNumThreads: 1 },
})
let queue = Promise.resolve()
port.on('message', ({ pcm, id }) => {
  queue = queue.then(async () => port.postMessage({ id, text: (await transcribe(pcm)).text.trim() }))
})
port.postMessage('ready')
