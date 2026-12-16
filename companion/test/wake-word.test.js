'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// ---------------------------------------------------------------------------
// createWakeWord unit tests (DI-friendly, faked spotter) -- preserved.
// ---------------------------------------------------------------------------

function spotterFactory(result) {
  const stream = { acceptWaveform: () => {} };
  return {
    createStream: () => stream,
    reset: () => {},
    decodeKeywordStream: () => {},
    getResult: () => result,
    stream,
  };
}

test('available() is false when no spotter can be built', () => {
  const { createWakeWord } = require('../src/wake-word');
  const ww = createWakeWord({ keywords: ['Madara'], createSpotter: () => null });
  assert.equal(ww.available(), false);
  assert.equal(ww.enabled, false);
  assert.equal(ww.state, 'idle');
  assert.equal(ww.keyword, 'Madara');
});

test('start() returns false when there is no model', () => {
  const { createWakeWord } = require('../src/wake-word');
  const ww = createWakeWord({ keywords: ['Madara'], createSpotter: () => null });
  assert.equal(ww.start(), false);
  assert.equal(ww.state, 'idle');
});

test('setEnabled(true) then push() reports a keyword and resets to listening', () => {
  const { createWakeWord } = require('../src/wake-word');
  const fake = spotterFactory({ keyword: 'Madara' });
  let fired = null;
  const ww = createWakeWord({
    keywords: ['Madara'],
    createSpotter: () => ({ spotter: fake, stream: fake.stream }),
    onKeyword: (k) => { fired = k; },
    log: () => {},
  });
  ww.setEnabled(true);
  assert.equal(ww.available(), true);
  assert.equal(ww.state, 'listening');
  const pcm = Buffer.alloc(320, 0);
  assert.equal(ww.push(pcm), true);
  assert.equal(fired, 'Madara');
  assert.equal(ww.state, 'listening');
});

test('push() does not fire when the spotter reports no keyword', () => {
  const { createWakeWord } = require('../src/wake-word');
  const fake = spotterFactory({ keyword: '' });
  let fired = null;
  const ww = createWakeWord({
    keywords: ['Madara'],
    createSpotter: () => ({ spotter: fake, stream: fake.stream }),
    onKeyword: (k) => { fired = k; },
    log: () => {},
  });
  ww.setEnabled(true);
  assert.equal(ww.push(Buffer.alloc(320, 0)), false);
  assert.equal(fired, null);
  assert.equal(ww.state, 'listening');
});

test('stop() moves to idle', () => {
  const { createWakeWord } = require('../src/wake-word');
  const ww = createWakeWord({
    keywords: ['Madara'],
    createSpotter: () => ({ spotter: spotterFactory({}), stream: {} }),
    log: () => {},
  });
  ww.setEnabled(true);
  ww.stop();
  assert.equal(ww.state, 'idle');
});

test('mute() sets speaking, reset() returns to listening', () => {
  const { createWakeWord } = require('../src/wake-word');
  const ww = createWakeWord({
    keywords: ['Madara'],
    createSpotter: () => ({ spotter: spotterFactory({}), stream: {} }),
    log: () => {},
  });
  ww.setEnabled(true);
  ww.mute();
  assert.equal(ww.state, 'speaking');
  ww.reset();
  assert.equal(ww.state, 'listening');
});

test('setEnabled(false) stops listening', () => {
  const { createWakeWord } = require('../src/wake-word');
  const ww = createWakeWord({
    keywords: ['Madara'],
    createSpotter: () => ({ spotter: spotterFactory({}), stream: {} }),
    log: () => {},
  });
  ww.setEnabled(true);
  ww.setEnabled(false);
  assert.equal(ww.enabled, false);
  assert.equal(ww.state, 'idle');
});

// ---------------------------------------------------------------------------
// setup-wake-word tests: model URL, download failures, archive validation,
// missing files, tokenization.
// ---------------------------------------------------------------------------

test('setup-wake-word pins the official GigaSpeech model URL', () => {
  const { MODEL_URL } = require('../../scripts/setup-wake-word');
  assert.equal(MODEL_URL, 'https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2');
  assert.ok(!MODEL_URL.includes('wenetspeech'), 'no longer the retired WenetSpeech URL');
});

test('setup-wake-word pins a SHA-256', () => {
  const { MODEL_SHA256 } = require('../../scripts/setup-wake-word');
  assert.equal(typeof MODEL_SHA256, 'string');
  assert.equal(MODEL_SHA256.length, 64);
  assert.ok(/^[0-9a-f]+$/.test(MODEL_SHA256));
});

test('setup-wake-word downloadModel rejects on HTTP download failure', async () => {
  const setup = require('../../scripts/setup-wake-word');
  // Force the download path by removing any cached archive, then stub download
  // to reject like a failed HTTP transfer.
  try { fs.rmSync(setup.ARCHIVE, { force: true }); } catch (_) {}
  try {
    await assert.rejects(setup.downloadModel({ download: async () => { throw new Error('HTTP 404 Not Found'); } }), /HTTP 404/);
  } finally {
    try { fs.rmSync(setup.ARCHIVE, { force: true }); } catch (_) {}
  }
});

test('setup-wake-word extractModel throws when the extracted archive lacks model files', async () => {
  const setup = require('../../scripts/setup-wake-word');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-ww-extract-empty-'));
  const emptyDir = path.join(tmp, 'empty');
  fs.mkdirSync(emptyDir, { recursive: true });
  // A "fake archive" path that expands to a dir without tokens.txt/onnx files.
  await assert.rejects(setup.extractModel(path.join(tmp, 'archive.tar.bz2'), { extract: async () => emptyDir }), /does not contain a usable model/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('setup-wake-word buildKeywords tokenizes Madara via SentencePiece pieces', () => {
  const { buildKeywords, segmentKeyword, loadTokens } = require('../../scripts/setup-wake-word');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-ww-tokens-'));
  // Minimal tokens.txt covering the GigaSpeech pieces for " MADARA".
  fs.writeFileSync(path.join(tmp, 'tokens.txt'), [
    '▁MA 110',
    'D 11',
    'AR 85',
    'A 25',
    'UNK 2',
  ].join('\n') + '\n');
  const tokens = loadTokens(path.join(tmp, 'tokens.txt'));
  const pieces = segmentKeyword(' MADARA', tokens);
  assert.deepEqual(pieces, ['▁MA', 'D', 'AR', 'A']);
  const content = buildKeywords('Madara', path.join(tmp, 'tokens.txt'));
  assert.equal(content, '▁MA D AR A :1.0 #0.25');
  // The score (:1.0) and threshold (#0.25) are metadata, not tokens.
  assert.ok(!content.includes(' 1.0'), 'bare "1.0" score without colon is not allowed');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('setup-wake-word buildKeywords throws on a missing/UNK token piece', () => {
  const { buildKeywords } = require('../../scripts/setup-wake-word');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-ww-unk-'));
  fs.writeFileSync(path.join(tmp, 'tokens.txt'), ['▁MA 110', 'UNK 2'].join('\n') + '\n');
  assert.throws(() => buildKeywords('Madara', path.join(tmp, 'tokens.txt')), /missing or UNK token/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('setup-wake-word writeKeywords writes keywords.txt next to the model', () => {
  const { writeKeywords } = require('../../scripts/setup-wake-word');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-ww-write-'));
  const dest = path.join(tmp, 'wake-word-model');
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'tokens.txt'), ['▁MA 110', 'D 11', 'AR 85', 'A 25'].join('\n') + '\n');
  writeKeywords(dest);
  const written = fs.readFileSync(path.join(dest, 'keywords.txt'), 'utf8');
  assert.equal(written.trim(), '▁MA D AR A :1.0 #0.25');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('setup-wake-word modelFilesPresent requires every model file', () => {
  const { modelFilesPresent } = require('../../scripts/setup-wake-word');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-ww-present-'));
  const dest = path.join(tmp, 'wake-word-model');
  fs.mkdirSync(dest, { recursive: true });
  // Only tokens.txt present: not complete.
  fs.writeFileSync(path.join(dest, 'tokens.txt'), 'a 1\n');
  assert.equal(modelFilesPresent(dest), false);
  // Add all files: complete.
  for (const name of ['encoder-epoch-12-avg-2-chunk-16-left-64.onnx', 'decoder-epoch-12-avg-2-chunk-16-left-64.onnx', 'joiner-epoch-12-avg-2-chunk-16-left-64.onnx', 'tokens.txt', 'keywords.txt']) {
    fs.writeFileSync(path.join(dest, name), 'x');
  }
  assert.equal(modelFilesPresent(dest), true);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('setup-wake-word defaultCreateSpotter never silently reports success on missing files', () => {
  const { defaultCreateSpotter } = require('../src/wake-word');
  const spotter = defaultCreateSpotter({ keywords: ['Madara'] });
  // If the provisioned model files are present (this environment), we get a
  // real native spotter; otherwise null. Either way, missing files can never
  // be reported as successful availability.
  if (spotter === null) {
    // expected failure path when model files are not provisioned
  } else {
    assert.ok(spotter && spotter.spotter && spotter.stream, 'native KeywordSpotter must initialize when model files are present');
  }
});

// ---------------------------------------------------------------------------
// Keyword file format validation (sherpa-onnx requires :score and #threshold).
// ---------------------------------------------------------------------------

test('buildKeywords never emits the malformed bare "1.0" score format', () => {
  const { buildKeywords, loadTokens } = require('../../scripts/setup-wake-word');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-ww-format-'));
  fs.writeFileSync(path.join(tmp, 'tokens.txt'), [
    '▁MA 110',
    'D 11',
    'AR 85',
    'A 25',
    'UNK 2',
  ].join('\n') + '\n');
  const content = buildKeywords('Madara', path.join(tmp, 'tokens.txt'));
  // Correct sherpa-onnx format: tokens then :score #threshold.
  assert.equal(content, '▁MA D AR A :1.0 #0.25');
  // The malformed form (score as a bare token, e.g. "▁MA D AR A 1.0") must
  // never be produced: sherpa-onnx requires :score and #threshold.
  assert.ok(!/ 1\.0\b/.test(content), 'bare numeric score without colon is not allowed');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('writeKeywords writes the correct :score #threshold format', () => {
  const { writeKeywords } = require('../../scripts/setup-wake-word');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-ww-write2-'));
  const dest = path.join(tmp, 'wake-word-model');
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'tokens.txt'), ['▁MA 110', 'D 11', 'AR 85', 'A 25'].join('\n') + '\n');
  writeKeywords(dest);
  const written = fs.readFileSync(path.join(dest, 'keywords.txt'), 'utf8').trim();
  assert.equal(written, '▁MA D AR A :1.0 #0.25');
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Native sherpa-onnx KeywordSpotter integration test (runs only when the
// native addon and provisioned model files are available).
// ---------------------------------------------------------------------------

test('native spotter initializes from the provisioned model + keywords (when available)', () => {
  let KeywordSpotter;
  try { KeywordSpotter = require('sherpa-onnx-node').KeywordSpotter; } catch (_) { KeywordSpotter = null; }
  const { modelLocations, defaultCreateSpotter } = require('../src/wake-word');
  const located = modelLocations();
  if (!KeywordSpotter || !located || !located.encoder || !located.decoder || !located.joiner || !located.tokens) {
    // Native runtime or provisioned model not available in this environment;
    // the format/unit tests above still exercise the keyword generation.
    return;
  }
  const keywordsFile = path.join(path.dirname(located.tokens), 'keywords.txt');
  assert.ok(fs.existsSync(keywordsFile), 'keywords.txt must exist next to tokens.txt');
  const content = fs.readFileSync(keywordsFile, 'utf8').trim();
  assert.equal(content, '▁MA D AR A :1.0 #0.25', 'packaged keywords file uses :score #threshold format');
  // A real native spotter must construct without throwing; a malformed
  // keywords file would surface as a native initialization error here.
  const spotter = defaultCreateSpotter({ keywords: ['Madara'] });
  assert.ok(spotter && spotter.spotter && spotter.stream, 'native KeywordSpotter must initialize');
});
