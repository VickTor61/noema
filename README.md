# Noema

**Live:** https://vicktor61.github.io/noema/

A voice-first intelligence you can talk to, rendered as a living field of light.

Speak, and it listens. It thinks, and the light turns and gathers. It answers aloud, and each word lights up in the subtitles as it is spoken. Everything runs in the browser on open-source models. There is no backend and no account.

![Noema speaking](public/og.jpg)

## What it does

- **Volumetric 3D presence (Three.js, WebGL2).** A raymarched plasma of domain-warped, ridged noise. It has an equatorial light disc, 14k GPU-animated motes, an anamorphic light core, bloom and a film grade. Five moods (dormant, idle, listening, thinking, speaking) blend continuously. Each mood has its own colour, motion and shape.
- **It reacts to real audio.** Your microphone level drives the presence while it listens. Its own voice (actual Web Audio samples) drives it while it speaks.
- **Cinematic subtitles.** Each spoken line appears dim and lights word by word in sync with the voice. Your own words stream in live as you speak.
- **Hands-free conversation.** It listens, waits for a pause, replies, then listens again. You can interrupt at any time.
- **Private by default.** The model, voice and (optionally) speech recognition all run on your device.

## The stack, and why

| Layer | Default | Why | Alternatives in Settings |
|---|---|---|---|
| Mind | **Qwen 3.5 2B** via [WebLLM](https://github.com/mlc-ai/web-llm) (WebGPU) | Free, private and fast enough for conversation on a laptop GPU. 1.1 GB, downloaded once and cached | Qwen 3.5 4B / 0.8B, Llama 3.2 1B; **Groq**, **Gemini**, **OpenRouter** (free-tier keys); any OpenAI-compatible endpoint (**Ollama**, **LM Studio**) |
| Voice | **Kokoro-82M** via [kokoro-js](https://github.com/hexgrad/kokoro) (ONNX, in a worker) | Open-weight neural TTS. It produces real audio, so the visuals react to the actual voice | System voices (instant, no download) |
| Hearing | Browser speech recognition | Lowest latency, with streaming partial results | **Moonshine** via transformers.js: fully on-device. It is the default where the browser has no recogniser (e.g. Firefox) |

No keyless free LLM API was usable: the one tested allows one reply every 45 seconds. That is why the default mind runs on-device.

Without WebGPU, Noema asks for a free API key from Groq, Gemini or OpenRouter instead.

## Architecture

```
src/
  main.ts              wiring: capabilities → settings → stage + conductor + UI
  core/
    conductor.ts       the conversation state machine (only place moods change)
    sentences.ts       streams tokens into speakable sentences; strips <think>/markdown
    settings.ts        persisted preferences, model + provider presets
  brain/               Mind interface → LocalMind (WebLLM worker) | CloudMind (OpenAI-compatible SSE)
  ears/                Ears interface → BrowserEars (Web Speech) | LocalEars (VAD + Moonshine worker)
  voice/               VoiceEngine interface → NeuralVoice (Kokoro worker + Web Audio) | SystemVoice
                       Speaker: ordered queue that synthesises ahead so lines flow without gaps
  audio/               shared AudioContext, mic with level meter and 16 kHz PCM tap
  scene/               Stage (renderer, post), plasma raymarch, motes, core flare, adaptive quality
  ui/                  HUD, captions, settings and transcript sheets, toasts
```

- **Visuals depend only on two inputs.** The rest of the app talks to the scene only through `stage.setMood()` and `stage.setSignals({ voice, mic })`.
- **Engines can be swapped.** Every engine implements a small interface, and the Conductor reloads only the engine whose settings changed.
- **It streams end to end.** Tokens become sentences, which become audio clips, which become timed caption words. The first sentence is spoken while the model is still writing the rest.
- **Adaptive quality.** The raymarch resolution and step count adjust to keep the frame rate steady.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:5173 in Chrome or Edge, then click **Begin**.

```bash
npm run build
npm run preview
```

- `npm run build` writes a static site to `dist/`.
- `npm run preview` serves the production build locally.

## Deploy

Pushing to `master` deploys to GitHub Pages through `.github/workflows/pages.yml`. Any other static host works too. `netlify.toml` and `vercel.json` are included. They send `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy` headers, which enable multithreaded WebAssembly and make the on-device voice and hearing faster. On a host that can't set headers (e.g. GitHub Pages), everything still works, single-threaded.

For link previews on X/Twitter, set `og:image` in `index.html` to an absolute URL on your domain.

## Controls

| | |
|---|---|
| Space, or click the presence | Talk / stop listening |
| Esc | Interrupt, or close a panel |
| / | Type instead of speaking |

## Browser support

- **Best:** Chrome or Edge on desktop with a GPU.
- **Safari 26+:** has WebGPU. Its speech recognition varies.
- **Firefox:** uses on-device hearing.
- **Phones:** work best with a cloud key, or with the 0.8B model.

## Tests

- `tests/e2e/flows.mjs` drives the real app in Chromium. It runs against `tests/e2e/mock-llm.mjs`, a streaming OpenAI-compatible mock. It covers waking, the spoken greeting, typed turns, Esc interrupts, conversation memory, API errors, the stall watchdog, barge-in and the transcript.
- `tests/local-mind.html` is a harness for the on-device model.
