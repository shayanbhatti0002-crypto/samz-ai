# SAMZ AI

One assistant, three providers (Google Gemini, OpenRouter, Groq) with invisible automatic failover. Built with Next.js (App Router) + TypeScript.

## How failover works

```
User message ─► /api/chat ─► FailoverManager
                               1. Gemini  ──fail──►
                               2. OpenRouter ─fail─►
                               3. Groq   ──fail──► one friendly "temporarily unavailable" message
```

- Same messages + same system prompt are sent to every provider.
- Triggers: 429, timeout, 500/502/503/504/529, network failure, auth/quota errors, invalid model, empty response, stream broken mid-way.
- Transient 5xx/network errors get **one** quick retry on the same provider; 429, auth and quota errors never retry (straight to the next provider).
- If a stream fails after text was shown, the server emits `reset`, the UI clears the partial text, and the next provider answers from scratch. Two answers are never combined.
- Pressing **Stop** aborts the browser request, which aborts every in-flight provider request on the server.
- Provider health tracking: rate-limited/failing providers go to the back of the line for a cool-down. They are still tried as a last resort.
- Raw provider errors are only logged server-side (keys redacted). The browser only ever receives generic events.
- Duplicate `requestId`s are rejected (409); basic per-IP rate limiting is included.

Key files: `lib/ai/failover-manager.ts`, `provider-manager.ts`, `model-registry.ts`, `retry-manager.ts`, `health.ts`, `providers/*`, `app/api/chat/route.ts`, `app/api/models/route.ts`.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in the three keys
npm run dev                   # http://localhost:3000
npm test                      # failover test suite (mock providers + fake fetch)
npm run typecheck
```

## Environment variables

| Name | Required | Notes |
|---|---|---|
| `AI_HORDE_API_KEY` | at least one key | server-side only (main provider: chat, picture reading via captions, image generation) |
| `OPENROUTER_API_KEY` | at least one key | server-side only |
| `GROQ_API_KEY` | at least one key | server-side only |
| `AI_PROVIDER_PRIORITY` | no | e.g. `gemini,openrouter,groq` |
| `GEMINI_MODEL`, `OPENROUTER_MODEL`, `GROQ_MODEL` | no | override default model per provider |
| `NEXT_PUBLIC_SITE_URL` | no | sent to OpenRouter as `HTTP-Referer` |

Providers without a key are skipped automatically. Never prefix keys with `NEXT_PUBLIC_`.

## Deploy to Vercel

1. Push this folder to a GitHub repo (`.env*` files are git-ignored).
2. In Vercel: **Add New → Project →** import the repo. Framework preset: Next.js (auto-detected).
3. **Settings → Environment Variables:** add `AI_HORDE_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY` for Production (and Preview if wanted).
4. Deploy. Open the site, click the model selector — configured providers show a green dot.
5. `app/api/chat/route.ts` sets `maxDuration = 60`. The failover deadline is 55 s, so keep that plan limit or raise both together.

CLI alternative: `npx vercel` then `npx vercel env add AI_HORDE_API_KEY` (repeat for the others) and `npx vercel --prod`.

## Smart routing by request type

Before choosing a provider, SAMZ AI checks what the latest message needs (`lib/ai/intent.ts`):

- **Image request** ("generate an image of...", "logo banao", "draw a sunset", also edit follow-ups like "make it blue" after an image): only providers that can make images are used. Order: Gemini (`gemini-2.5-flash-image`) → OpenRouter (`google/gemini-2.5-flash-image`, then `openai/gpt-image-1`). **Groq is skipped** because it has no image models. If Gemini errors, is rate-limited, or answers without an image, OpenRouter is tried automatically. If none can deliver, the same request is answered **in text** by the normal chain (Gemini → OpenRouter → Groq): a short note that the picture isn't available right now, a detailed description and a reusable image prompt. The user only sees an error if literally every provider is down.
- **Everything else** (text, code, maths): normal Gemini → OpenRouter → Groq chain.

Override image models with `GEMINI_IMAGE_MODEL` / `OPENROUTER_IMAGE_MODEL`. Detection is rule-based (English, Roman Urdu/Hinglish, Urdu script); advice questions like "how to make a logo" stay as text. Generated images are kept in the browser for the session and for reloads within a ~2.5 MB budget (older images are dropped from storage first). Image generation may need billing enabled on the provider side (Gemini free tier and OpenRouter credits vary).

## File uploads

The paperclip (or pasting an image) accepts almost anything:

| File | What happens |
|---|---|
| Photos / images (JPG, PNG, WebP, GIF) | Shrunk in the browser (max 1600 px, JPEG) and sent to a **vision-capable** provider: Gemini → OpenRouter (vision model). Groq is skipped. |
| PDF (up to 2.4 MB) | Sent as a PDF to Gemini or OpenRouter. |
| Word (.docx), Excel (.xlsx), PowerPoint (.pptx) | Text is extracted **in the browser** (JSZip) and sent as text, so every provider can use it. |
| Text, Markdown, CSV, JSON, code, logs (up to 600 KB) | Read as text (long files are cut at 40,000 characters). |
| Old .doc/.xls/.ppt, HEIC photos, audio, video, archives | Politely refused with a hint (save as DOCX/PDF, use JPG). |

If no provider can open an attached image/PDF, the message is still answered in text (no error). Only the newest message's attachments are sent to the model; older ones become text notes. Requests are capped at about 3.4 MB of attachments because Vercel limits request bodies to ~4.5 MB. Attachment bytes are never saved in the browser; after a reload only the file names remain. Override the OpenRouter vision model with `OPENROUTER_VISION_MODEL`.

## Notes and limits

- Chat history is stored in the browser (`localStorage`), not on a server.
- Attachments support text/code files only (up to 100 KB, inlined into the message). Image/PDF upload is intentionally disabled because not every provider/model supports it.
- Default model IDs are fallbacks. The registry reads each provider's live model list, and if a default is retired it picks a compatible live model from the same provider and says which one answered.
- In-memory dedupe/rate-limit/health state is per server instance (serverless instances don't share it). It is best-effort protection, not a global guarantee.

## White-label mode

By default users only see "SAMZ AI": no provider/model names in the UI, `/api/models` (returns an empty list) or the chat stream, and the system prompt tells the model not to name its underlying provider. Set `NEXT_PUBLIC_SHOW_PROVIDER_INFO=true` (and redeploy) to bring the model selector and provider details back. Provider names still appear in server logs only.

## 3D robot mascot

A living 3D robot sits beside SAMZ AI's replies (it replaces the small "S" avatar; without WebGL the old avatar is shown). The chat UI itself is unchanged.

**How it works**

- `lib/robot/brain.ts` - framework-free animation state machine. Exposes `playIdle() playBlink() playReading() playThinking() playGenerating() playHappy() playConfused() playGreeting() playImageGeneration() playSurprised()`. Each call changes an explicit state; the brain smooths everything into a `Pose` (eye shape, gaze, head, arm weights) once per frame.
- `lib/robot/eyes.ts` - draws the glowing eyes (ovals, `^ ^` smile arcs, blink lines) onto a canvas used as the visor texture.
- `lib/robot/rig.ts` - procedural Three.js robot modelled on the reference: glossy white helmet, rounded black visor with glowing `^ ^` eyes, big blue headphones with neon rings, white body with black joints, hands with real fingers (they curl, spread, wave, thumbs-up). Proportions are constants at the top of the file.
- `lib/robot/glb.ts` - optional GLB driver (see below).
- `components/robot/RobotProvider.tsx` + `RobotCanvas.tsx` - one persistent React Three Fiber canvas, lazy-loaded; the newest assistant message hosts it, older messages show a still portrait of the robot (so the page only ever uses one WebGL context).

**Chat events -> robot** (all in `components/ChatApp.tsx`, only on real transitions, never per token or per render)

| Event | Robot |
|---|---|
| message sent / edited | `playReading()` (looks down at the message, curious, blinks) |
| request started, `reset` | `playThinking()` (hand at chin, eyes up/sideways) |
| first text token | `playGenerating()` (focused eyes, small gestures, looks at the chat) |
| `done` | `playHappy()` (smiling glowing eyes, thumbs-up / wave alternately) |
| `error` | `playConfused()` (head tilt, worried dimmer eyes) |
| first generated image | `playImageGeneration()` (wide-eyed "wow", then cheering) |
| Stop pressed | `playIdle()` |
| opening an older chat | `playGreeting()` (wave) |

Idle: breathing, blink every 3-6 s (about 1 in 6 is a double blink), small head moves, glances around and at the user. `prefers-reduced-motion` keeps blinking but calms the movement.

**Performance:** `frameloop="demand"` with a 24 fps calm / 45-60 fps active driver, paused when hidden or off-screen; dpr capped at 1.5 on touch devices; no shadows or post-processing; one procedural environment map; GPU context-loss recovery.

**Sizing:** change `--robot-w` / `--robot-h` at the bottom of `app/globals.css`.

**Using a real GLB model:** put it in `public/models/` and set `NEXT_PUBLIC_SAMZ_ROBOT_GLB=/models/samz-robot.glb`. Animation clips named `Idle, Greeting, Reading, Thinking, Generating, Happy, Confused, ImageGeneration` cross-fade per state; morph targets `eyesClosed, eyesHappy, eyesWide, eyesSad, eyesFocus, eyeLookLeft/Right/Up/Down` are driven by the brain; a node named `SAMZ_Head` receives extra look-at rotation. If loading fails the procedural robot is used.

`npm test` includes `tests/robot-brain.test.ts` (blink timing, state transitions, smoothness, reduced motion).

## SoulTalk (emotional companion mode)

Switch the top-bar toggle from **Normal** to **SoulTalk** for a friendly companion personality with an expressive robot.

- **Emotions**: IDLE, HAPPY, SAD, ANGRY, LOVE, CARING, EXCITED, SHY, SURPRISED, CONFUSED, CURIOUS, BORED, PLAYFUL, CALM - each with intensity 0-100, duration, visor-eye expression, head/body/arm gestures and a voice style (`lib/robot/emotion-mapper.ts`). Layers cross-fade (`emotion-engine.ts`) and always settle back to idle.
- **Protocol**: in SoulTalk the model starts each reply with a hidden tag, `[[soul:{"emotion":"happy","intensity":90,"reaction":"natural_laugh","voiceStyle":"cheerful"}]]`. The server strips it from the stream (`lib/ai/soul-stream.ts`), validates it and sends a separate `emotion` event, so the user never sees the tag/JSON. A `{"text","emotion",...}` JSON envelope is also understood. Invalid/missing metadata falls back to detection from the reply, then to mirroring the user's mood, else the robot stays neutral.
- **Failover**: a `reset` event (provider switch) clears the partial text and emotion; the next provider's metadata is used. Normal-mode prompts are unchanged.
- **Memory**: derived from the existing chat history only (user mood + the AI's previous emotions); nothing extra is stored.
- **Voice**: replies are spoken by a natural neural voice through `/api/tts` (Gemini TTS, same `GOOGLE_GEMINI_API_KEY`; reads Urdu script, Devanagari, Roman Urdu and Hinglish like a native speaker, and takes the emotion as a style instruction). If the key/model/quota fails, it falls back automatically to the browser voice, which now picks ur-PK / hi-IN voices (preferring Natural/Online ones). The microphone language (Urdu / Hindi / English) is selectable in SoulTalk. The robot has no mouth; while speaking it pulses with the speech rhythm instead of lip sync.
- **Tests**: `tests/soultalk.test.ts`. `tests/extract.test.ts` needs `npm install` (jszip).

- **Human feelings (nuances)**: besides the 14 base emotions that drive the robot's body, the model can add a `nuance` to the hidden tag (52 exact feelings such as jealous, heartbroken, relieved, nervous, blushing, sulking, longing, crying - see `lib/robot/nuances.ts`). The voice acts the exact feeling; unknown nuances are ignored safely.
- **Feelings on the 3D robot**: every nuance also has its own body language (`lib/robot/nuance-motion.ts`): crying = sobbing shoulders and bowed head, laughing = shaking bounce, jealous = looking away with a hard stare, blushing = warm glow with hands together, nervous = darting eyes and fidgeting, and so on. The robot has no mouth, so it uses eyes, glow, head, body and arms. The status chip shows the exact feeling.

## SoulTalk 3D feelings (FX)

Every emotion (and every fine-grained nuance) now changes the 3D robot, not just its pose:

| Feeling | What you see |
|---|---|
| angry / furious | eyes, rings, chest core and aura turn **red**, brow bars, trembling, steam from the ears, pulsing anger mark (furious: flames) |
| love / adoring | **beating heart eyes**, rose glow, blush, floating glossy **3D hearts**, chest core heartbeat |
| sad / crying | dusk-blue glow, tears on the visor and falling, rain cloud for heavy sadness, broken hearts (heartbroken) |
| excited / ecstatic | **star eyes**, confetti, stars, sparkles |
| jealous / disgusted | green eyes |
| surprised / confused / curious / bored / playful / shy / caring / calm | "!" and shock ring / "?" / "Zzz" / music notes / blush + tiny hearts / warm orbs / soft drifting lights |

Files: `lib/robot/fx-spec.ts` (tables, edit here), `palette.ts`, `eyes.ts`, `fx-system.ts` (particles), `rig.ts`, `tests/fx.test.ts`.

### Face, voice and persona (v2)

- **Face:** the visor now has a glowing **mouth** (smile, frown, shout, round "O", clenched teeth) that **lip-syncs** while SAMZ speaks. Anger = red slanted glare + teeth; **pain / hurt / heartbroken / crying** = red-rimmed eyes with red-tinged tears (new nuance `pain`, alias "dard").
- **SAMZ is male:** the prompt forces masculine Roman Urdu ("main kar raha hoon"), Gemini voices are male only (default `Charon`), and browser voices prefer male ones with a slightly lower pitch.
- **Professional tone:** polite "aap" by default, composed and clear; stage header + live feeling readout in the SoulTalk panel.

## v3 — SoulTalk as its own page
- SoulTalk is now a dedicated full-screen voice page (`components/soultalk/SoulPage.tsx`): big robot with face/feelings, live feeling meter, mic orb, captions (your words + SAMZ's line), mic language and "Speak replies". No chat thread, sidebar or text composer there.
- Switch with the Normal/SoulTalk toggle; the "Chat" button on the SoulTalk page goes back. SoulTalk starts a fresh conversation each time.
- `stripMeta()` removes leaked model reasoning ("as instructed", "(Also, I should note…)") from SoulTalk replies; the prompt also forbids it.

## v4 — typing, songs, dances, identity
- SoulTalk page has a type box (answers come as voice + caption only, no chat thread).
- Say or type "<song> gana chalao" / "play <song>": SAMZ searches YouTube (`/api/music/search`, optional `YOUTUBE_API_KEY`; without it the public results page is parsed) and plays the audio through a hidden YouTube player. "gana band karo" stops it. The mic pauses while a song plays (it would hear the song); tap the mic to stop the song and talk.
- SAMZ dances while a song plays, or on "dance karo" ("chicken dance", "hip hop", "shopping cart", "wave"). The 4 Mixamo FBX dances were converted to `public/dances/*.json` (limb directions per frame, retargeted onto the procedural rig, which now has swinging legs). Code: `lib/robot/dance.ts`, `brain.playDance/stopDance`, `rig.ts`.
- Eyes: only one eye style is drawn at a time (no more star/heart drawn over the blue eyes).
- Identity: SAMZ answers that it was created by Shayan Sami ("Sami" is his nickname, hence SAMZ).

## v5 — dance stops by itself, new SoulTalk UI
- A dance requested on its own runs ~12 s (whole loops) and stops; the next thing the user says/types stops it too; "dance band karo" stops it. With a song it dances until the song ends or is stopped (a "Dancing" badge shows).
- SoulTalk page redesigned: stage with feeling badge, glass bottom dock (caption + wave, now-playing bar, scrollable starters, mic orb + type box + send, voice/mic-language pills).

## v6
- Normal chat: the mic is voice typing (words appear live in the text box; edit, then send).
- SoulTalk never shows provider errors: one silent retry, then a friendly in-character line.
- SoulTalk night-sky background (nebula, stars, light beam, grid floor) that follows SAMZ's feeling colour; beam sweeps while dancing.

## v7
- "song suno", "Tum Hi Ho song suno", "play X", "X chalaiye" etc. all work; if YouTube can't play any result (embedding blocked / search blocked) SAMZ plays the 30-second iTunes preview of the song instead.

## v8
- Normal chat polish: consistent larger icons (feature chips, cards, chat list, topbar, composer), gradient New chat button, Settings + Clear history in the sidebar, glowing icon tiles on the cards, gradient user bubbles, responsive card grid.

## v9
- `public/dances/thinking.json` (from Mixamo Thinking.fbx): SAMZ strikes a thinking pose while it works on an answer in SoulTalk (no forced smile).

## v10
- Welcome screen: big cards removed; only a few active chips (Write, Code, Explain, Research, Math, Ideas, SoulTalk).
- SoulTalk: songs play for "<title> suno" and when the AI adds a `[[play:"title artist"]]` tag; caption no longer clipped.
- Mobile topbar no longer overflows.
- Attachments: more vision model candidates (Gemini/OpenRouter). If images/PDFs still fail, check Vercel logs for `vision_unavailable_text_fallback` and your GEMINI_API_KEY quota; optional env `GEMINI_VISION_MODEL`, `OPENROUTER_VISION_MODEL`.
- v10.1: topbar overlap fixed (left side shrinks, right side fixed, brand text hidden on phones).
- v10.2: welcome chips are Instant answers / Code & math / Images & files / Voice typing / SoulTalk companion, all active.
- v10.3: chips use one uniform dark-pill style with cyan icons.
- v10.4: image/PDF reading tries every vision model (quota is per model) incl. Gemini lite; thinking pose also in normal chat while waiting for the reply.
- v10.5: vision candidates also come from the provider's live model list (OpenRouter free vision models, newest Gemini flash); if reading still fails the reply ends with a 'Technical:' line naming provider/model/error.
- v10.6: arms never swing behind the body while talking (talk pose rebuilt, shoulder pitch clamped); Settings has a Microphone section with an Allow button + help; SoulTalk mic error links to Settings.
- v10.7: Settings mic: when the browser has blocked it, explains that no pop-up can reappear, gives exact steps plus Check again / Reload page buttons.
- v11: SoulTalk light mode (+ sun/moon switch on the SoulTalk header), Roman Urdu UI labels now English (voice replies stay Roman Urdu), theme polish.
- v11.1: Gemini key also read from GEMINI_API_KEY / GOOGLE_API_KEY; vision failure line shows the provider's actual error text.


## v12 - AI Horde replaces Gemini
- New provider `lib/ai/providers/horde.ts` (key: `AI_HORDE_API_KEY`). Chat priority: Groq -> OpenRouter -> Horde (Horde is a slow queue, so it is the backup). Gemini is switched off (its key is no longer read).
- Chat: text goes through `/generate/text/async` and is polled, so an answer arrives in one piece after the queue (usually 5-40 s). Horde picks a worker; the provider asks for a 7-34B chat model when one is online.
- Pictures: Horde has no multimodal chat model, so an attached image is captioned (`/interrogate/async`) and the description is given to the text model. It cannot read small text inside a picture. PDFs are not supported by Horde (OpenRouter/Groq text fallback).
- Image generation: `/generate/async` (512x512, SFW, censor on).
- Voice replies fall back to the browser voice (the neural voice needed the Gemini key).
- Optional env: `HORDE_MODEL`, `HORDE_IMAGE_MODEL` to pin a model.
- v12.1: AI Horde key is cleaned (NAME=, quotes, spaces) and a rejected key falls back to the anonymous key; OpenRouter vision list updated (retired :free gemma slug).
- v12.2: 'PNG/JPG create kro' is recognised as a picture request; a subject-less request uses the previous message as its subject.
- v12.3: during dance/thinking clips the upper arm and forearm are clamped in front of the body (no hand behind the back).

## v13
- Hands stay in front of the body in dance/thinking poses (stronger clamp).
- Chat pictures: messy requests ("create a cat pictures") give a professional PNG; say "jpg" to get a JPG. Converted in the browser. Optional env: `HORDE_IMAGE_SIZE` (512–1024), `HORDE_IMAGE_UPSCALE=1`.
- SoulTalk: asking for a song now shows 3–4 options to choose from before playing.

## v13.1
- Pictures now run as a background job (`/api/image`, polled by the browser), so Vercel's 60 s request limit no longer breaks them; a live animation shows queue/progress. The server chat route keeps only a short 20 s image attempt as backup.
- Song chooser removed: songs play directly. If you say/sing a lyric line, SAMZ identifies the song and plays it.

## v13.2
- Picture progress bar with live percent; if the picture service refuses, the real reason is shown with a Try again button; Horde start retries with a minimal request when the detailed one is rejected.

## v13.3
- Picture polling uses Horde /generate/check (light) and fetches /status only when finished (Horde rate-limits /status).

## v13.4
- Pictures: instant keyless image service first (few seconds), AI Horde queue as backup with a wider model pool (shorter queue), 7 min patience.

## v13.5
- "Cat and dog picture" (no verb) now counts as a picture request; quick image service tries 2 models; total picture patience 150 s; Horde 20 steps.

## v13.6
- Long picture descriptions are compacted (~300 chars, cut at a natural break) before going to the image services; no extra suffix on detailed prompts.

## v13.7
- Pictures no longer depend on an image service: logos/posters/names/cartoons are designed as SVG by the text model (Groq/OpenRouter first, `/api/svg`) and rendered to PNG/JPG in the browser. Photo-style requests use Pollinations/Horde first (70 s), then fall back to the vector design.

## v13.8
- Fully independent pictures by default: only SAMZ-made original SVG art (PNG/JPG), prompt forbids copying brands/characters. Outside image services need ENABLE_IMAGE_SERVICES=1.

## v13.9
- Stronger vector prompt (exact subject, layered shapes); `/api/version` shows the deployed build.

## v13.10
- Vector pictures: a polished style reference in the prompt, craft rules (Bezier curves, shading, shadow, details) and a second "designer review" pass that upgrades the first drawing.

## v13.11
- Vector pictures: cut-off SVG is repaired, one automatic simpler retry, long briefs trimmed, model told never to refuse (original design instead of known characters).

## v13.12
- Vector pictures are drawn by a stronger design model on Groq (`SVG_GROQ_MODEL`, default moonshotai/kimi-k2-instruct-0905); if it is unavailable the normal chain runs.

## v13.13
- Real AI pictures: set CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN (free FLUX). Photo/illustration requests use it first (2-6 s); logos/names/posters stay vector (exact text). Without keys everything is vector art as before.

## v13.14
- Pictures inside generated PDF / Word / Excel / PowerPoint files use the same image models (FLUX first), with drawn vector art only if they all fail.
- If every image model fails, a CC0 / public domain photo is fetched from Openverse (`/api/stock`, no key needed), sharpened, and labelled in the chat as a web photo.
- Cloudflare picture models tried best-first: flux-1-schnell -> flux-2-klein-9b (override with CLOUDFLARE_IMAGE_MODELS); then Hugging Face / vector fallback.

## v13.15
- `/api/image/diag` tests the picture services and shows which one worked or the exact error.

## v13.16
- When a picture falls back to vector art, the chat says why (e.g. the Cloudflare error), so the problem is visible without logs.

## v13.17
- Microphone: SoulTalk detects the end of your sentence itself (~1 s of quiet), then SAMZ goes to the thinking pose and answers; normal-chat voice typing now auto-sends ~1.5 s after you stop talking.
- Speed: default provider order is Groq -> OpenRouter -> AI Horde (Horde is a slow queue, now only a backup / for pictures and vision).

## v13.18
- Cloudflare Account ID is validated (32 chars) / extracted from a pasted link, with a clear message when wrong.

## v13.19
- SoulTalk songs: say/type "agay kro / next / agla gana" or "peeche kro / pichla gana / previous"; Previous/Next buttons on the now-playing bar; the mic keeps listening while a song plays (only song/dance commands count, lyrics are ignored). Saying a song name plays it right away.

## 3D Fashion & Product Studio

Open it with the **3D Studio** button in the top bar (it loads on demand, so chat is unaffected).

- **Products**: sneakers, hoodie, jacket (incl. long coat), T-shirt & shirt (fitted, oversized, polo, button shirt) and pants (slim, straight, wide-leg, baggy, cargo, joggers, shorts). Clothing shapes are plain triangle data in `lib/studio/garments.ts`.
- **Looks** (`lib/studio/looks.ts`): eight one-tap outfits; typing the same sentence into "Design with AI" wears it too.
- **Everywhere**: the outfit is saved in the browser and worn by the robot in chat and SoulTalk (`lib/studio/wardrobe.ts`).
- **Dress your character** (`lib/studio/avatar.ts`): garments are mounted on the named joints of the SAMZ robot rig (`SAMZ_Body`, `SAMZ_ShoulderL/R`, `SAMZ_ElbowL/R`, `SAMZ_HipL/R`, `SAMZ_KneeL/R`, `SAMZ_HeadPivot`), so they follow every animation. The shape of each garment comes from the robot's own torso formula (`lib/studio/fit.ts`, checked by `tests/studio.test.ts`). There is no cloth simulation; the fit is rigid per joint. Taking an outfit off restores the character exactly.
- **Editor**: colours, pattern, material, AI-generated texture (uses the existing picture service), logo upload, brand text, fit/size sliders, lighting presets, 360° preview, PNG and `.glb` export.
- **AI designer**: `POST /api/studio/design` turns a text brief into a validated product spec using the existing providers (keys stay on the server); if no provider answers, a keyword parser builds it instead.
- Joint names were added to `lib/robot/rig.ts` (no visual change). A custom GLB character works only if it uses the same joint names.
