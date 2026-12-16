'use strict';
// Wake-word detection: always-on local listening for "Madara".
//
//   const ww = createWakeWord({ keywords: ['Madara'], onKeyword, log, createSpotter });
//   if (ww.available()) { ww.start(); }
//   ww.push(int16Pcm);   // 16 kHz mono Int16, as the mic produces it
//
// DI-friendly: `createSpotter(config)` is injected so tests can fake the
// sherpa-onnx KeywordSpotter. The default builds a real spotter when a model
// and a keywords file exist on disk (provisioned by scripts/setup-wake-word.js
// under vendor/wake-word); otherwise available() is false and nothing is
// started, so a machine without the model never tries to listen.
//
// The spotter keeps one stream. push() feeds it chunks; when the keyword fires
// onKeyword() is called once and the stream resets. The caller (the host)
// moves through idle -> listening -> hearing -> speaking and calls reset()
// when it wants to listen again.
//
// States (the host owns them, wake-word only reports detections):
//   idle     - wake word off or not listening
//   listening- mic open, feeding the spotter
//   hearing  - keyword heard; the host acknowledges and captures a command
//   speaking - Madara is talking back; the mic is muted

const path = require('path');
const fs = require('fs');

const SAMPLE_RATE = 16000;
const KEYWORD_FILE = 'keywords.txt';
const MODEL_DIR_NAME = 'wake-word-model';
const ROOT_CANDIDATES = (() => {
  const roots = [];
  if (process.resourcesPath) roots.push(path.join(process.resourcesPath, 'wake-word'));
  roots.push(path.join(__dirname, '..', '..', 'vendor', 'wake-word'));
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    roots.push(path.join(process.env.LOCALAPPDATA, 'Madara', 'wake-word'));
  }
  return roots;
})();

// The fp32 model files shipped in the GigaSpeech archive (int8 variants sit
// beside them). encoder/decoder/joiner are passed to the spotter separately.
const MODEL_FILES = {
  encoder: 'encoder-epoch-12-avg-2-chunk-16-left-64.onnx',
  decoder: 'decoder-epoch-12-avg-2-chunk-16-left-64.onnx',
  joiner: 'joiner-epoch-12-avg-2-chunk-16-left-64.onnx',
  tokens: 'tokens.txt',
};

// Greedy longest-match segmentation of a keyword into model tokens, mirroring
// the model's SentencePiece/BPE tokenization (verified against its bpe.model).
function segmentKeyword(text, tokens) {
  // SentencePiece converts a leading space to its ▁ word-boundary marker.
  text = String(text).replace(/^ /, '▁');
  const pieces = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    let best = '';
    for (let j = i + 1; j <= n; j++) {
      const cand = text.slice(i, j);
      if (tokens.has(cand) && cand.length > best.length) best = cand;
    }
    if (!best) best = text[i];
    pieces.push(best);
    i += best.length;
  }
  return pieces;
}

// Reads tokens.txt into a token -> id map.
function loadTokens(tokensPath) {
  const tokens = new Map();
  for (const line of fs.readFileSync(tokensPath, 'utf8').split(/\r?\n/)) {
    const m = /^(.*?)\s+(\d+)$/.exec(line);
    if (m) tokens.set(m[1], Number(m[2]));
  }
  return tokens;
}

// UNK token id in sherpa-onnx token files.
const UNK_ID = 2;

// A keyword file maps each spoken keyword to a score using SentencePiece
// tokenization, e.g. "Madara" -> "▁MA D AR A :1.0 #0.25".
function writeKeywordsFile(dir, keyword) {
  fs.mkdirSync(dir, { recursive: true });
  const tokensPath = path.join(dir, MODEL_FILES.tokens);
  let content;
  try {
    const tokens = loadTokens(tokensPath);
    const pieces = segmentKeyword('▁' + String(keyword || 'Madara').toUpperCase(), tokens);
    for (const p of pieces) {
      const id = tokens.get(p);
      if (id === undefined || id === UNK_ID) throw new Error('UNK or missing token piece: ' + JSON.stringify(p));
    }
    // Sherpa-ONNX requires keyword boosting scores to start with a colon and
    // trigger thresholds with a hash; the score and threshold are metadata,
    // not tokens. See https://k2-fsa.github.io/sherpa/onnx/kws/index.html
    content = pieces.join(' ') + ' :1.0 #0.25\n';
  } catch (_) {
    // Fall back to a plain keyword line if tokenization cannot run.
    content = String(keyword || 'Madara') + ' :1.0 #0.25\n';
  }
  fs.writeFileSync(path.join(dir, KEYWORD_FILE), content, 'utf8');
  return path.join(dir, KEYWORD_FILE);
}

function modelLocations() {
  // vendor/wake-word/<dir>/ is provisioned by setup-wake-word.
  for (const root of ROOT_CANDIDATES) {
    for (const sub of ['', 'wake-word-model', 'model']) {
      const dir = path.join(root, sub);
      const located = {};
      let ok = true;
      for (const [key, name] of Object.entries(MODEL_FILES)) {
        const f = path.join(dir, name);
        if (!fs.existsSync(f)) { ok = false; break; }
        located[key] = f;
      }
      if (ok) return { dir, ...located };
    }
  }
  return null;
}

// The pinned sherpa-onnx English keyword-spotting model (zipformer, GigaSpeech
// 3.3M, 2024-01-01). Downloaded once by scripts/setup-wake-word.js; the archive
// is checked by SHA-256.
const KWS_MODEL = {
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2',
  sha256: 'f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a',
  folder: 'sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01',
};

function defaultCreateSpotter(config) {
  let KeywordSpotter;
  try { KeywordSpotter = require('sherpa-onnx-node').KeywordSpotter; } catch (_) { return null; }
  const located = modelLocations();
  if (!located || !located.encoder || !located.decoder || !located.joiner || !located.tokens) return null;
  const keywordsFile = config.keywordsFile || path.join(path.dirname(located.tokens), KEYWORD_FILE);
  try {
    const spotter = new KeywordSpotter({
      featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
      modelConfig: {
        transducer: { encoder: located.encoder, decoder: located.decoder, joiner: located.joiner },
        tokens: located.tokens,
        numThreads: config.numThreads || 2,
      },
      maxActivePaths: 4,
      numTrailingBlanks: 1,
      keywordsScore: config.keywordsScore ?? 1.0,
      keywordsThreshold: config.keywordsThreshold ?? 0.5,
      keywordsFile,
    });
    return { spotter, stream: spotter.createStream() };
  } catch (e) {
    console.log('[wake-word] could not build spotter: ' + e.message);
    return null;
  }
}

function createWakeWord({
  keywords = ['Madara'],
  onKeyword = () => {},
  log = () => {},
  createSpotter = defaultCreateSpotter,
  now = Date.now,
} = {}) {
  const say = log;
  let state = 'idle';          // idle | listening | hearing | speaking
  let enabled = false;
  let started = false;
  let spotter = null;          // { spotter, stream }
  let lastEventAt = 0;

  function available() {
    if (!enabled) return false;
    if (spotter) return true;
    const trial = createSpotter({ keywords });
    return Boolean(trial && trial.spotter);
  }

  function start() {
    if (started) return true;
    if (!enabled) { say('[wake-word] start: wake word is off'); return false; }
    const built = spotter || createSpotter({ keywords });
    if (!built || !built.spotter) {
      say('[wake-word] no keyword-spotting model; not listening');
      return false;
    }
    spotter = built;
    started = true;
    state = 'listening';
    say('[wake-word] listening for "' + keywords.join('", "') + '"');
    return true;
  }

  function stop() {
    started = false;
    if (spotter) { try { spotter.spotter.reset(spotter.stream); } catch (_) { /* best effort */ } }
    state = 'idle';
    say('[wake-word] stopped');
  }

  // Call when Madara begins to speak so the mic is muted and the spotter
  // does not hear its own voice. Call reset() to listen again.
  function mute() { if (started) { state = 'speaking'; say('[wake-word] speaking'); } }

  // Call when Madara finishes speaking and the mic should listen again.
  function reset() {
    if (!started) return;
    if (spotter) { try { spotter.spotter.reset(spotter.stream); } catch (_) { /* best effort */ } }
    state = 'listening';
    say('[wake-word] listening again');
  }

  // Feed one chunk of 16 kHz mono Int16 PCM. Returns true when a keyword fired.
  function push(pcm) {
    if (!started || !spotter || state === 'speaking') return false;
    if (!Buffer.isBuffer(pcm)) pcm = Buffer.from(pcm || []);
    if (!pcm.length) return false;
    const stream = spotter.stream;
    // sherpa-onnx wants Float32 samples (-1..1) fed to the online stream, then
    // decodeKeywordStream is called and getResult() reports a fired keyword.
    try {
      const pcm16 = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
      const samples = new Float32Array(pcm16.length);
      for (let i = 0; i < pcm16.length; i++) samples[i] = pcm16[i] / 32768;
      stream.acceptWaveform({ samples, sampleRate: SAMPLE_RATE });
      spotter.spotter.decodeKeywordStream(stream);
      const r = spotter.spotter.getResult(stream);
      if (r && r.keyword) {
        lastEventAt = now();
        state = 'hearing';
        say('[wake-word] keyword heard: ' + r.keyword);
        try { onKeyword(r.keyword); } catch (_) { /* a callback never breaks listening */ }
        try { spotter.spotter.reset(stream); } catch (_) { /* best effort */ }
        state = 'listening';
        return true;
      }
      return false;
    } catch (e) {
      say('[wake-word] decode failed: ' + e.message);
      return false;
    }
  }

  // Programmatic enable/disable (from Settings). Restarts the listener.
  function setEnabled(on) {
    const was = enabled;
    enabled = on === true;
    if (enabled && !was) { start(); }
    else if (!enabled && was) { stop(); }
    return enabled;
  }

  return {
    get state() { return state; },
    get enabled() { return enabled; },
    get keyword() { return keywords[0]; },
    available, start, stop, reset, mute, push, setEnabled,
  };
}

module.exports = { createWakeWord, defaultCreateSpotter, modelLocations, writeKeywordsFile, KWS_MODEL, SAMPLE_RATE, KEYWORD_FILE };
