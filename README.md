# ADAM

A standalone voice preview. The app has no production reasoning endpoint, sign-in, executive tools, Supabase access, or live briefing feed. Keep test conversations generic. The repository is public. The app stores voice preferences on the device and keeps up to 50 messages in memory. Reloading clears those messages. Export downloads an unencrypted JSON file.

## Try it

Serve the root with `python3 -m http.server 8080 --bind 127.0.0.1` and open http://localhost:8080. Use HTTPS on a phone. On Vercel, open the deployment directly after signing in. An embedded preview can restrict microphone access.

- **Hear the voice** by opening Settings and choosing Preview voice. Michael uses bundled Kokoro recordings for the interactive demo. The download of the full voice model is unnecessary for this path.
- **Talk** by tapping the mic or the core. Allow microphone access. Wait for Listening and say “Can you hear me?” Interrupt the reply, then say “Let's practice a sales call.” The next replies simulate a contractor with objections. Say “Stop” to finish a preview turn or use the X to end capture immediately. The keyboard works without microphone permissions.
- **Change input** in Settings. Whisper transcribes English locally after fetching model files and the runtime. Browser speech can avoid that download but may transmit audio to a provider, have its own permissions, stop unexpectedly or miss the beginning of an interruption. Device voice may send text to its provider and has no observable waveform. Both require explicit selection and consent.
- **Generate new replies** in Settings under Local AI and performance. WebLLM requires WebGPU and a large model download. It is an experiment, especially on phones. Check generated advice independently. The additional Kokoro download for generated speech or alternate voices is about 90 MB plus runtime files. Downloads come from Hugging Face and public CDNs. Browser caches can be evicted.

## How a turn works

The old interface encoded a recording, decoded and resampled it, waited for full transcription, a complete reply and full synthesis, then delayed reopening the mic. The session now opens a single audio graph from the initiating gesture and leaves capture running during a hands-free exchange. Ending the session, opening a panel, hiding the document or disconnecting the mic releases capture. Idle listening times out after 45 seconds.

- `voice/capture.js` emits 20 ms PCM frames at 16 kHz. `voice/gate.js` tracks ambient noise, recent audio, onset, sustained interruptions and silence. This is energy detection. Loud speakers or background noise can trigger it. Use headphones or disable voice interruption and tap the mic during playback if needed.
- `voice/session.js` is the turn controller. At 460 ms of silence a free worker can begin transcription before the configured pause ends. More speech invalidates that snapshot. Abort signals suppress stale callbacks. Inference already running in a worker may finish after cancellation.
- `voice/models.js` and `voice/inference.js` isolate quantized Whisper and Kokoro in separate workers. `voice/output.js` schedules decoded buffers against the audio clock. Local AI streams text. Synthesis starts at sentence boundaries and can continue while prior audio plays. This is sentence-level streaming. Slower devices can still have gaps.
- `core.js` and `paint.js` render the reactive core from mic levels and the Web Audio analyser. OffscreenCanvas is used where supported. The main thread fallback also honors reduced motion.
- `assistant.js` defines the scripted conversation, the local model adapter, and an ExecutiveGateway contract for later server-side authentication, briefing lookup and cancellable generation. Do not place service keys in client code. No hosted inference or paid fallback is enabled.

## Verification

Use Node 24 and `node --test tests/voice.test.mjs` for the dependency-free suite.

The optional replay benchmark uses a native CPU worker, the actual gate and session controller, six generated English samples, cached reply audio and a Web Audio analyser with a silent sink. It downloads Whisper if required. Install test dependencies outside the deployment with `npm install --prefix tests --no-save --package-lock=false @huggingface/transformers@3.8.1 node-web-audio-api@2.3.0`. From the root run `node tests/benchmark.mjs`. Set ADAM_TEST_MODELS to a local model directory containing Xenova/whisper-tiny.en to run from disk.

A single-thread test run measured 1.54 to 3.46 seconds from the last above-threshold input frame to a nonzero reply signal, including silence detection. This excludes permission prompts, downloads, open-ended reasoning, on-demand synthesis and speaker hardware. Native CPU results do not predict Safari or browser WASM speed. Settings displays the last turn's estimated time to playback scheduling on the current device. For browser recognition the clock starts when the transcript arrives.

Before promotion, test on a physical iPhone in Safari and on desktop. Check permission denial and retry, first and warm starts, typed input, audio routing, lock and return, background noise, stopping while models load, speech interruption, and at least three hands-free exchanges. Test on speaker and headphones. Verify that ending turns off the browser mic indicator. No changes to deployment protection are needed.

## Voice assets

The MP3s in clips were synthesized from the lines in assistant.js with the Michael voice from [Kokoro-82M ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX), quantized, at 0.98 speed. They contain no user recordings or business data. Both the Kokoro model and [Whisper Tiny English ONNX](https://huggingface.co/Xenova/whisper-tiny.en) list Apache 2.0. Model weights and inference libraries are fetched at runtime and are not distributed in this repository.
