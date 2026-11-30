# Sights AI

Point your camera at art, landmarks, artefacts and signs — Sights AI identifies what you're looking at, tells you the 30-second story, reads it aloud in your language, and answers follow-up questions. A translate mode reads wall labels, menus and street signs for you.

**Live:** https://jctansg.github.io/sights-ai/

## Features
- Two modes: **Identify** (artwork, landmark, artefact, sign) and **Translate** (wall labels, plaques, menus, notices)
- Photo capture via the device camera (`<input capture>`) or any image file
- Spoken guides via the browser's built-in text-to-speech — no audio leaves the device
- Optional geolocation to disambiguate landmarks (coordinates go only to your AI endpoint)
- 16 output languages for explanations and voices; UI in 12 languages
- Conversations, photos and settings persist in this browser
- Dark/light theme, share button, installable PWA with offline cache
- 12 UI languages: English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt

## Languages
English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt — pick a language in the topbar.

## AI configuration (BYOK)
- OpenAI-compatible chat-completions endpoint with image (vision) support; enter base URL, API key and model in AI settings
- Key stays in this browser's localStorage (`sights-ai.v1`); requests go only to your endpoint
- Replies are steered to the "Explain in" language via a LANGUAGE instruction in every system prompt
- Speech is synthesized locally by the browser — text is never sent to a speech service

## Run locally
Any static server from the repo root or this folder:
```bash
python3 -m http.server 8000
# → http://localhost:8000/sights-ai/index.html
```

## Structure
```
sights-ai/
├── index.html … vn.html   # one page per language
├── style.css              # all styles
├── app.js                 # application logic (ES module)
├── i18n.js                # dictionaries + t()/applyStaticI18n()
├── sw.js                  # service worker (PWA offline cache)
├── manifest.webmanifest   # PWA manifest (+ sights-ai.webmanifest copy)
└── icon.svg / og-image.png
```

## License
MIT
