# ADAM · Executive integration

This branch starts from the intelligence branch and keeps the voice core. It runs as a static frontend and one same-origin Vercel function. Sign in through the mic or Settings. The owner must be provisioned in Supabase Auth and the existing private owners table. Use one stable preview hostname because cookies are host specific. Vercel preview protection is independent of the application login.

## Walkthrough

1. In Settings choose Test generated voice. Try Speaker compatibility if Web Audio is silent. Media routing varies with iPhone, Bluetooth and speaker settings. Only the selected on-device neural voice is used in private conversations.
2. Ask “How are we doing this month?”, “Why are we behind?”, “What would you do about it?” and “Okay, let’s do that.” Open Review task, edit the title, deadline and plan, and submit it. Approval activates an internal task. Mark completion only after doing the work. No outside service is changed.
3. Say “Remember that I prefer short briefings.” Review the proposed memory and save it. History opens the workspace. Use Memory to correct, categorize or remove an owner note. Imported evidence remains separate and unchanged. Pin a recommendation and save its outcome after review. A saved note is owner context, never verified ledger evidence.
4. Ask “Create a finance report.” The server records a database snapshot, its source values and timestamp, then reads it back. The Tasks tab also has an Executive reports section with all six lenses and recent summaries. The internal SQL identity is attribution only. All external agent switches stay untouched.
5. To try open-ended advice, enable the WebGPU model in Settings under Local AI. The default is [Qwen3 4B](https://huggingface.co/Qwen/Qwen3-4B) with quantized WebLLM weights. Allow several GB. The smaller Qwen 2.5 1.5B option uses less memory. Both are experimental. Without it, the app uses deterministic calculations, evidence search and focused workflows. Neither small model has the reasoning quality of a full hosted assistant.

## Data boundaries

- The API uses the existing public Supabase project configuration and the authenticated user's token. No elevated project key is required. Passwords pass through the HTTPS function to Auth. Rotate host-only Secure, HttpOnly, SameSite Strict cookies on refresh. Access cookie lifetime follows Auth minus 60 seconds, refresh cookie lifetime is seven days after rotation. A new origin requires a new login. Session revocation is checked in the database. Sign out on shared devices.
- Same-origin JSON POSTs, fixed operations, request size limits, database owner checks, an authenticated per-owner minute bucket, best-effort per-instance login limiting and Supabase Auth limits. Server errors exclude private provider responses. External adapters only use fixed destinations and explicit credentials. No service worker cache for private responses.
- Apply the two SQL files in order only on a compatible database where the existing ADAM schemas and Auth owner checks are present. The migrations are already installed on the target. The notes, exchanges, work links and throttle table have RLS and no direct client grants. Invoker wrappers call restricted owner-checked functions. The pre-existing context function remains unchanged. New work can only refer to tasks created through the workspace. Approval applies to an internal list entry, never to an outside action. Audit entries use IDs and status. Reports are capped at 12 per hour.
- Sync is enabled by default. Up to 25 recent completed exchanges are shown across devices. Entries older than 30 days are filtered and pruned on subsequent saves. Turning off sync stops new exchange writes. It does not remove previous rows. Delete individual exchanges in History. Pinned memory requires review, has normalized exact duplicate checks, a 200-note limit and conflict detection for edits. Deleting an exchange does not delete a pinned memory. No raw microphone audio is uploaded by the private path. Third-party JS/model downloads come from public CDNs. Review and vendor these dependencies before a production security sign-off.
- Model planning is restricted to read-only evidence labels. Generated text cannot invoke privileged operations, supply a URL or grant approval. Context may contain untrusted records. The advice screen is a heuristic filter, not a security guarantee. Verify recommendations. No API exists here for sending mail, changing ads, deleting CRM data, publishing or spending.
- While visible the app checks recorded risks periodically, including overdue work, elevated acquisition cost and decisions due for review. These are in-app signals. Existing ChatGPT briefing routines are independent. No new background job or push notification was configured.

## Optional provider reads

The workspace distinguishes configured credentials from a successful read. Only data returned by a successful read is shown. An external service connected to a ChatGPT conversation supplies no standalone tokens. The following variables belong in server-only deployment settings. Prefer narrow authorization for a single resource. These adapters do not provision OAuth clients, refresh third-party tokens or write externally.

| Source | Operator authorization | Read boundary |
| --- | --- | --- |
| GitHub | Public repository or ADAM_GITHUB_TOKEN with Contents read | Latest main commits only |
| Gmail | ADAM_GMAIL_TOKEN with gmail.labels or compatible read permission | Inbox unread count only. Drafts remain in the app |
| Calendar | ADAM_CALENDAR_TOKEN with calendar.events.readonly | Upcoming primary calendar events |
| Drive | ADAM_DRIVE_TOKEN with drive.metadata.readonly or drive.file | Recent accessible file metadata |
| Sheets | ADAM_SHEETS_TOKEN with spreadsheets.readonly, ADAM_SHEET_ID, ADAM_SHEET_RANGE | Configured range only |
| Notion | ADAM_NOTION_TOKEN for an integration with shared read access | Recent titles |
| Vercel | ADAM_VERCEL_TOKEN, ADAM_VERCEL_TEAM, ADAM_VERCEL_PROJECT | Deployment summaries |
| HighLevel | ADAM_GHL_TOKEN with contacts.readonly and ADAM_GHL_LOCATION | Contact search |
| Fathom | ADAM_FATHOM_TOKEN with meeting read access | Recent meeting titles. No transcript sync |
| Meta Ads | ADAM_META_TOKEN with ads_read, ADAM_META_ACCOUNT without prefix, ADAM_META_VERSION | Recent aggregate impressions, spend and clicks |
| Whop | ADAM_WHOP_TOKEN with company payment read permission and ADAM_WHOP_COMPANY | Recent payment statuses. Never combined with the ledger |

## Validation and limits

Run `node --test tests/*.test.mjs` with Node 24 for dependency-free regression tests. Use an isolated development checkout for optional test packages. Run `npm install --prefix tests --no-save --package-lock=false jsdom@27 node-web-audio-api@2.3.0 @huggingface/transformers@3.8.1 kokoro-js@1.2.1` before running `node tests/workspace-smoke.mjs` and `node tests/neural-benchmark.mjs`. The UI smoke harness uses simulated server responses. The benchmark downloads open weights unless ADAM_TEST_MODELS points to their local parent directory.

The neural benchmark feeds English samples at real-time cadence to the gate and a native CPU Whisper worker, generates a short response based on the word count with Kokoro, and measures through a Web Audio analyser on a silent output device. The earlier benchmark uses bundled replies and is kept for comparison only. Neither measures physical speakers, browser WASM, the database round trip, cold network downloads or model reasoning. In-app Web Audio timing detects energy. Speaker compatibility uses the media playing event.

Do not promote until real sign-in, refresh and logout on two devices, a physical iPhone microphone, generated replies, background and resume, Bluetooth route changes, interruption, false triggers, optional WebGPU, provider scopes and approval UX have been tested on a protected deployment. No hosted AI has been activated.
