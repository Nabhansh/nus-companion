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
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-ww-download-fail-'));
  try {
    await assert.rejects(setup.downloadModel({ download: async () => { throw new Error('HTTP 404 Not Found'); } }), /HTTP 404/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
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
  assert.equal(content, '▁MA D AR A 1.0');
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
  assert.equal(written.trim(), '▁MA D AR A 1.0');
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

test('setup-wake-word defaultCreateSpotter returns null when model files are missing', () => {
  const { defaultCreateSpotter } = require('../src/wake-word');
  const spotter = defaultCreateSpotter({ keywords: ['Madara'] });
  assert.equal(spotter, null);
});
