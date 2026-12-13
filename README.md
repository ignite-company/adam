# ADAM Voice Lab

Mobile-first PWA test. Generic interface only; no private business records, credentials, live integrations or production authentication. Make this repository private before business integration.

Run `python3 -m http.server 8080 --bind 127.0.0.1` then open http://localhost:8080. Vercel: Other framework, no build command, separate preview project with authentication. Verify hosting allowance; usage is metered. No paid AI fallback.

Scripted demo is the default. Optional experimental WebGPU local AI downloads public model files. Browser speech recognition may use a provider's online service with opt-in. Use test data only. Local history is not synced. Voice, local inference, and iOS installation need device testing. The SVG icon may require a PNG fallback for iOS. Owner auth, live memory and executive integration remain pending.

## Voice Lab 02
Tap mic, allow browser speech, wait for LISTENING, speak. Auto-send and Keep talking default on; Stop ends the session. Replay reply / test voice checks output. If browser recognition aborts, choose Settings > Microphone method > Local recording. This optional path records audio locally, uses voice activity detection or tap to finish, then transcribes with a downloaded quantized Whisper Tiny English model via pinned Transformers.js runtime. Model inference and audio handling need real-device testing. No paid fallback. Browser/system speech may use provider services with consent. Do not enter private business data.

## Voice Lab 03
Tap Enable audio first (explicit browser audio activation). Hear the test phrase, then tap mic. A system voice selector and playback status diagnose voice loading or silent failures. If system playback is blocked, select Settings > Voice engine > Local AI voice (Kokoro), close Settings, tap Enable audio, and approve the download. Local voice uses pinned kokoro-js 1.2.1, quantized WASM inference on the device, Web Audio playback, and a manual audio-player fallback. No paid calls. Real device testing remains required. Scripted demo is still distinct from generated local AI replies and live business memory.

## Voice Lab 04
Natural AI voice is the default (consent required for download), with six male voice choices and a preview, adjustable speaking pace, and optional full-precision weights. Preferences are stored on device; microphone and audio permission still require user interaction. Device speech is the explicit fallback. First model download and latency depend on device; no paid API. No claim of identical quality to a hosted realtime voice model.

## Voice Lab 05
Kokoro's explicitly published browser bundle is imported directly from jsDelivr at the pinned version 1.2.1, avoiding the Node entry point and its filesystem shim. No server API, secrets, or paid speech service. Browser model loading and actual audio playback still require real-device validation.
