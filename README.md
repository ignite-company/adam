# ADAM Voice Lab

Mobile-first PWA preview for testing voice interaction. This public repository contains generic interface code only. It does not contain private business records, credentials, live integrations, or production authentication. Make the repository private before business integration.

Run `python3 -m http.server 8080 --bind 127.0.0.1` and open http://localhost:8080. Deploy with Vercel's Other framework preset and no build command. Use a separate project and preview protection. Vercel hosting can be metered; no paid AI fallback is included.

Demo mode uses explicitly scripted replies. Optional WebGPU local AI downloads a model and runs it in the browser. Voice availability depends on device and browser; browser speech recognition may use its provider's remote service only after opt-in. Use test information only. History is local to this browser, not cross-device. Full business intelligence, owner authentication, and secure Supabase synchronization remain pending.
