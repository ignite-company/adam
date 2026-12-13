# ADAM Voice Lab

Mobile-first PWA test. Generic interface only; no private business records, credentials, live integrations or production authentication. Make this repository private before business integration.

Run `python3 -m http.server 8080 --bind 127.0.0.1` then open http://localhost:8080. Vercel: Other framework, no build command, separate preview project with authentication. Verify hosting allowance; usage is metered. No paid AI fallback.

Scripted demo is the default. Optional experimental WebGPU local AI downloads public model files. Browser speech recognition may use a provider's online service with opt-in. Use test data only. Local history is not synced. Voice, local inference, and iOS installation need device testing. The SVG icon may require a PNG fallback for iOS. Owner auth, live memory and executive integration remain pending.

## Voice Lab 02
Tap mic, allow browser speech, wait for LISTENING, speak. Auto-send and Keep talking default on; Stop ends the session. Replay reply / test voice checks output. If browser recognition aborts, choose Settings > Microphone method > Local recording. This optional path records audio locally, uses voice activity detection or tap to finish, then transcribes with a downloaded quantized Whisper Tiny English model via pinned Transformers.js runtime. Model inference and audio handling need real-device testing. No paid fallback. Browser/system speech may use provider services with consent. Do not enter private business data.
