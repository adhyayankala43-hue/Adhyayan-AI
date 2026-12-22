<p align="center">
  <img src="./adhyayan-ai-logo.png" width="128" height="128" alt="Adhyayan AI Logo" />
</p>

<h1 align="center">Adhyayan AI (Pvt. GPT Model)</h1>

<p align="center">
  A single-file AI workspace inspired by ChatGPT & Gemini — built for OpenCode Zen free models and zero-setup browser deployment.
</p>

<p align="center">
  <a href="https://adhyayankala43-hue.github.io/Adhyayan-AI/"><strong>Live Demo (GitHub Pages)</strong></a>
</p>

---

## Features

- **Single self-contained HTML file** (`index.html`) — no build step, no frameworks, zero dependencies.
- **Multiple Live Free AI Backends**:
  - **Instant Free AI** (Pollinations, browser CORS `*`) — works immediately on phones, tablets, and desktops with zero login or API key (~1 reply / 45s anonymous limit per network).
  - **Puter Cloud AI** (`js.puter.com/v2/`) — true token-by-token streaming on any device with zero backend and no 45s cooldown (one-time Puter sign-in per device).
  - **OpenCode Zen Local Bridge** (`start-zenai.mjs`) — runs all **10 OpenCode Zen free models** (`$0` cost, fast warm session cache, native binary) through your own locally installed `opencode` CLI.
  - Also supports **OpenRouter**, **Groq**, **Ollama (local)**, and any custom OpenAI-compatible `/v1` endpoint.
- **ChatGPT & Gemini UX**:
  - Streaming responses with Stop, Regenerate, Edit-and-Branch, and response version switcher (`< 1/2 >`).
  - Collapsible **Thinking / Reasoning** trace (`reasoning_content` and `<think>` blocks).
  - **Interactive Canvas / Artifacts** side panel with live sandboxed preview for HTML/CSS/JS apps, SVGs, Mermaid diagrams, and Markdown.
  - **Modes & Custom Gems / GPTs**: *Standard*, *Deep Think*, *Deep Research*, *Code & Build*, *Canvas Writer*, *Creative*, *Study Tutor*, plus custom personas.
  - **Multimodal & Tools**: image/PDF/audio/video/code attachments, live Wikipedia Web Search toggle, Prompt Enhancer, and `/` slash commands.
  - **Voice Mode**: speech-to-text dictation, read-aloud TTS, and hands-free Live Voice conversation.
  - **Local-First Persistence**: chat history with search/pin/rename/delete, Temporary Chat, Memory Bank, Prompt Library, Dark/Light theme, and JSON/Markdown/PDF export.

---

## Run Online (Public Deployment)

Open the hosted site directly at **https://adhyayankala43-hue.github.io/Adhyayan-AI/** (or deploy `index.html` to Netlify Drop / Cloudflare Pages / GitHub Pages).

- Works out of the box on mobile and desktop with **Instant Free AI**.
- For rapid continuous streaming on phones and other devices, open **Settings → Connection → Puter Cloud AI**.

---

## Run Locally with All 10 OpenCode Zen Free Models ($0)

If you have Node.js 18+ and the official `opencode` CLI installed:

```bash
node start-zenai.mjs
```

Then open **http://127.0.0.1:8787** — the app automatically detects the warm local bridge and switches to **LIVE · OpenCode Zen**.

### Benchmarked Free Models (Warm Service)
| Model | Latency (short prompt) | Highlights |
| --- | --- | --- |
| `nemotron-3.5-lightning-free` | ~2.0s | Fastest default (`FAST`) |
| `deepseek-v4.1-flash-free` | ~4.0s | Vision + coding + reasoning |
| `mimo-v2.6-flash-free` | ~4.2s | Multimodal (image/audio/video) |
| `flint-v1.1-free` | ~4.6s | Coding MoE + tools |
| `hy4-flash-free` | ~6.6s | 1M context + vision |

Plus `big-pickle`, `iceman-free`, `nemotron-3.5-super-vl-free` (1M ctx), `subq-savant-1.4-free` (4M ctx), and `muse-ember-1.1-free` (1M ctx).

---

## Files

| File | Description |
| --- | --- |
| `index.html` | Complete single-file Adhyayan AI web app |
| `adhyayan-ai-logo.png` | `1024×1024` transparent RGBA PNG logo |
| `start-zenai.mjs` | Optional zero-dependency local OpenCode CLI bridge (`127.0.0.1:8787`) |

---

## Privacy Note

All chats, Memories, Gems, Prompts, and optional API keys stay exclusively in your browser's `localStorage`. Never hardcode personal API keys inside a public `index.html`.
