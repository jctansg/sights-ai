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


## Requirements
- Node.js `>=22.23.4`
- npm

## Commands
Run these from the project root:

```sh
npm install
npm run dev       # local dev server at localhost:4321/sights-ai/
npm run build     # production build into dist/
npm run preview   # preview dist/ locally
npm run astro ... # run Astro CLI commands
```

The deployable site is the `dist/` directory. It is deployed at `https://jctansg.github.io/sights-ai/`, so `astro.config.mjs` sets `site` and `base`.

## Languages
English lives at `/`; the other 11 languages get their own routes (`/zh/`, `/hi/`, `/es/`, `/fr/`, `/id/`, `/pt/`, `/ru/`, `/ar/`, `/ja/`, `/ko/`, `/vi/`). `vn` is the internal code; it maps to the ISO `vi` prefix. Pick a language in the topbar to switch.

## AI configuration (BYOK)
- OpenAI-compatible chat-completions endpoint; enter base URL, API key and model in AI settings
- Key stays in this browser's localStorage (`sights-ai`); requests go only to your endpoint
- The full story lives locally — each new page is generated from your recent choices, keeping established details consistent

## Project structure
```text
src/
├── pageComponents/   Sights AI page body
├── layouts/          Base HTML document and head metadata
├── lib/              i18n dictionaries, locale helpers, SEO, sitemap
├── pages/            Routes (/ and /[locale]/), 404 and sitemap.xml endpoint
├── scripts/          Vanilla client entrypoint (app.js)
└── styles/           Global CSS
public/
├── icon.svg
├── og-image.png
├── manifest.webmanifest
└── sw.js             Service worker (PWA offline cache)
```

## Updating content
- Site identity and canonical URL: `SITE` in `src/content.js`
- Languages and URL prefixes: `src/lib/locales.js`
- Translations: `STR` in `src/lib/i18n.js`
- Page copy and markup: `src/pageComponents/Sights.astro`
- AI prompt and app logic: `src/scripts/app.js`

## Deployment
1. Run `npm run build`.
2. Upload the contents of `dist/` to the static host.
3. Confirm `SITE.url` in `src/content.js` and `base` in `astro.config.mjs` match the final public URL.

## License
MIT
