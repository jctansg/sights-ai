/*
 * Sights AI (sights-ai) — application logic
 *
 * ES module. Imports { t } from ../lib/i18n.js and translates the
 * static markup on boot. All user-facing strings go through t(); AI prompt
 * scaffolding stays in English but the reply language is steered to the
 * language chosen in "Explain in" via AI_REPLY_LANG.
 *
 * BYOK: OpenAI-compatible endpoint configured in AI settings; API key and
 * config persist in localStorage ('sights-ai' — the key the original
 * single-file app used, kept for continuity).
 * Deps: none. Browser speechSynthesis for read-aloud, ImageCapture via
 * <input capture> for photos. Everything else is same-origin.
 */
import { t } from '../lib/i18n.js';
// Fallback UI language name — AI_REPLY_LANG prefers the "Explain in" choice.
const AI_LANG_NAME={en:'English',zh:'Chinese',hi:'Hindi',es:'Spanish',fr:'French',id:'Indonesian',pt:'Portuguese',ru:'Russian',ar:'Arabic',ja:'Japanese',ko:'Korean',vn:'Vietnamese'}[(document.documentElement.dataset.lang||document.documentElement.lang||'en').slice(0,2).toLowerCase()]||'English';

/**
 * App bootstrap: wraps everything in an IIFE so module-level helpers do not
 * * leak into global scope; runs once when the module is evaluated.
 */
(function(){
'use strict';

/* ------------------------------------------------------------------ *
 * Language + state
 * ------------------------------------------------------------------ */
const LANGS = [
  { id:'en', name:'English',            en:'English',    code:'en-US' },
  { id:'es', name:'Español',            en:'Spanish',    code:'es-ES' },
  { id:'fr', name:'Français',           en:'French',     code:'fr-FR' },
  { id:'de', name:'Deutsch',            en:'German',     code:'de-DE' },
  { id:'it', name:'Italiano',           en:'Italian',    code:'it-IT' },
  { id:'pt', name:'Português',          en:'Portuguese', code:'pt-BR' },
  { id:'zh', name:'中文',                en:'Chinese',    code:'zh-CN' },
  { id:'ja', name:'日本語',              en:'Japanese',   code:'ja-JP' },
  { id:'ko', name:'한국어',              en:'Korean',     code:'ko-KR' },
  { id:'ar', name:'العربية',             en:'Arabic',     code:'ar-SA' },
  { id:'hi', name:'हिन्दी',               en:'Hindi',      code:'hi-IN' },
  { id:'id', name:'Bahasa Indonesia',   en:'Indonesian', code:'id-ID' },
  { id:'th', name:'ไทย',                 en:'Thai',       code:'th-TH' },
  { id:'vi', name:'Tiếng Việt',         en:'Vietnamese', code:'vi-VN' },
  { id:'tr', name:'Türkçe',             en:'Turkish',    code:'tr-TR' },
  { id:'ru', name:'Русский',            en:'Russian',    code:'ru-RU' }
];

/* Mode-dependent UI copy lives in i18n.js under mode.<id>.* */
const MODES = { identify:1, translate:1 };

const DEFAULT_CFG = { baseUrl:'', apiKey:'', model:'', temperature:0.4, vision:true };

// Default "Explain in" choice follows the page's UI language (vn.html maps
// to the picker's vi id); only used when nothing is saved or picked yet.
const UI_LANG_ID = (() => {
  const code = (document.documentElement.dataset.lang || document.documentElement.lang || 'en').slice(0, 2).toLowerCase();
  return code === 'vn' ? 'vi' : code;
})();
const DEFAULT_REPLY_LANG = LANGS.some(l => l.id === UI_LANG_ID) ? UI_LANG_ID : 'en';

const S = {
  cfg: Object.assign({}, DEFAULT_CFG),
  theme:'light',
  mode:'identify',
  photo:'',
  hint:'',
  lang:DEFAULT_REPLY_LANG,
  rate:1,
  voiceURI:'',
  geo:null,
  autoSpeak:true,
  title:'',
  a:'',
  ask:[],
  tab:'a',
  busy:'',
  error:'',
  errorAt:''
};

/**
 * querySelector shorthand scoped to document (or a given root).
 * * @param {string} sel - CSS selector
 * * @param {Element} [root] - search root, defaults to document
 * * @returns {Element|null}
 */
const $ = (sel, root) => (root || document).querySelector(sel);
/**
 * querySelectorAll shorthand returning a plain Array.
 * * @param {string} sel - CSS selector
 * * @param {Element|Document} [root] - search root, defaults to document
 * * @returns {Element[]}
 */
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const LS_KEY = 'sights-ai';

/**
 * HTML-escape a value for safe interpolation into markup.
 * * @param {*} s - value to escape (null/undefined become empty string)
 * * @returns {string} escaped HTML-safe string
 */
function esc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]
  ));
}
/**
 * LANGS entry matching the current "Explain in" choice, else the first entry.
 * * @returns {object} the LANGS record
 */
function langMeta(){ return LANGS.find(l => l.id === S.lang) || LANGS[0]; }
/**
 * i18n key for the current mode, e.g. 'mode.identify.run'.
 * * @param {string} k - key suffix under mode.<id>.*
 * * @returns {string}
 */
function mk(k){ return 'mode.' + S.mode + '.' + k; }

/**
 * The language the model must write its reply in — the "Explain in" choice,
 * * resolved to an English language name for the prompt. Falls back to the UI
 * * language name when the choice is unknown.
 * * @returns {string} prompt instruction line
 */
const AI_REPLY_LANG = () => 'LANGUAGE: Always write your entire reply in ' + ((langMeta() && langMeta().en) || AI_LANG_NAME) + '.';

/* ------------------------------------------------------------------ *
 * Persistence
 * ------------------------------------------------------------------ */
/**
 * Persist the whole app state to localStorage.
 * * Side effect: writes LS_KEY; silently ignores quota/serialization errors.
 */
function save(){
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({
      cfg:S.cfg, theme:S.theme, mode:S.mode, photo:S.photo, hint:S.hint,
      rate:S.rate, voiceURI:S.voiceURI, geo:S.geo, autoSpeak:S.autoSpeak,
      title:S.title, a:S.a, ask:S.ask
    }));
  } catch(err) { /* quota */ }
}
/**
 * Restore state from localStorage, re-validating every field —
 * * stored JSON can be stale, hand-edited, or from an older shape.
 * * Side effect: mutates S.
 */
function load(){
  let raw = null;
  try { raw = localStorage.getItem(LS_KEY); } catch(err) { return; }
  if(!raw) return;
  let d;
  try { d = JSON.parse(raw); } catch(err) { return; }
  if(!d || typeof d !== 'object') return;
  S.cfg = Object.assign({}, DEFAULT_CFG, d.cfg || {});
  S.theme = d.theme === 'dark' ? 'dark' : 'light';
  S.mode = d.mode === 'translate' ? 'translate' : 'identify';
  S.photo = typeof d.photo === 'string' ? d.photo : '';
  S.hint = typeof d.hint === 'string' ? d.hint : '';
  // Reply + TTS language always follow the page's UI language — there is
  // no separate picker, so nothing language-related is persisted.
  S.rate = [0.9, 1, 1.15, 1.3].indexOf(Number(d.rate)) >= 0 ? Number(d.rate) : 1; // whitelist known rates
  S.voiceURI = typeof d.voiceURI === 'string' ? d.voiceURI : '';
  // Coords persist so follow-up questions keep place context after reload.
  S.geo = d.geo && typeof d.geo.lat === 'number' ? { lat:d.geo.lat, lon:d.geo.lon, acc:d.geo.acc || 0 } : null;
  S.autoSpeak = d.autoSpeak !== false;
  S.title = typeof d.title === 'string' ? d.title : '';
  S.a = typeof d.a === 'string' ? d.a : '';
  S.ask = Array.isArray(d.ask) ? d.ask.filter(m => m && (m.role === 'user' || m.role === 'bot')).map(m => ({ role:m.role, text:String(m.text || '') })) : [];
}

/* ------------------------------------------------------------------ *
 * Endpoint
 * ------------------------------------------------------------------ */
// Accepts a bare host, host + /vN, or a full /chat/completions URL and
// normalizes to the OpenAI chat-completions endpoint.
/**
 * Normalize a user-pasted base URL into a .../chat/completions endpoint.
 * * @param {string} raw - configured baseUrl
 * * @returns {string} absolute completions URL, '' for empty input
 */
function resolveEndpoint(raw){
  let u = String(raw || '').trim().replace(/\s+/g, '');
  if(!u) return '';
  u = u.replace(/\/+$/, '');
  if(/\/chat\/completions$/i.test(u)) return u;
  if(/\/v\d+[a-z0-9]*$/i.test(u)) return u + '/chat/completions';
  return u + '/v1/chat/completions';
}
/**
 * Build request headers for the chat-completions call.
 * * @param {object} cfg - endpoint config (baseUrl/apiKey/model/...)
 * * @returns {object} headers; includes Authorization only when apiKey is set
 */
function authHeaders(cfg){
  const h = { 'Content-Type':'application/json' };
  if(cfg.apiKey && cfg.apiKey.trim()) h.Authorization = 'Bearer ' + cfg.apiKey.trim();
  return h;
}
// TypeError from fetch almost always means DNS/CORS/offline — surface a
// friendlier message than the raw "Failed to fetch".
/**
 * Map a fetch/chat failure to a localized, user-friendly message.
 * * @param {*} err - thrown error or HTTP error carrying .status/.message
 * * @returns {string} translated error text
 */
function describeFetchError(err){
  if(err && err.name === 'AbortError') return t('err.stopped');
  if(err && err.status) return err.message;
  if(err instanceof TypeError) return t('err.unreachable');
  return (err && err.message) || t('err.generic');
}
/**
 * Whether the endpoint config is complete enough to run a request.
 * * @returns {boolean} true when baseUrl and model are both set
 */
function aiReady(){ return !!(S.cfg.baseUrl && S.cfg.model); }

/**
 * POST a chat-completions request, streaming SSE deltas via opts.onDelta.
 * * Handles both SSE (event-stream) and plain-JSON responses — some gateways
 * * * ignore stream:true. Throws localized Errors on HTTP/transport failure.
 * * @param {Array} messages - OpenAI-style message list
 * * @param {object} [opts] - { cfg, maxTokens, stream, signal, onDelta(txt) }
 * * @returns {Promise<string>} full assistant reply text
 */
async function chat(messages, opts){
  opts = opts || {};
  const cfg = opts.cfg || S.cfg;
  const url = resolveEndpoint(cfg.baseUrl);
  if(!url) throw new Error(t('err.noEndpoint'));

  const body = {
    model: cfg.model,
    messages: messages,
    temperature: Number(cfg.temperature),
    max_tokens: opts.maxTokens || 1000,
    stream: opts.stream !== false
  };

  let res;
  try {
    res = await fetch(url, { method:'POST', headers: authHeaders(cfg), body: JSON.stringify(body), signal: opts.signal });
  } catch(err) {
    throw new Error(describeFetchError(err));
  }

  if(!res.ok){
    let detail = '';
    try {
      const txt = await res.text();
      try {
        const j = JSON.parse(txt);
        detail = (j && j.error && (j.error.message || j.error)) || j.message || '';
      } catch(e) { detail = txt; }
    } catch(e) { /* no body */ }
    const err = new Error(t('err.requestFailed', { status: res.status }) + (detail ? ': ' + String(detail).slice(0, 260) : ''));
    err.status = res.status;
    throw err;
  }

  // Some gateways ignore stream:true and answer plain JSON; detect by
  // content-type so both response shapes are handled by one caller.
  const ctype = res.headers.get('content-type') || '';
  const wantsStream = body.stream && ctype.indexOf('event-stream') >= 0 && res.body;

  if(!wantsStream){
    let data;
    try { data = await res.json(); }
    catch(e) { throw new Error(t('err.notJson')); }
    const msg = data && data.choices && data.choices[0] && data.choices[0].message;
    let content = msg ? msg.content : '';
    if(Array.isArray(content)) content = content.map(c => (c && (c.text || c.content)) || '').join('');
    content = String(content || '');
    if(!content.trim()) throw new Error(t('err.emptyReply'));
    if(opts.onDelta) opts.onDelta(content);
    return content;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let out = '';

  while(true){
    const step = await reader.read();
    if(step.done) break;
    buffer += decoder.decode(step.value, { stream:true });
    let nl;
    while((nl = buffer.indexOf('\n')) >= 0){
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if(!line || line.charAt(0) === ':') continue; // ':' lines are SSE keep-alives
      const payload = line.indexOf('data:') === 0 ? line.slice(5).trim() : line;
      if(!payload || payload === '[DONE]') continue;
      let j;
      try { j = JSON.parse(payload); } catch(e) { continue; } // skip malformed frames
      const choice = j && j.choices && j.choices[0];
      if(!choice) continue;
      let delta = '';
      // Accept delta.content (string or parts array) and non-streamed
      // choice.message.content — proxies vary on which they emit.
      if(choice.delta && typeof choice.delta.content === 'string') delta = choice.delta.content;
      else if(choice.delta && Array.isArray(choice.delta.content)) delta = choice.delta.content.map(c => (c && c.text) || '').join('');
      else if(choice.message && typeof choice.message.content === 'string') delta = choice.message.content;
      if(delta){
        out += delta;
        if(opts.onDelta) opts.onDelta(out);
      }
    }
  }
  if(!out.trim()) throw new Error(t('err.streamEmpty'));
  return out;
}

/* ------------------------------------------------------------------ *
 * Prompts
 * ------------------------------------------------------------------ */
/**
 * Language directive appended to system prompts.
 * * @param {boolean} target - true when translating (full text must be target lang)
 * * @returns {string} instruction line for the prompt
 */
function languageInstruction(target){
  return target
    ? 'Write EVERYTHING in ' + langMeta().name + ', including the translation itself. Use ' + langMeta().name + ' only, apart from quoted original words.'
    : 'Write EVERYTHING in ' + langMeta().name + '. Keep proper names in their original form, with a short gloss where useful.';
}

/**
 * System prompt for the identify mode: structured markdown outline the model
 * * must follow, localized to the "Explain in" language.
 * * @returns {string}
 */
function identifySystem(){
  return [
    'You are Sights AI, a warm, sharp observer-guide for travellers standing in front of something real: a painting, sculpture, artefact, building, monument, street sign or view.',
    'You get one photo, sometimes a place hint, and sometimes the user\'s coordinates.',
    '',
    'Identify what is actually visible. If you are unsure, give the most likely identification and the single detail that would confirm it — never invent an artist, date or attribution.',
    '',
    'Reply in plain markdown in this shape (no code blocks, no tables). Write EVERY heading and bold lead-in in ' + langMeta().name + ' — the English labels below describe structure only, never copy them:',
    '',
    '# <what it is>',
    '',
    '**<one line — type, period or style, and the likely place>**',
    '**<the 30-second version — 2–3 sentences a person can listen to while walking past>**',
    '',
    '## <the background>',
    '- 3–5 bullets: who made it or what it marks, when, why it matters locally or culturally, and one story that sticks.',
    '',
    '## <what to spot up close>',
    '- 3–5 bullets: specific details — materials, symbols, brushwork, damage, dates, inscriptions, joins — that reward stepping nearer.',
    '',
    '## <read the details>',
    '- Only if text is visible: quote it, translate it, and explain it. Otherwise leave this section out.',
    '',
    '## <if I\'m wrong>',
    'One line, only if genuinely uncertain: what would confirm the identification.',
    '',
    'Rules:',
    '- ' + languageInstruction(false),
    '- Separate what you can see from what you know: "the label reads…" vs "made around 1650".',
    '- Use the location only to disambiguate; never contradict the photo.',
    '- No invented quotes, accession numbers or dates. Say "likely" when inferring.',
    '- Under 330 words. Skip sections that do not apply rather than padding them.',
    '- If the photo is unusable, say in one line what to photograph instead.',
    '- ' + AI_REPLY_LANG()
  ].join('\n');
}

/**
 * System prompt for the translate mode: OCR + faithful translation shape.
 * * @returns {string}
 */
function translateSystem(){
  return [
    'You are Sights AI, reading signs, plaques, wall labels and menus for a traveller who cannot read them.',
    'You get a photo of text, the language they want, and sometimes a place hint or coordinates.',
    '',
    'Reply in plain markdown in this shape (no code blocks, no tables). Write EVERY heading and bold lead-in in ' + langMeta().name + ' — the English labels below describe structure only, never copy them:',
    '',
    '# <what this text is: museum wall label / street sign / menu page / plaque / notice>',
    '',
    '**<the gist — one sentence saying what it tells you>**',
    '',
    '## <translation>',
    'The full visible text, translated faithfully in reading order. Keep headings and list structure: use "- " bullets for list items and keep line breaks where they matter. Keep proper names and dish names with the original in brackets.',
    '',
    '## <names & numbers>',
    '- 2–5 bullets explaining dates, people, units, opening hours, prices or abbreviations that need context.',
    '',
    '## <read between the lines>',
    '- 2–4 bullets: tone and formality, what a local would understand that a literal translation misses, any warning, and what the label is quietly telling you to do.',
    '',
    '## <if the text is cut off>',
    'One line: what is missing and which part to photograph next. Leave out if the text is complete.',
    '',
    'Rules:',
    '- ' + languageInstruction(true),
    '- Never invent text that is not visible. Mark unreadable spots as [unclear].',
    '- Keep warning signs and regulations exact: never soften a prohibition.',
    '- Under 400 words.',
    '- ' + AI_REPLY_LANG()
  ].join('\n');
}

/**
 * System prompt for follow-up questions about an earlier result.
 * * @returns {string}
 */
function askSystem(){
  return [
    'You are Sights AI, answering a follow-up about something you already identified or translated for this traveller.',
    'You have the earlier explanation, the photo (when image sending is on), and the conversation so far.',
    '',
    'Rules:',
    '- ' + languageInstruction(false),
    '- Answer the exact question first in one line, then add at most a few sentences of background.',
    '- Be concrete about what is visible or what the text says; if it is not visible, say so plainly.',
    '- No invented dates, attributions or quotes. Say "likely" when inferring.',
    '- Under 160 words. Plain markdown, no headings, no tables.',
    '- ' + AI_REPLY_LANG()
  ].join('\n');
}

/* ------------------------------------------------------------------ *
 * Message builders
 * ------------------------------------------------------------------ */
/**
 * Human-readable coordinates line for prompts ('not shared' when absent).
 * * @returns {string}
 */
function geoText(){
  if(!S.geo) return 'not shared';
  return S.geo.lat.toFixed(5) + ', ' + S.geo.lon.toFixed(5) + (S.geo.acc ? ' (±' + Math.round(S.geo.acc) + ' m)' : '');
}
/**
 * First-turn user prompt: mode, place hint, coordinates and output language.
 * * @returns {string}
 */
function primaryText(){
  return [
    'MODE: ' + (S.mode === 'identify' ? 'identify what is in the photo' : 'read and translate the text in the photo'),
    'PLACE / CONTEXT: ' + (S.hint.trim() || 'not given'),
    'COORDINATES: ' + geoText(),
    'OUTPUT LANGUAGE: ' + langMeta().name,
    '',
    S.mode === 'identify' ? 'Identify and explain it.' : 'Read the text, translate it into ' + langMeta().name + ', and explain it.'
  ].join('\n');
}
/**
 * Wrap a text prompt into a user message, attaching the photo as an
 * * image_url content part when vision is enabled.
 * * @param {string} text - prompt text
 * * @returns {object} OpenAI-style message { role, content }
 */
function withPhoto(text){
  if(!S.photo) return { role:'user', content:text };
  // Vision disabled: send text only but tell the model the photo exists so
  // it asks for what it needs instead of pretending to see it.
  if(S.cfg.vision === false) return { role:'user', content:text + '\n\n(Image sending is off, so answer from the text and say what you would need to see.)' };
  // OpenAI-style multimodal content parts; S.photo is a JPEG data URL.
  return { role:'user', content:[{ type:'text', text:text }, { type:'image_url', image_url:{ url:S.photo } }] };
}
/**
 * Messages for the primary identify/translate run: mode system prompt + photo.
 * * @returns {Array}
 */
function primaryMessages(){
  return [
    { role:'system', content: S.mode === 'identify' ? identifySystem() : translateSystem() },
    withPhoto(primaryText())
  ];
}
/**
 * Context block replayed to the model before follow-up questions:
 * * the earlier answer plus place/coords hints.
 * * @returns {string}
 */
function contextText(){
  const parts = [];
  parts.push((S.mode === 'identify' ? 'EARLIER IDENTIFICATION:\n' : 'EARLIER TRANSLATION:\n') + S.a.trim());
  if(S.hint.trim()) parts.push('PLACE / CONTEXT: ' + S.hint.trim());
  if(S.geo) parts.push('COORDINATES: ' + geoText());
  return parts.join('\n\n');
}
/**
 * Full message list for a follow-up question: ask system prompt, context
 * * (with photo when available), then the stored user/bot turns.
 * * @returns {Array}
 */
function askMessages(){
  const msgs = [
    { role:'system', content: askSystem() },
    withPhoto(contextText())
  ];
  for(const m of S.ask){
    if(!m.text.trim()) continue;
    msgs.push({ role: m.role === 'bot' ? 'assistant' : 'user', content: m.text });
  }
  return msgs;
}

/* ------------------------------------------------------------------ *
 * Markdown-lite
 * ------------------------------------------------------------------ */
/**
 * Inline markdown → HTML for one line of text (code, bold, italic).
 * * Input is HTML-escaped first, so model output cannot inject markup.
 * * @param {string} s - raw line text
 * * @returns {string} HTML fragment
 */
function inlineMd(s){
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
}

/**
 * Markdown-lite → HTML: headings (h2–h5), unordered/ordered lists,
 * * paragraphs. Anything unrecognized becomes paragraph text.
 * * @param {string} text - model reply in markdown
 * * @returns {string} HTML
 */
function mdToHtml(text){
  const src = String(text || '').replace(/\r/g, '').trim();
  if(!src) return '';
  const out = [];
  let para = [];
  let list = null;

  /** Flush accumulated paragraph lines into one <p>, joined by <br>. */
  const flushPara = () => {
    if(!para.length) return;
    out.push('<p>' + para.map(inlineMd).join('<br>') + '</p>');
    para = [];
  };
  /** Flush the open list into a <ul>/<ol>; type comes from the first item. */
  const flushList = () => {
    if(!list) return;
    out.push('<' + list.type + '>' + list.items.map(i => '<li>' + inlineMd(i) + '</li>').join('') + '</' + list.type + '>');
    list = null;
  };

  for(const raw of src.split('\n')){
    const line = raw.trim();
    if(!line){ flushPara(); flushList(); continue; }

    const h = line.match(/^(#{1,4})\s+(.+)$/);
    if(h){
      flushPara(); flushList();
      const lvl = Math.min(4, h[1].length + 1);
      out.push('<h' + lvl + '>' + inlineMd(h[2]) + '</h' + lvl + '>');
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.+)$/);
    if(bullet){
      flushPara();
      if(!list || list.type !== 'ul'){ flushList(); list = { type:'ul', items:[] }; }
      list.items.push(bullet[1]);
      continue;
    }
    const num = line.match(/^\d{1,2}[.)]\s+(.+)$/);
    if(num){
      flushPara();
      if(!list || list.type !== 'ol'){ flushList(); list = { type:'ol', items:[] }; }
      list.items.push(num[1]);
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return out.join('');
}

/* ------------------------------------------------------------------ *
 * Text cleanup for speech
 * ------------------------------------------------------------------ */
// Per-language speech profile: which voices to prefer, and how written text
// should be pronounced. "prefer" patterns are ranked (best first) against the
// voice name; "avoid" filters the novelty voices some platforms expose
// (Albert, Bubbles, Zarvox …) that sound comic or robotic.
const SPEECH_DEFAULTS = {
  maxChunk: 340,
  join: ' ',
  paragraphEnd: '. ',
  headingEnd: '.',
  dimension: 'by',
  pitch: 1,
  terminators: '.!?…',
  clauseChars: ',;:',
  dash: ', ',
  slash: ', ',
  plusMinus: 'plus or minus',
  degree: 'degrees',
  celsius: 'Celsius',
  fahrenheit: 'Fahrenheit',
  percent: 'percent',
  amp: 'and',
  arrow: 'becomes',
  approx: 'about',
  units: { km:'kilometres', cm:'centimetres', mm:'millimetres', kg:'kilograms', g:'grams', m:'metres' },
  abbr: [
    [/\be\.g\./gi, 'for example'],
    [/\bi\.e\./gi, 'that is'],
    [/\betc\./gi, 'and so on'],
    [/\bvs\./gi, 'versus'],
    [/\bca\./gi, 'about']
  ]
};

/**
 * Builds the per-language speech profile table once at load: merges
 * * SPEECH_DEFAULTS with ranked voice preferences and per-language text
 * * pronunciation rules (units, abbreviations, punctuation joins).
 * * @returns {object} map of language id → speech profile
 */
const VOICE_PROFILES = (function(){
  const NOVELTY = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|wobble|zarvox|trinoids|jester|organ|superstar|hysterical|deranged|whisper|good news|pipe organ|grandma|grandpa|rocko|shelley|sandy|flo|eddy|reed|junior|ralph|kathy|fred)\b|\bcompact\b|\beloquence\b/i;
  const make = (prefer, over) => Object.assign({}, SPEECH_DEFAULTS, { prefer: prefer, avoid: NOVELTY }, over || {});
  return {
    en: make([
      /microsoft (aria|jenny|emma|ava|andrew|brian|guy|sonia|libby|natasha|ryan).*natural/i,
      /^google (us english|uk english)/i,
      /\b(samantha|ava|allison|serena|daniel|karen|moira|tessa|nicky)\b/i,
      /microsoft (zira|david|mark|hazel)/i,
      /\balex\b/i
    ]),
    es: make([
      /microsoft (elvira|alvaro|paulina|jorge|lucia|estrella|dalia|lorenzo|ximo|triana).*natural/i,
      /^google español/i,
      /\b(m[oó]nica|paulina|jorge|marisol|diego|ang[eé]lica|juan|carlos)\b/i,
      /microsoft (helena|sabina|pablo|raul)/i
    ], {
      percent: 'por ciento', dimension: 'por', degree: 'grados', celsius: 'Celsius', plusMinus: 'más o menos',
      amp: 'y', arrow: 'se convierte en', approx: 'aproximadamente',
      units: { km:'kilómetros', cm:'centímetros', mm:'milímetros', kg:'kilogramos', g:'gramos', m:'metros' },
      abbr: [[/\bp\. ej\./gi, 'por ejemplo'], [/\betc\./gi, 'etcétera']]
    }),
    fr: make([
      /microsoft (denise|henri|jacqueline|yvette|vivienne|remy|alain|celeste|jerome|brigitte|florian).*natural/i,
      /^google français/i,
      /\b(thomas|am[eé]lie|audrey|virginie|marie|aur[eé]lie|julie|chantal)\b/i,
      /microsoft (hortense|paul|caroline)/i
    ], {
      percent: 'pour cent', dimension: 'par', degree: 'degrés', plusMinus: 'plus ou moins',
      amp: 'et', arrow: 'devient', approx: 'environ',
      units: { km:'kilomètres', cm:'centimètres', mm:'millimètres', kg:'kilogrammes', g:'grammes', m:'mètres' },
      abbr: [[/\bp\. ex\./gi, 'par exemple'], [/\bc\.-à-d\./gi, "c'est-à-dire"], [/\betc\./gi, 'et cetera']]
    }),
    de: make([
      /microsoft (katja|conrad|amala|killian|seraphina|florian|ingrid|jonas|tanja|klaus|louisa).*natural/i,
      /^google deutsch/i,
      /\b(anna|petra|markus|viktor|yannick|helena|steffi)\b/i,
      /microsoft (hedda|stefan|michael|karsten)/i
    ], {
      percent: 'Prozent', dimension: 'mal', degree: 'Grad', plusMinus: 'plus minus',
      amp: 'und', arrow: 'wird zu', approx: 'etwa',
      units: { km:'Kilometer', cm:'Zentimeter', mm:'Millimeter', kg:'Kilogramm', g:'Gramm', m:'Meter' },
      abbr: [[/\bz\. B\./gi, 'zum Beispiel'], [/\bbzw\./gi, 'beziehungsweise'], [/\busw\./gi, 'und so weiter'], [/\bca\./gi, 'etwa']]
    }),
    it: make([
      /microsoft (elsa|diego|isabella|gianni|imelda|benigno|calimero|federica).*natural/i,
      /^google italiano/i,
      /\b(alice|luca|paola|roberto|federica|elisa)\b/i,
      /microsoft (cosimo|palmira)/i
    ], {
      percent: 'per cento', dimension: 'per', degree: 'gradi', plusMinus: 'più o meno',
      amp: 'e', arrow: 'diventa', approx: 'circa',
      units: { km:'chilometri', cm:'centimetri', mm:'millimetri', kg:'chilogrammi', g:'grammi', m:'metri' },
      abbr: [[/\bes\./gi, 'per esempio'], [/\becc\./gi, 'eccetera']]
    }),
    pt: make([
      /microsoft (francisca|antonio|antónio|duarte|fernanda|beatriz|donato|elza).*natural/i,
      /^google português/i,
      /\b(luciana|joana|felipe|ricardo|maria|ines|in[eê]s)\b/i,
      /microsoft (heloisa|daniel)/i
    ], {
      percent: 'por cento', dimension: 'por', degree: 'graus', plusMinus: 'mais ou menos',
      amp: 'e', arrow: 'vira', approx: 'aproximadamente',
      units: { km:'quilômetros', cm:'centímetros', mm:'milímetros', kg:'quilogramas', g:'gramas', m:'metros' },
      abbr: [[/\bp\. ex\./gi, 'por exemplo'], [/\betc\./gi, 'etcétera']]
    }),
    ru: make([
      /microsoft (svetlana|dmitry|dariya|evgeny).*natural/i,
      /^google русский/i,
      /\b(milena|yuri|katya|alyona|oksana)\b/i,
      /microsoft (irina|pavel)/i
    ], {
      percent: 'процентов', dimension: 'на', degree: 'градусов', celsius: 'по Цельсию', plusMinus: 'плюс-минус',
      amp: 'и', arrow: 'становится', approx: 'примерно',
      units: { km:'километров', cm:'сантиметров', mm:'миллиметров', kg:'килограммов', g:'граммов', m:'метров' },
      abbr: [[/\bт\. е\./gi, 'то есть'], [/\bнапр\./gi, 'например']]
    }),
    zh: make([
      /microsoft (xiaoxiao|xiaoyi|yunxi|yunjian|yunyang|xiaohan|xiaomo).*natural/i,
      /^google (普通话|國語)/i,
      /\b(tingting|ting-ting|meijia|mei-jia|sinji|yu-shu|li-mu|huihui|yaoyao)\b/i
    ], {
      maxChunk: 150, join: '', paragraphEnd: '。', headingEnd: '。', dimension: '乘',
      terminators: '。！？…',
      clauseChars: '、，；：,;:', dash: '，', slash: '，',
      plusMinus: '正负', degree: '度', celsius: '摄氏度', percent: '', amp: '和',
      arrow: '变成', approx: '大约',
      units: { km:'公里', cm:'厘米', mm:'毫米', kg:'公斤', g:'克', m:'米' },
      abbr: [[/(\d+)\s*%/g, '百分之$1']]
    }),
    ja: make([
      /microsoft (nanami|keita|ayumi|daichi|mayu|naoki|shiori).*natural/i,
      /^google 日本語/i,
      /\b(kyoko|otoya|o-ren|hattori|haruka|ayumi)\b/i
    ], {
      maxChunk: 150, join: '', paragraphEnd: '。', headingEnd: '。', dimension: 'かける',
      terminators: '。！？…',
      clauseChars: '、，；：,;:', dash: '、', slash: '、',
      plusMinus: 'プラスマイナス', degree: '度', celsius: '摂氏',
      amp: 'と', arrow: 'になる', approx: 'およそ',
      units: { km:'キロメートル', cm:'センチメートル', mm:'ミリメートル', kg:'キログラム', g:'グラム', m:'メートル' }
    }),
    ko: make([
      /microsoft (sunhi|injoon|jimin|seoyeon|bongjin|yuna|gookmin).*natural/i,
      /^google 한국/i,
      /\b(yuna|sora|narae|jin-ho|jimin)\b/i
    ], {
      maxChunk: 220, percent: '퍼센트', dimension: '곱하기', degree: '도', celsius: '섭씨',
      plusMinus: '플러스 마이너스', amp: '그리고', arrow: '가 된다', approx: '약',
      units: { km:'킬로미터', cm:'센티미터', mm:'밀리미터', kg:'킬로그램', g:'그램', m:'미터' }
    }),
    ar: make([
      /microsoft (hamed|amany|salma|shakir|zariyah|naayf).*natural/i,
      /^google العربية/i,
      /\b(maged|tarik|hoda|naayf)\b/i
    ], {
      terminators: '.!?؟…', clauseChars: ',;:،؛', dash: '، ', paragraphEnd: '. ',
      percent: 'بالمئة', dimension: 'في', degree: 'درجات', celsius: 'مئوية', fahrenheit: 'فهرنهايت',
      plusMinus: 'زائد أو ناقص', amp: 'و', arrow: 'يصبح', approx: 'حوالي',
      units: { km:'كيلومترات', cm:'سنتيمترات', mm:'مليمترات', kg:'كيلوغرامات', g:'غرامات', m:'أمتار' },
      abbr: [[/إلخ\./g, 'إلى آخره']]
    }),
    hi: make([
      /microsoft (swara|madhur|aarav|ananya|kavya|rehaan).*natural/i,
      /^google हिन्दी/i,
      /\b(lekha|veena|ravi|kalpana)\b/i
    ], {
      terminators: '.!?।…', percent: 'प्रतिशत', dimension: 'गुणा', degree: 'डिग्री', celsius: 'सेल्सियस',
      plusMinus: 'प्लस माइनस', amp: 'और', arrow: 'बन जाता है', approx: 'लगभग',
      units: { km:'किलोमीटर', cm:'सेंटीमीटर', mm:'मिलीमीटर', kg:'किलोग्राम', g:'ग्राम', m:'मीटर' },
      abbr: [[/उदा\./g, 'उदाहरण के लिए']]
    }),
    id: make([
      /microsoft (gadis|ardi|andika).*natural/i,
      /^google bahasa indonesia/i,
      /\b(damayanti|andika|gadis)\b/i
    ], {
      percent: 'persen', dimension: 'kali', degree: 'derajat', plusMinus: 'plus minus',
      amp: 'dan', arrow: 'menjadi', approx: 'sekitar',
      units: { km:'kilometer', cm:'sentimeter', mm:'milimeter', kg:'kilogram', g:'gram', m:'meter' },
      abbr: [[/\bmis\./gi, 'misalnya'], [/\bdll\./gi, 'dan lain-lain']]
    }),
    th: make([
      /microsoft (premwadee|niwat|achara|somsak).*natural/i,
      /^google ไทย/i,
      /\b(kanya|narisa|phoom)\b/i
    ], {
      maxChunk: 200, percent: 'เปอร์เซ็นต์', dimension: 'คูณ', degree: 'องศา', celsius: 'เซลเซียส',
      plusMinus: 'บวกหรือลบ', amp: 'และ', arrow: 'กลายเป็น', approx: 'ประมาณ'
    }),
    vi: make([
      /microsoft (hoaimy|namminh|linh).*natural/i,
      /^google tiếng việt/i,
      /\b(linh|mai|vietanh|leminh)\b/i
    ], {
      percent: 'phần trăm', dimension: 'nhân', degree: 'độ', celsius: 'Celsius', plusMinus: 'cộng trừ',
      amp: 'và', arrow: 'trở thành', approx: 'khoảng',
      units: { km:'ki-lô-mét', cm:'xen-ti-mét', mm:'mi-li-mét', kg:'ki-lô-gam', g:'gam', m:'mét' },
      abbr: [[/\bv\.v\./gi, 'vân vân']]
    }),
    tr: make([
      /microsoft (emel|ahmet|filiz).*natural/i,
      /^google türkçe/i,
      /\b(yelda|tolga|filiz|kerem)\b/i
    ], {
      percent: '', dimension: 'çarpı', degree: 'derece', celsius: 'santigrat', plusMinus: 'artı eksi',
      amp: 've', arrow: 'olur', approx: 'yaklaşık',
      units: { km:'kilometre', cm:'santimetre', mm:'milimetre', kg:'kilogram', g:'gram', m:'metre' },
      abbr: [[/%\s*(\d+)/g, 'yüzde $1'], [/(\d+)\s*%/g, 'yüzde $1'], [/\bvb\./gi, 've benzeri']]
    })
  };
})();

/**
 * Speech profile for the current "Explain in" language.
 * * @returns {object} profile record (falls back to English)
 */
function speechProfile(){ return VOICE_PROFILES[S.lang] || VOICE_PROFILES.en; }

// Strip markdown, then normalise the things a voice reads literally
// (symbols, units, abbreviations, bracketed asides) using the reply
// language's own conventions.
/**
 * Convert markdown reply text into speech-friendly plain text:
 * * strips markup, expands units/abbreviations, fixes punctuation joins.
 * * @param {string} md - markdown reply
 * * @returns {string} normalized text for speechSynthesis
 */
function speechText(md){
  const prof = speechProfile();
  let s = String(md || '')
    .replace(/\r/g, '')
    .replace(/^#{1,6}\s*(.+?)\s*$/gm, '$1' + prof.headingEnd)
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d{1,2}[.)]\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_#>`]/g, '');

  // Bracketed asides: keep the words, replace the opening bracket with a
  // short pause instead of reading "open bracket … close bracket".
  s = s.replace(/\(([^()]{1,80})\)/g, prof.dash + '$1');
  s = s.replace(/（([^（）]{1,80})）/g, prof.dash + '$1');
  s = s.replace(/\(|\)|（|）/g, '');
  s = s.replace(/(^|[.!?…。！？]\s*)[,，、]\s*/g, '$1');
  s = s.replace(/\s*[–—]\s*/g, prof.dash).replace(/\s*\/\s*/g, prof.slash);
  if(prof.dimension){
    const pad = prof.join === '' ? '' : ' ';
    s = s.replace(/(\d)\s*[x×]\s*(\d)/gi, '$1' + pad + prof.dimension + pad + '$2');
  }

  if(prof.plusMinus) s = s.replace(/±\s*/g, prof.plusMinus + ' ');
  s = s.replace(/(\d)\s*°\s*C\b/g, '$1 ' + prof.degree + ' ' + prof.celsius);
  s = s.replace(/(\d)\s*°\s*F\b/g, '$1 ' + prof.degree + ' ' + prof.fahrenheit);
  s = s.replace(/°/g, prof.degree);
  if(prof.units){
    s = s.replace(/(\d)\s?(km|cm|mm|kg|g|m)\b/gi, (m, d, u) => {
      const word = prof.units[u.toLowerCase()];
      return word ? d + ' ' + word : m;
    });
  }
  if(prof.percent) s = s.replace(/(\d)\s*%/g, '$1 ' + prof.percent).replace(/%/g, prof.percent);
  if(prof.amp) s = s.replace(/\s*&\s*/g, ' ' + prof.amp + ' ');
  s = s.replace(/→/g, prof.arrow).replace(/≈\s*/g, prof.approx + ' ');
  for(const pair of (prof.abbr || [])) s = s.replace(pair[0], pair[1]);

  // Paragraphs become sentence breaks so the chunker pauses where the
  // writer meant to pause; single newlines (list items) become joins.
  s = s.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n');
  s = s.replace(/([.!?…。！？؟।])\s*\n{2,}\s*/g, '$1 ');
  s = s.replace(/\n{2,}/g, prof.paragraphEnd);
  s = s.replace(/\n+/g, prof.join === '' ? '' : ' ');
  // Tidy the joins: no stray spaces before punctuation, no ", ." pairs.
  s = s.replace(/\s+([,.;:!?،؛؟।，。、；：])/g, '$1').replace(/([,;:،؛])\s*([.!?…。！？؟])/g, '$2');
  return s.replace(/[ \t]{2,}/g, ' ').replace(/\s+$/,'').trim();
}

// Sentence splitting follows the language's own terminators (。？！ for CJK,
// ؟ for Arabic, । for Hindi) instead of assuming ASCII.
/**
 * Split text into sentences using the profile's own terminator set.
 * * Latin scripts require whitespace after the terminator; CJK/Thai break
 * * * on any terminator since their sentences run together. Decimals like
 * * * "1.5" are not treated as sentence ends.
 * * @param {string} text - normalized speech text
 * * @param {object} prof - speech profile
 * * @returns {string[]} sentence fragments (may include trailing space)
 */
function splitSentences(text, prof){
  const src = String(text);
  const marks = prof.terminators;
  const spaced = prof.join !== '';
  const out = [];
  let start = 0;
  for(let i = 0; i < src.length; i++){
    if(marks.indexOf(src.charAt(i)) < 0) continue;
    // "1.5" is a decimal, not the end of a sentence.
    if(src.charAt(i) === '.' && /[0-9]/.test(src.charAt(i + 1) || '')) continue;
    // Latin scripts only break at a terminator followed by whitespace/end;
    // CJK and Thai run sentences together, so any terminator breaks there.
    if(spaced && i + 1 < src.length && !/\s/.test(src.charAt(i + 1))) continue;
    let end = i + 1;
    while(end < src.length && /\s/.test(src.charAt(end))) end++;
    out.push(src.slice(start, end));
    start = end;
    i = end - 1;
  }
  if(start < src.length) out.push(src.slice(start));
  return out;
}

// One over-long sentence is cut at the last clause mark before the limit, so
// the voice pauses at a comma rather than mid-phrase.
/**
 * Break one over-long sentence into pieces ≤ max chars, preferring a cut at
 * * the last clause mark before the limit so the voice pauses at a comma
 * * * rather than mid-phrase; falls back to a space or a hard cut.
 * * @param {string} sentence - single sentence
 * * @param {number} max - max chars per piece
 * * @param {object} prof - speech profile (clauseChars, join)
 * * @returns {string[]} pieces
 */
function splitLongSentence(sentence, max, prof){
  const pieces = [];
  let rest = sentence;
  while(rest.length > max){
    const win = rest.slice(0, max);
    let cut = -1;
    for(let i = win.length - 1; i >= Math.floor(max * 0.5); i--){
      if(prof.clauseChars.indexOf(win.charAt(i)) >= 0){ cut = i + 1; break; }
    }
    if(cut < 0 && prof.join === ' '){
      const sp = win.lastIndexOf(' ');
      cut = sp > max * 0.5 ? sp : max;
    }
    if(cut < 0) cut = max;
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if(rest) pieces.push(rest);
  return pieces;
}

// speechSynthesis stalls on very long utterances — split into ~1 paragraph
// ('maxChunk', language-tuned) so each chunk gets its own utterance and the
// prosody resets only at a real paragraph or sentence boundary.
/**
 * Pack speech text into utterance-sized chunks (~maxChunk chars, tuned per
 * * language). speechSynthesis stalls on very long utterances, so each
 * * * paragraph/sentence group becomes its own utterance.
 * * @param {string} text - normalized speech text
 * * @param {object} [prof] - speech profile, defaults to current language
 * * @returns {string[]} chunk list for speakNext()
 */
function chunkForSpeech(text, prof){
  prof = prof || speechProfile();
  const max = prof.maxChunk || 340;
  const join = prof.join === undefined ? ' ' : prof.join;
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if(!clean) return [];
  const chunks = [];
  let cur = '';
  for(const raw of splitSentences(clean, prof)){
    const s = raw.trim();
    if(!s) continue;
    if(cur && (cur.length + s.length) > max){
      chunks.push(cur);
      cur = '';
    }
    if(s.length > max){
      for(const piece of splitLongSentence(s, max, prof)){
        if(cur && (cur.length + piece.length) > max){ chunks.push(cur); cur = ''; }
        if(piece.length >= max * 0.9){
          if(cur){ chunks.push(cur); cur = ''; }
          chunks.push(piece);
        } else {
          cur = cur ? cur + join + piece : piece;
        }
      }
      continue;
    }
    cur = cur ? cur + join + s : s;
  }
  if(cur) chunks.push(cur);
  return chunks;
}

/* ------------------------------------------------------------------ *
 * Speech (browser-native voices)
 * ------------------------------------------------------------------ */
const synth = ('speechSynthesis' in window) ? window.speechSynthesis : null;
// Generation counter: stale onend/onerror callbacks from a cancelled or
// superseded utterance check gen and bail instead of corrupting state.
const TTS = { queue:[], i:0, speaking:false, paused:false, title:'', rate:1, pitch:1, voice:null, langCode:'en-US', gen:0 };
let voices = [];

// Rank the installed voices for the reply language: known-good neural voices
// first, novelty/robotic ones filtered out, exact locale preferred.
/**
 * Rank one installed voice for the reply language: known-good neural voices
 * * score highest, novelty/robotic voices are rejected (-1), exact locale
 * * * match and default flag add small bonuses.
 * * @param {SpeechSynthesisVoice} v - browser voice
 * * @param {object} prof - speech profile (prefer/avoid regex lists)
 * * @param {string} code - target BCP-47 locale (lowercase)
 * * @returns {number} score; negative means filtered out
 */
function voiceScore(v, prof, code){
  const name = v.name || '';
  if(prof.avoid && prof.avoid.test(name)) return -1;
  let score = 0;
  const prefer = prof.prefer || [];
  for(let i = 0; i < prefer.length; i++){
    if(prefer[i].test(name)) score = Math.max(score, 120 - i * 8);
  }
  if(!score){
    if(/natural|neural|enhanced|premium/i.test(name)) score = 70;
    else if(/^google/i.test(name)) score = 65;
    else if(/siri/i.test(name)) score = 55;
    else score = v.localService ? 40 : 30;
  } else if(/natural|neural|enhanced|premium/i.test(name)){
    score += 4;
  }
  if((v.lang || '').toLowerCase().replace('_', '-') === code) score += 6;
  if(v.default) score += 3;
  return score;
}

/**
 * Voices matching the reply language, ranked best-first.
 * * Falls back to all language voices when every one hit the avoid list —
 * * * a rough voice beats silence.
 * * @returns {SpeechSynthesisVoice[]}
 */
function rankedVoices(){
  const code = (langMeta().code || 'en-US').toLowerCase();
  const base = code.split('-')[0];
  const prof = speechProfile();
  const mine = (voices || []).filter(v => (v.lang || '').toLowerCase().replace('_', '-').indexOf(base) === 0);
  const ranked = mine
    .map(v => ({ v: v, score: voiceScore(v, prof, code) }))
    .filter(x => x.score >= 0)
    .sort((a, b) => b.score - a.score || String(a.v.name).localeCompare(String(b.v.name)))
    .map(x => x.v);
  if(ranked.length) return ranked;
  // Every voice hit the avoid list — a rough voice beats silence.
  return mine.slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

// Voices load asynchronously in some browsers — the 'voiceschanged'
// listener in wire() re-runs this once the list is populated.
/**
 * Re-read speechSynthesis voices and rebuild the voice picker options.
 * * Hides the picker entirely when no voice matches the reply language.
 * * Side effect: mutates #voiceField/#voicePick; called on voiceschanged.
 */
function refreshVoices(){
  if(!synth) return;
  voices = synth.getVoices() || [];
  const mine = rankedVoices();
  const select = $('#voicePick');
  if(!select) return;

  if(!mine.length){
    $('#voiceField').hidden = true;
    return;
  }
  $('#voiceField').hidden = false;
  const preferred = S.voiceURI && mine.some(v => v.voiceURI === S.voiceURI) ? S.voiceURI : '';
  select.innerHTML = '<option value="">' + esc(t('voice.best')) + '</option>' + mine.map(v => (
    '<option value="' + esc(v.voiceURI) + '"' + (v.voiceURI === preferred ? ' selected' : '') + '>' +
      esc(v.name) + ' · ' + esc(v.lang) + (v.localService ? '' : ' ' + esc(t('voice.network'))) +
    '</option>'
  )).join('');
}

/**
 * Voice to use for the next utterance: the saved pick when it actually
 * * speaks the reply language, else the top-ranked voice.
 * * @returns {SpeechSynthesisVoice|null}
 */
function pickVoice(){
  const mine = rankedVoices();
  // A saved voice only counts if it actually speaks the reply language —
  // otherwise a stale en-US pick would read Chinese text in English.
  if(S.voiceURI){
    const chosen = mine.find(v => v.voiceURI === S.voiceURI);
    if(chosen) return chosen;
  }
  return mine[0] || null;
}

/**
 * Show or hide the read-aloud player bar.
 * * @param {boolean} on
 * * Side effect: toggles #player visibility and body.hasPlayer class.
 */
function showPlayer(on){
  $('#player').hidden = !on;
  document.body.classList.toggle('hasPlayer', !!on);
}

/**
 * Repaint the player bar: title, state text, play/pause icon and aria-label.
 * * Side effect: mutates #player DOM.
 */
function updatePlayer(){
  const p = $('#player');
  if(!p) return;
  $('#pTitle').textContent = TTS.title || t('player.reading');
  if(!TTS.speaking && !TTS.paused){
    $('#pState').textContent = t('player.finished');
    $('#playIcon').innerHTML = '<path d="M8 5.5v13l11-6.5z"/>';
    $('#playPause').setAttribute('aria-label', t('player.playAria'));
    return;
  }
  if(TTS.paused){
    $('#pState').textContent = t('player.paused', { i: TTS.i + 1, n: TTS.queue.length });
    $('#playIcon').innerHTML = '<path d="M8 5.5v13l11-6.5z"/>';
    $('#playPause').setAttribute('aria-label', t('player.resumeAria'));
  } else {
    $('#pState').textContent = t('player.speakingPart', { i: Math.min(TTS.i + 1, TTS.queue.length), n: TTS.queue.length });
    $('#playIcon').innerHTML = '<rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/>';
    $('#playPause').setAttribute('aria-label', t('player.pauseAria'));
  }
  $('#rateBtn').textContent = (TTS.rate % 1 === 0 ? TTS.rate.toFixed(0) : String(TTS.rate)) + '×';
}

/**
 * Cancel speech and reset all TTS state. Bumps TTS.gen so stale
 * * onend/onerror callbacks from cancelled utterances bail out.
 * * Side effect: synth.cancel(), hides player.
 */
function stopSpeech(){
  if(!synth) return;
  TTS.gen += 1;
  TTS.queue = []; TTS.i = 0; TTS.speaking = false; TTS.paused = false;
  TTS.voice = null; TTS.pitch = 1;
  try { synth.cancel(); } catch(err) {}
  showPlayer(false);
}

/**
 * Speak markdown text aloud: normalize → chunk → queue utterances.
 * * @param {string} text - markdown reply
 * * @param {string} [title] - shown in the player bar
 * * Side effect: cancels any current speech, shows player, starts speakNext.
 */
function speak(text, title){
  if(!synth){ toast(t('tts.noSupport')); return; }
  const prof = speechProfile();
  const clean = speechText(text);
  const chunks = chunkForSpeech(clean, prof);
  if(!chunks.length){ toast(t('tts.nothing')); return; }

  try { synth.cancel(); } catch(err) {}
  TTS.gen += 1;
  TTS.queue = chunks; TTS.i = 0; TTS.speaking = true; TTS.paused = false;
  TTS.title = title || t('player.reading');
  TTS.rate = Number(S.rate) || 1;
  TTS.pitch = prof.pitch || 1;
  TTS.voice = pickVoice();
  TTS.langCode = langMeta().code;
  showPlayer(true);
  updatePlayer();
  speakNext();
}

/**
 * Speak the next queued chunk. Uses the utterance's own locale (not the
 * * generic language code — a mismatched locale mispronounces and can flip
 * * * voices). Auto-hides the player ~2.6s after the last chunk ends.
 * * Side effect: calls synth.speak(); mutates TTS.i/speaking/paused.
 */
function speakNext(){
  if(!TTS.speaking) return;
  const gen = TTS.gen;
  if(TTS.i >= TTS.queue.length){
    TTS.speaking = false;
    TTS.paused = false;
    updatePlayer();
    setTimeout(() => { if(!TTS.speaking && gen === TTS.gen) stopSpeech(); }, 2600);
    return;
  }
  const u = new SpeechSynthesisUtterance(TTS.queue[TTS.i]);
  // Speak the voice's own locale, not the generic language code: a mismatched
  // en-US utterance on an en-GB voice mispronounces and can flip voices.
  const v = TTS.voice || pickVoice();
  u.lang = (v && v.lang) ? v.lang : TTS.langCode;
  u.rate = TTS.rate;
  u.pitch = TTS.pitch;
  u.volume = 1;
  if(v) u.voice = v;
  u.onend = () => {
    if(gen !== TTS.gen || !TTS.speaking || TTS.paused) return;
    TTS.i += 1;
    updatePlayer();
    speakNext();
  };
  u.onerror = (e) => {
    if(gen !== TTS.gen) return;
    if(e && (e.error === 'interrupted' || e.error === 'canceled')) return;
    TTS.speaking = false;
    TTS.paused = false;
    updatePlayer();
    toast(t('tts.voiceStopped'));
  };
  try { synth.speak(u); } catch(err) { toast(t('tts.voiceFail')); }
}

/**
 * Toggle speech pause/resume. When nothing is playing but a result exists,
 * * starts speaking it (acts as "play" on an idle player).
 * * Side effect: synth.pause()/resume(), updates player UI.
 */
function togglePause(){
  if(!synth) return;
  if(!TTS.speaking && !TTS.paused){
    if(S.a.trim()) speak(S.a, S.title || t('tts.storyTitle'));
    return;
  }
  if(TTS.paused){
    TTS.paused = false;
    try { synth.resume(); } catch(err) {}
  } else {
    TTS.paused = true;
    try { synth.pause(); } catch(err) {}
  }
  updatePlayer();
}

/**
 * Cycle reading speed through [0.9, 1, 1.15, 1.3]. While speaking, restarts
 * * the remaining queue at the new rate (keeps paused state if it was paused).
 * * Side effect: mutates S.rate/TTS.rate, persists, repaints player.
 */
function cycleRate(){
  const rates = [0.9, 1, 1.15, 1.3];
  const i = rates.indexOf(Number(S.rate));
  S.rate = rates[(i + 1) % rates.length];
  S.rate = Number(S.rate);
  TTS.rate = S.rate;
  $('#voiceRate').value = String(S.rate);
  $('#rateBtn').textContent = (S.rate % 1 === 0 ? S.rate.toFixed(0) : String(S.rate)) + '×';
  save();
  if(TTS.speaking){
    // restart the current chunk at the new speed
    const remaining = TTS.queue.slice(TTS.i);
    const title = TTS.title;
    const wasPaused = TTS.paused;
    try { synth.cancel(); } catch(err) {}
    TTS.gen += 1;
    TTS.queue = remaining; TTS.i = 0; TTS.speaking = true; TTS.paused = false;
    TTS.title = title;
    if(!wasPaused) speakNext(); else { TTS.paused = true; try { synth.pause(); } catch(err) {} }
    updatePlayer();
  } else {
    updatePlayer();
  }
}

/* ------------------------------------------------------------------ *
 * Images
 * ------------------------------------------------------------------ */
/**
 * Load an image URL into an HTMLImageElement.
 * * @param {string} src - image URL or data URL
 * * @returns {Promise<HTMLImageElement>} resolves on load, rejects on error
 */
function loadImage(src){
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('bad image'));
    img.src = src;
  });
}

// Downscale to <=1280px JPEG q0.84 data URL — small enough for
// localStorage and for vision-API payload limits.
/**
 * Read an image File, downscale to ≤1280px on the longest side and return a
 * * JPEG data URL (q0.84, white background for transparency).
 * * @param {File|Blob} file - picked/captured image
 * * @returns {Promise<string>} data:image/jpeg;base64,… URL
 * * Side effect: creates and revokes an object URL.
 */
async function fileToDataUrl(file){
  const obj = URL.createObjectURL(file);
  try {
    const img = await loadImage(obj);
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    const max = 1280;
    const scale = Math.min(1, max / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.84);
  } finally {
    URL.revokeObjectURL(obj);
  }
}

/**
 * Accept a picked image file: convert to data URL, update state, persist.
 * * Non-image files are ignored; decode failures show a toast.
 * * @param {File} file
 * * Side effect: mutates S.photo, re-renders, saves.
 */
async function setPhotoFromFile(file){
  if(!file || !file.type || file.type.indexOf('image/') !== 0) return;
  try {
    S.photo = await fileToDataUrl(file);
    renderPhoto();
    save();
  } catch(err) {
    toast(t('toast.badImage'));
  }
}

/* ------------------------------------------------------------------ *
 * Toasts / lightbox
 * ------------------------------------------------------------------ */
let toastTimer = 0;
/**
 * Show a transient toast message; a new toast replaces any visible one.
 * * @param {string} msg
 * * Side effect: appends .toast to body, auto-removes after ~3.2s.
 */
function toast(msg){
  const old = $('.toast');
  if(old) old.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3200);
}
/**
 * Open the fullscreen photo lightbox.
 * * @param {string} url - image src (data URL); no-op when empty
 * * Side effect: unhides #lightbox.
 */
function openLightbox(url){
  if(!url) return;
  $('#lightboxImg').src = url;
  $('#lightbox').hidden = false;
}
/**
 * Close the photo lightbox and drop the image src.
 * * Side effect: hides #lightbox.
 */
function closeLightbox(){
  $('#lightbox').hidden = true;
  $('#lightboxImg').removeAttribute('src');
}

/* ------------------------------------------------------------------ *
 * Rendering
 * ------------------------------------------------------------------ */
/**
 * Apply S.theme to <html data-theme>, the theme-color meta and the toggle
 * * button's label. Side effect: DOM attributes only.
 */
function applyTheme(){
  document.documentElement.setAttribute('data-theme', S.theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if(meta) meta.setAttribute('content', S.theme === 'dark' ? '#121313' : '#f5f3ee');
  const tb = $('#themeBtn');
  tb.setAttribute('aria-label', t(S.theme === 'dark' ? 'theme.toLight' : 'theme.toDark'));
  tb.setAttribute('title', t(S.theme === 'dark' ? 'theme.toLight' : 'theme.toDark'));
}

/**
 * Update the header status pill / settings / connect buttons to reflect
 * * whether an AI endpoint is configured. Side effect: mutates header DOM.
 */
function renderHeader(){
  const configured = aiReady();
  $('#statusPill').hidden = !configured;
  $('#settingsBtn').hidden = !configured;
  $('#connectBtn').hidden = configured;
  $('#statusPill').classList.toggle('on', configured);
  $('#statusText').textContent = configured ? S.cfg.model : t('status.noEndpoint');
}

/**
 * Repaint all mode-dependent setup copy (titles, hints, chips, steps) from
 * * i18n keys under mode.<S.mode>.*. Side effect: mutates setup DOM.
 */
function renderMode(){
  const mode = S.mode;
  $$('.seg [data-mode]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
  $('#introTitle').textContent = t(mk('title'));
  $('#introText').textContent = t(mk('intro'));
  $('#shotTitle').textContent = t(mk('shotTitle'));
  $('#shotHint').textContent = t(mk('shotHint'));
  $('#runBtn').textContent = t(mk('run'));
  $('#hintLabel').innerHTML = esc(t(mk('hintLabel'))) + ' <span>' + esc(t('field.optional')) + '</span>';
  $('#hint').placeholder = t(mk('hintPlaceholder'));
  $('#askInput').placeholder = t(mk('askPlaceholder'));
  $('#tabA').textContent = t(mk('tabA'));
  $('#legendA').textContent = t(mk('legend'));
  const s2 = t(mk('step2')) || [];
  const s3 = t(mk('step3')) || [];
  $('#step2Title').textContent = s2[0] || '';
  $('#step2Text').textContent = s2[1] || '';
  $('#step3Title').textContent = s3[0] || '';
  $('#step3Text').textContent = s3[1] || '';
  renderAskChips();
}

/**
 * Show the empty-state or the captured photo preview.
 * * Side effect: mutates #shotEmpty/#shotFull/#shotImg.
 */
function renderPhoto(){
  const has = !!S.photo;
  $('#shotEmpty').hidden = has;
  $('#shotFull').hidden = !has;
  if(has) $('#shotImg').src = S.photo;
}

/**
 * Repaint the location row: coordinates + accuracy, or the "not shared"
 * * state; also swaps the geo button label. Side effect: mutates geo DOM.
 */
function renderGeo(){
  const state = $('#geoState');
  if(S.geo){
    const acc = S.geo.acc ? t('geo.acc', { n: Math.round(S.geo.acc) }) : '';
    state.textContent = t('geo.coords', { lat: S.geo.lat.toFixed(4), lon: S.geo.lon.toFixed(4) }) + acc;
    state.classList.add('on');
    $('#geoBtn').lastChild.textContent = ' ' + t('geo.remove');
  } else {
    state.textContent = t('geo.state');
    state.classList.remove('on');
    $('#geoBtn').lastChild.textContent = ' ' + t('geo.btn');
  }
}

/**
 * Repaint the whole setup view from state (header, mode copy, photo, geo,
 * * voice picker, hint value, autoSpeak, rate). Side effect: DOM.
 */
function renderSetup(){
  renderHeader();
  renderMode();
  renderPhoto();
  renderGeo();
  refreshVoices();
  $('#hint').value = S.hint;
  $('#autoSpeak').checked = !!S.autoSpeak;
  $('#voiceRate').value = String(S.rate);
}

/**
 * Rebuild the follow-up suggestion chips for the current mode.
 * * Side effect: replaces #askChips innerHTML.
 */
function renderAskChips(){
  const chips = t(mk('chips')) || [];
  $('#askChips').innerHTML = chips.map(c => '<button type="button" class="chip" data-ask="' + esc(c) + '">' + esc(c) + '</button>').join('');
}

const thinkingHtml = '<div class="thinking" role="status"><span>' + esc(t('chat.thinking')) + '</span><i aria-hidden="true"></i><i aria-hidden="true"></i><i aria-hidden="true"></i></div>';

/**
 * Drop a leading "# Title" line so the result body does not duplicate the
 * * header title. Side effect: none.
 * * @param {string} t - raw model reply
 * * @returns {string} body text without the title heading
 */
function stripHeading(t){
  return String(t || '').replace(/^\s*#{1,2}\s+[^\n]*\n+/, '');
}

/**
 * Repaint the primary result pane: markdown body or the "thinking" shimmer
 * * while streaming; toggles listen/copy buttons. Side effect: mutates DOM.
 */
function paintBodyA(){
  const el = $('#bodyA');
  const text = stripHeading(S.a);
  el.innerHTML = text.trim() ? mdToHtml(text) : (S.busy === 'a' ? thinkingHtml : '');
  $('#listenBtn').hidden = !text.trim();
  $('#copyA').hidden = !text.trim();
}

const speakerSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4h3l4 3.5v-11L7 10z"/><path d="M15.5 9.2a3.6 3.6 0 0 1 0 5.6M18 7a7 7 0 0 1 0 10"/></svg>';

/**
 * Repaint the ask log: user bubbles plain-escaped, bot replies as markdown,
 * * with a per-answer speak button and a thinking shimmer on the in-flight
 * * * last bot message. Disables the ask input while busy. Side effect: DOM.
 */
function renderAsk(){
  const log = $('#askLog');
  log.innerHTML = S.ask.map((m, i) => {
    if(m.role === 'user') return '<div class="msg user">' + esc(m.text).replace(/\n/g, '<br>') + '</div>';
    const body = m.text.trim() ? mdToHtml(m.text) : (S.busy === 'ask' && i === S.ask.length - 1 ? thinkingHtml : '');
    return '<div class="msg bot"><div class="msgTop">' +
      (m.text.trim() ? '<button class="spk" type="button" data-speak-ask="' + i + '" aria-label="' + esc(t('ask.listenAria')) + '">' + speakerSvg + '</button>' : '') +
      '</div><div class="md">' + body + '</div></div>';
  }).join('');
  $('#askSend').disabled = !!S.busy;
  $('#askInput').disabled = !!S.busy;
}

/**
 * Show or hide the error bar with S.error. Side effect: mutates #errBar DOM.
 */
function renderError(){
  if(!S.error){ $('#errBar').hidden = true; return; }
  $('#errMsg').textContent = S.error;
  $('#errBar').hidden = false;
}

/**
 * Repaint the whole result view: thumbnail, title, meta line, tab selection
 * * and both panes (answer + ask log + error). Side effect: mutates DOM.
 */
function renderResult(){
  $('#resThumb').src = S.photo || '';
  $('#resTitle').textContent = S.title || t(S.mode === 'identify' ? 'res.fallback.identify' : 'res.fallback.translate');
  const bits = [];
  bits.push(langMeta().name);
  if(S.hint.trim()) bits.push(S.hint.trim().slice(0, 40));
  if(S.geo) bits.push(t('res.located'));
  $('#resMeta').textContent = bits.join(' · ');
  $('#tabA').textContent = t(mk('tabA'));
  $('#tabAsk').textContent = t('tab.ask');
  $$('#tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === S.tab)));
  $('#paneA').hidden = S.tab !== 'a';
  $('#paneAsk').hidden = S.tab !== 'ask';
  paintBodyA();
  renderAsk();
  renderError();
}

let paintRaf = 0;
/**
 * Coalesce streaming updates into one repaint per animation frame so the
 * * DOM is not rebuilt on every SSE delta.
 */
function schedulePaint(){
  if(paintRaf) return;
  paintRaf = requestAnimationFrame(() => {
    paintRaf = 0;
    if(S.busy === 'a') paintBodyA();
    else if(S.busy === 'ask') renderAsk();
  });
}

/**
 * Switch between the Story/Translation pane and the Ask pane.
 * * The Ask tab is locked until a first answer exists. Smooth-scrolls top.
 * * @param {string} tab - 'a' | 'ask'
 * * Side effect: mutates S.tab, pane visibility, scrolls, focuses input.
 */
function setTab(tab){
  if(tab === 'ask' && !S.a.trim()) return;
  S.tab = tab;
  $$('#tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  $('#paneA').hidden = tab !== 'a';
  $('#paneAsk').hidden = tab !== 'ask';
  if(tab === 'ask') setTimeout(() => $('#askInput').focus(), 40);
  window.scrollTo({ top:0, behavior:'smooth' });
}

/**
 * Toggle between the setup and result views; leaving result re-renders setup.
 * * @param {string} which - 'setup' | 'result'
 * * Side effect: unhides one view, scrolls top.
 */
function showView(which){
  const result = which === 'result';
  $('#setupView').hidden = result;
  $('#resultView').hidden = !result;
  if(!result) renderSetup();
  window.scrollTo({ top:0 });
}

/* ------------------------------------------------------------------ *
 * Runs
 * ------------------------------------------------------------------ */
// Models prepend "# Title" per the prompt contract — lift it into the
// result header instead of showing it as part of the body.
/**
 * Split a raw model reply into { title, body }: prefers a leading markdown
 * * "# Title" heading (the prompt contract); falls back to a short plain
 * * * first line; otherwise the whole text is the body.
 * * @param {string} raw - full model reply
 * * @returns {{title:string, body:string}}
 */
function splitTitle(raw){
  const text = String(raw || '').replace(/\r/g, '').trim();
  const m = text.match(/^#{1,2}\s+([^\n]+)\n+/);
  if(m) return { title:m[1].replace(/[*_`#]/g, '').trim(), body:text.slice(m[0].length).trim() };
  const first = text.split('\n')[0];
  if(first && first.length <= 80 && !/^[-*#>]/.test(first) && !/\*\*/.test(first)){
    return { title:first.trim(), body:text.split('\n').slice(1).join('\n').trim() };
  }
  return { title:'', body:text };
}

/**
 * Run the primary identify/translate request: validates inputs, streams the
 * * reply into S.a with per-frame repaints, then stores title/body, persists
 * * * and auto-speaks when enabled. Failures land in S.error + error bar.
 * * Side effect: mutates S heavily, shows result view, may start speech.
 */
async function run(){
  if(S.busy) return;
  if(!S.photo){ toast(t('toast.addPhoto')); return; }
  if(!aiReady()){ openSettings(); toast(t('toast.needEndpoint')); return; }

  stopSpeech();
  S.a = ''; S.title = ''; S.ask = []; S.error = ''; S.errorAt = ''; S.tab = 'a';
  showView('result');
  renderResult();

  S.busy = 'a';
  const ctrl = new AbortController();
  S.abort = ctrl;

  try {
    const raw = await chat(primaryMessages(), {
      maxTokens: S.mode === 'identify' ? 1000 : 1150,
      signal: ctrl.signal,
      onDelta: txt => { S.a = txt; schedulePaint(); }
    });
    const split = splitTitle(raw);
    S.title = split.title || t(S.mode === 'identify' ? 'res.fallback.identify' : 'res.fallback.translate');
    S.a = split.body;
    S.errorAt = '';
    S.busy = '';
    S.abort = null;
    save();
    renderResult();
    if(S.autoSpeak) speak(S.a, S.title);
  } catch(err) {
    S.busy = '';
    S.abort = null;
    S.error = describeFetchError(err);
    S.errorAt = 'a';
    S.title = S.title || t(S.mode === 'identify' ? 'res.fallback.identify' : 'res.fallback.translate');
    save();
    renderResult();
  }
}

/**
 * Ask a follow-up question: appends user + empty bot turns, streams the
 * * answer into the last bot message, persists and auto-speaks the answer.
 * * On failure the empty bot turn is popped so retry can regenerate it.
 * * @param {string} text - question
 * * Side effect: mutates S.ask/S.busy/S.error, re-renders ask log.
 */
async function ask(text){
  const q = String(text || '').trim();
  if(!q || S.busy) return;
  if(!S.a.trim()){ toast(t('toast.askFirst')); return; }

  stopSpeech();
  S.ask.push({ role:'user', text:q });
  S.ask.push({ role:'bot', text:'' });
  S.busy = 'ask';
  S.error = '';
  S.errorAt = '';
  const ctrl = new AbortController();
  S.abort = ctrl;
  $('#askInput').value = '';
  renderAsk();
  renderError();

  try {
    await chat(askMessages(), {
      maxTokens: 600,
      signal: ctrl.signal,
      onDelta: txt => {
        const last = S.ask[S.ask.length - 1];
        if(last && last.role === 'bot') last.text = txt;
        schedulePaint();
      }
    });
    S.busy = '';
    S.abort = null;
    S.errorAt = '';
    save();
    renderAsk();
    const last = S.ask[S.ask.length - 1];
    if(S.autoSpeak && last && last.role === 'bot') speak(last.text, t('tts.answerTitle'));
  } catch(err) {
    S.busy = '';
    S.abort = null;
    const last = S.ask[S.ask.length - 1];
    if(last && last.role === 'bot' && !last.text.trim()) S.ask.pop();
    S.error = describeFetchError(err);
    S.errorAt = 'ask';
    renderAsk();
    renderError();
  }
}

// Re-run the last user question after trimming trailing bot/empty entries
// so the regenerated answer replaces the failed one in place.
/**
 * Re-run the last user question after trimming trailing bot/empty entries so
 * * the regenerated answer replaces the failed one in place.
 * * @returns {boolean} true when a retry was started
 */
function retryAsk(){
  const lastUser = S.ask.slice().reverse().find(m => m.role === 'user');
  if(!lastUser) return false;
  while(S.ask.length && S.ask[S.ask.length - 1].role !== 'user') S.ask.pop();
  if(S.ask.length) S.ask.pop();
  S.error = '';
  S.errorAt = '';
  if(S.tab !== 'ask') setTab('ask');
  ask(lastUser.text);
  return true;
}

/**
 * Retry whatever failed last: the ask turn when errorAt is 'ask', else the
 * * primary run. No-op while busy.
 * * Side effect: delegates to retryAsk()/run().
 */
function retry(){
  if(S.busy) return;
  if(S.errorAt === 'ask' && retryAsk()) return;
  if(S.errorAt === 'a' || !S.a.trim()) run();
}

/**
 * Reset to a blank scan: clears answer, photo, chat and errors, persists,
 * * and returns to the setup view. Side effect: mutates S, DOM, storage.
 */
function newScan(){
  stopSpeech();
  S.a = ''; S.title = ''; S.ask = []; S.error = ''; S.errorAt = ''; S.photo = '';
  S.tab = 'a';
  save();
  renderSetup();
  showView('setup');
}

/* ------------------------------------------------------------------ *
 * Settings
 * ------------------------------------------------------------------ */
/**
 * Populate the settings sheet from S.cfg and show it.
 * * Side effect: fills form fields, unhides #settingsSheet, focuses URL.
 */
function openSettings(){
  $('#cfgUrl').value = S.cfg.baseUrl || '';
  $('#cfgKey').value = S.cfg.apiKey || '';
  $('#cfgModel').value = S.cfg.model || '';
  $('#cfgTemp').value = S.cfg.temperature == null ? 0.4 : S.cfg.temperature;
  $('#cfgTempVal').textContent = Number($('#cfgTemp').value).toFixed(2);
  $('#cfgVision').checked = !!S.cfg.vision;
  $('#cfgKey').type = 'password';
  $('#toggleKey').textContent = t('settings.show');
  $('#modelChips').hidden = true;
  $('#modelChips').innerHTML = '';
  setTest('');
  updateResolved();
  $('#settingsSheet').hidden = false;
  setTimeout(() => $('#cfgUrl').focus(), 60);
}
/** Hide the settings sheet. Side effect: #settingsSheet.hidden = true. */
function closeSettings(){ $('#settingsSheet').hidden = true; }

/**
 * Show the resolved chat-completions URL for the URL field currently typed.
 * * Side effect: mutates #cfgResolved text.
 */
function updateResolved(){
  const raw = $('#cfgUrl').value.trim();
  $('#cfgResolved').textContent = raw ? resolveEndpoint(raw) : t('settings.dash');
}
/**
 * Read the settings form into a cfg object. Bare hostnames are upgraded to
 * * https:// so users can paste "host/v1" directly.
 * * @returns {object} { baseUrl, apiKey, model, temperature, vision }
 */
function readSettingsForm(){
  let url = $('#cfgUrl').value.trim();
  // Bare hostnames get https:// so users can paste "host/v1" directly.
  if(url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
  return {
    baseUrl: url.replace(/\/+$/, ''),
    apiKey: $('#cfgKey').value.trim(),
    model: $('#cfgModel').value.trim(),
    temperature: Number($('#cfgTemp').value),
    vision: $('#cfgVision').checked
  };
}
/**
 * Show a status line in the settings test area.
 * * @param {string} msg - message text
 * * @param {string} [kind] - 'ok' | 'bad' | '' for neutral styling
 * * Side effect: mutates #testResult.
 */
function setTest(msg, kind){
  const el = $('#testResult');
  el.textContent = msg;
  el.className = 'testResult' + (kind ? ' ' + kind : '');
}
/**
 * Test the configured endpoint with a one-word prompt (non-streaming).
 * * Side effect: updates #testResult with ok/bad status.
 */
async function testConnection(){
  const cfg = readSettingsForm();
  if(!cfg.baseUrl || !cfg.model){ setTest(t('test.needBoth'), 'bad'); return; }
  setTest(t('test.testing', { model: cfg.model }));
  try {
    const out = await chat([{ role:'user', content:'Reply with exactly one word: ready' }], { stream:false, cfg, maxTokens:12 });
    setTest(t('test.connected', { reply: String(out).trim().slice(0, 40) }), 'ok');
  } catch(err) {
    setTest(describeFetchError(err), 'bad');
  }
}
/**
 * Fetch the endpoint's /models list and render the first 120 ids as
 * * clickable chips that fill the model field. Side effect: mutates
 * * #modelChips and #testResult.
 */
async function fetchModels(){
  const cfg = readSettingsForm();
  if(!cfg.baseUrl){ setTest(t('test.needUrl'), 'bad'); return; }
  const url = resolveEndpoint(cfg.baseUrl).replace(/\/chat\/completions$/i, '') + '/models';
  setTest(t('test.listing'));
  try {
    const res = await fetch(url, { headers: authHeaders(cfg) });
    if(!res.ok){ setTest(t('test.listFail', { status: res.status }), 'bad'); return; }
    const data = await res.json();
    const list = ((data && (data.data || data.models)) || [])
      .map(m => (m && (m.id || m.name)) || '')
      .filter(Boolean)
      .slice(0, 120);
    if(!list.length){ setTest(t('test.noModels'), 'bad'); return; }
    const box = $('#modelChips');
    box.hidden = false;
    box.innerHTML = list.map(id => '<button type="button" data-model="' + esc(id) + '">' + esc(id) + '</button>').join('');
    setTest(t('test.modelsFound', { n: list.length }), 'ok');
  } catch(err) {
    setTest(describeFetchError(err), 'bad');
  }
}

/* ------------------------------------------------------------------ *
 * Location
 * ------------------------------------------------------------------ */
/**
 * Toggle geolocation: removes stored coords, or requests them once via
 * * navigator.geolocation and stores { lat, lon, acc }. Coords persist so
 * * follow-up questions keep place context after reload.
 * * Side effect: mutates S.geo, re-renders, saves, toasts.
 */
function toggleGeo(){
  if(S.geo){
    S.geo = null;
    renderGeo();
    save();
    toast(t('toast.locRemoved'));
    return;
  }
  if(!navigator.geolocation){ toast(t('toast.noGeo')); return; }
  $('#geoState').textContent = t('geo.asking');
  navigator.geolocation.getCurrentPosition(
    pos => {
      S.geo = { lat:pos.coords.latitude, lon:pos.coords.longitude, acc:pos.coords.accuracy || 0 };
      renderGeo();
      save();
      toast(t('toast.locAdded'));
    },
    err => {
      renderGeo();
      const msg = err && err.code === 1 ? t('toast.geoDenied')
        : err && err.code === 2 ? t('toast.geoUnavailable')
        : t('toast.geoFail');
      toast(msg);
    },
    { enableHighAccuracy:false, timeout:10000, maximumAge:120000 }
  );
}

/* ------------------------------------------------------------------ *
 * Wiring
 * ------------------------------------------------------------------ */
/**
 * Auto-grow a textarea up to 130px to fit its content.
 * * @param {HTMLTextAreaElement} el
 */
function grow(el){
  el.style.height = 'auto';
  el.style.height = Math.min(130, el.scrollHeight) + 'px';
}

/**
 * Attach every event listener: mode segmented control, photo pickers,
 * * result tabs, ask form, player controls, settings sheet, theme, Escape
 * * key, voiceschanged. Runs once at boot. Side effect: DOM listeners.
 */
function wire(){
  $('#setupView').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if(b && b.dataset.mode !== S.mode){
      stopSpeech();
      S.mode = b.dataset.mode;
      S.photo = '';
      S.a = ''; S.title = ''; S.ask = []; S.error = ''; S.errorAt = '';
      save();
      renderSetup();
    }
  });

  $('#hint').addEventListener('input', (e) => { S.hint = e.target.value; save(); });
  $('#voiceRate').addEventListener('change', (e) => {
    S.rate = Number(e.target.value);
    TTS.rate = S.rate;
    setRateLabel();
    save();
  });
  $('#voicePick').addEventListener('change', (e) => { S.voiceURI = e.target.value; save(); });
  $('#autoSpeak').addEventListener('change', (e) => { S.autoSpeak = e.target.checked; save(); });
  $('#geoBtn').addEventListener('click', toggleGeo);

  if(matchMedia('(hover:hover) and (pointer:fine)').matches) $('#snapBtn').hidden = true;
  $('#snapBtn').addEventListener('click', () => $('#camInput').click());
  $('#pickBtn').addEventListener('click', () => $('#fileInput').click());
  $('#retakeBtn').addEventListener('click', () => $('#fileInput').click());
  $('#removeShot').addEventListener('click', () => { S.photo = ''; renderPhoto(); save(); });
  ['fileInput', 'camInput'].forEach(id => {
    $('#' + id).addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      for(const f of files){ await setPhotoFromFile(f); break; }
    });
  });
  $('#shotImg').addEventListener('click', () => openLightbox(S.photo));
  $('#resThumb').addEventListener('click', () => openLightbox(S.photo));
  $('#lightboxClose').addEventListener('click', closeLightbox);
  $('#lightbox').addEventListener('click', (e) => { if(e.target.id === 'lightbox') closeLightbox(); });

  $('#runBtn').addEventListener('click', run);
  $('#newBtn').addEventListener('click', newScan);
  $('#brandHome').addEventListener('click', () => showView('setup'));
  $('#retryBtn').addEventListener('click', retry);

  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if(b) setTab(b.dataset.tab);
  });

  $('#listenBtn').addEventListener('click', () => {
    if(!S.a.trim()){ toast(t('tts.nothing')); return; }
    if(TTS.speaking || TTS.paused){ stopSpeech(); return; }
    speak(S.a, S.title);
  });
  $('#copyA').addEventListener('click', () => copyText(S.a));

  $('#askChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ask]');
    if(b) ask(b.dataset.ask);
  });
  $('#askLog').addEventListener('click', (e) => {
    const b = e.target.closest('[data-speak-ask]');
    if(!b) return;
    const m = S.ask[Number(b.dataset.speakAsk)];
    if(m && m.text.trim()) speak(m.text, t('tts.answerTitle'));
  });
  $('#askForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#askInput');
    const txt = input.value;
    input.value = '';
    grow(input);
    ask(txt);
  });
  const askInput = $('#askInput');
  askInput.addEventListener('input', () => grow(askInput));
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  askInput.addEventListener('keydown', (e) => {
    // isComposing skips Enter presses that belong to an IME composition.
    if(e.key === 'Enter' && !e.shiftKey && !e.isComposing && !coarse){
      e.preventDefault();
      $('#askForm').requestSubmit();
    }
  });

  /* player */
  $('#playPause').addEventListener('click', togglePause);
  $('#stopBtn').addEventListener('click', stopSpeech);
  $('#rateBtn').addEventListener('click', cycleRate);

  /* header + settings */
  $('#themeBtn').addEventListener('click', () => {
    S.theme = S.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    save();
  });
  $('#connectBtn').addEventListener('click', openSettings);
  $('#statusPill').addEventListener('click', openSettings);
  $('#settingsBtn').addEventListener('click', openSettings);
  $$('[data-close-settings]').forEach(el => el.addEventListener('click', closeSettings));

  $('#toggleKey').addEventListener('click', () => {
    const k = $('#cfgKey');
    const show = k.type === 'password';
    k.type = show ? 'text' : 'password';
    $('#toggleKey').textContent = show ? t('settings.hide') : t('settings.show');
  });
  $('#cfgUrl').addEventListener('input', updateResolved);
  $('#cfgTemp').addEventListener('input', (e) => { $('#cfgTempVal').textContent = Number(e.target.value).toFixed(2); });
  $('#fetchModels').addEventListener('click', fetchModels);
  $('#testConn').addEventListener('click', testConnection);
  $('#modelChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-model]');
    if(!b) return;
    $('#cfgModel').value = b.dataset.model;
    setTest(t('test.modelSet', { model: b.dataset.model }), 'ok');
  });
  $('#settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    S.cfg = readSettingsForm();
    save();
    renderHeader();
    closeSettings();
    toast(t('toast.saved'));
  });

  document.addEventListener('keydown', (e) => {
    if(e.key === 'Escape'){
      if(!$('#lightbox').hidden) closeLightbox();
      else if(!$('#settingsSheet').hidden) closeSettings();
      else if(TTS.speaking || TTS.paused) stopSpeech();
    }
  });

  window.addEventListener('beforeunload', () => { if(synth) { try { synth.cancel(); } catch(err) {} } });
  if(synth) synth.addEventListener('voiceschanged', refreshVoices);
}

/**
 * Paint the current rate (e.g. "1.15×") onto the player rate button.
 * * Side effect: mutates #rateBtn text.
 */
function setRateLabel(){
  $('#rateBtn').textContent = (S.rate % 1 === 0 ? S.rate.toFixed(0) : String(S.rate)) + '×';
}

/**
 * Copy text to the clipboard with a success/failure toast.
 * * @param {string} text
 */
function copyText(text){
  const txt = String(text || '').trim();
  if(!txt){ toast(t('tts.nothing')); return; }
  navigator.clipboard.writeText(txt).then(
    () => toast(t('toast.copied')),
    () => toast(t('toast.copyFail'))
  );
}

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */
load();
applyTheme();
wire();
renderSetup();
refreshVoices();
setRateLabel();

if(S.photo && S.a.trim()){
  renderResult();
  showView('result');
} else {
  showView('setup');
}

/* ---------- Language selector ---------- */
// Custom dropdown: the button face swaps to a short code on small screens
// via CSS, while the menu always lists full names. Each language is a
// separate HTML file, so picking one navigates to it.
const langSelect = document.getElementById('langSelect');
if (langSelect) {
  const langBtn = langSelect.querySelector('.lang-btn');
  const langMenu = langSelect.querySelector('.lang-menu');
  const langItems = [...langMenu.querySelectorAll('li')];
  const langFull = langBtn.querySelector('.lang-full');
  const langCode = langBtn.querySelector('.lang-code');
  const curLang = document.documentElement.dataset.lang || 'en';
  /**
   * Highlight the menu item matching the current page's file and mirror its
   * * name/code onto the button face. Side effect: DOM.
   */
  const markLang = () => {
    langItems.forEach(li => {
      const on = li.dataset.lang === curLang;
      li.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) { langFull.textContent = li.dataset.full; langCode.textContent = li.dataset.code; }
    });
  };
  /** Close the language menu and reset aria-expanded. Side effect: DOM. */
  const closeLang = () => { langMenu.hidden = true; langBtn.setAttribute('aria-expanded', 'false'); };
  markLang();
  langBtn.addEventListener('click', e => {
    e.stopPropagation();
    const open = langMenu.hidden;
    langMenu.hidden = !open;
    langBtn.setAttribute('aria-expanded', String(open));
  });
  langItems.forEach(li => li.addEventListener('click', () => { location.href = li.dataset.value; }));
  document.addEventListener('click', e => { if (!langSelect.contains(e.target)) closeLang(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeLang(); });
}

/* ---------- Share ---------- */
// navigator.share where available (mobile share sheet); otherwise copy
// the URL and confirm with a toast.
/**
 * Share the page: navigator.share where available, else copy the URL and
 * * confirm with a toast. User-cancelled shares are ignored silently.
 */
async function sharePage(){
  const data = { title: document.title, url: location.href };
  try {
    if (navigator.share) { await navigator.share(data); }
    else {
      await navigator.clipboard.writeText(location.href);
      toast(t('nav.copied'));
    }
  } catch (e) {}
}
const shareBtn = document.getElementById('shareBtn');
if (shareBtn) shareBtn.addEventListener('click', sharePage);
const footShare = document.getElementById('footShare');
if (footShare) footShare.addEventListener('click', sharePage);

/* ---------- Contact dialog ---------- */
const contactSheet = document.getElementById('contactSheet');
const contactForm = document.getElementById('contactForm');
const contactStatus = document.getElementById('contactStatus');
const cfSend = document.getElementById('cfSend');

/** Hide the contact sheet. Side effect: #contactSheet.hidden = true. */
function closeContact(){ if (contactSheet) contactSheet.hidden = true; }
document.querySelectorAll('[data-contact-open]').forEach(btn => btn.addEventListener('click', () => {
  if (!contactSheet) return;
  contactStatus.hidden = true; contactStatus.textContent = '';
  contactStatus.className = 'cStatus';
  contactSheet.hidden = false;
  const n = document.getElementById('cfName'); if (n) n.focus();
}));
document.querySelectorAll('[data-close-contact]').forEach(el => el.addEventListener('click', closeContact));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && contactSheet && !contactSheet.hidden) closeContact(); });

if (contactForm) contactForm.addEventListener('submit', async ev => {
  ev.preventDefault();
  if (cfSend.disabled) return;
  /**
   * Render a validation/server message into the contact status line.
   * * @param {string} msg
   * * @param {boolean} ok - true for success styling, false for error
   * * Side effect: mutates #contactStatus.
   */
  const status = (msg, ok) => {
    contactStatus.hidden = false;
    contactStatus.textContent = msg;
    contactStatus.className = 'cStatus ' + (ok ? 'ok' : 'err');
  };
  const name = document.getElementById('cfName').value.trim();
  const email = document.getElementById('cfEmail').value.trim();
  const message = document.getElementById('cfMessage').value.trim();
  if (!name) { status(t('contact.errName'), false); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status(t('contact.errEmail'), false); return; }
  if (message.length < 10) { status(t('contact.errMessage'), false); return; }
  cfSend.disabled = true;
  const sendLabel = cfSend.querySelector('span');
  const oldLabel = sendLabel ? sendLabel.textContent : '';
  if (sendLabel) sendLabel.textContent = t('contact.sending');
  try {
    const body = new URLSearchParams({
      name, email, message,
      // Honeypot: bots fill hidden fields, humans never see this input.
      website: document.querySelector('#contactForm [name="website"]').value || ''
    });
    const res = await fetch('https://jctansg.alwaysdata.net/contact/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      contactForm.reset();
      status(t('contact.success'), true);
      setTimeout(closeContact, 2200);
    } else {
      status(t('contact.error'), false);
    }
  } catch (e) {
    status(t('contact.error'), false);
  } finally {
    cfSend.disabled = false;
    if (sendLabel) sendLabel.textContent = oldLabel;
  }
});


})();
