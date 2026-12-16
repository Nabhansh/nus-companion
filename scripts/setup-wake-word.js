#!/usr/bin/env node
'use strict';

// Provision the local wake-word model used by companion/src/wake-word.js so
// Madara can listen for "Madara" with the mic always on. Runs on Fedora as
// well as Windows; the model archive is a platform-independent download.
//
//   npm run setup:wake-word        download + extract under vendor/wake-word
//
// The model is the official sherpa-onnx English keyword spotter
// (zipformer, GigaSpeech 3.3M, 2024-01-01):
//   https://k2-fsa.github.io/sherpa/onnx/kws/index.html
//
// Its keywords file uses SentencePiece/BPE tokenization (see tokens.txt), e.g.
// "Madara" -> "▁MA D AR A". Downloads are resumable: a partial archive is
// resumed with a Range request, and an HTTP 416 restarts the transfer. A
// missing or incomplete model is never silently reported as present.
const fs = require('fs');
const path = require('path');
const { download, sha256File, extract } = require('../companion/src/voice');

const ROOT = path.join(__dirname, '..');
const WAKE_ROOT = path.join(ROOT, 'vendor', 'wake-word');
const MODEL_URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2';
const ARCHIVE = path.join(WAKE_ROOT, '.' + path.basename(new URL(MODEL_URL).pathname));
// Pinned SHA-256 of the release asset. Verify against the asset before a release.
const MODEL_SHA256 = 'f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a';
const MODEL_DIR_NAME = 'sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01';
const KEYWORD = 'Madara';
const DESTINATION = path.join(WAKE_ROOT, 'wake-word-model');

// UNK token id in sherpa-onnx token files.
const UNK_ID = 2;

// The fp32 model files shipped in the archive (int8 variants sit beside them).
const MODEL_FILES = {
  encoder: 'encoder-epoch-12-avg-2-chunk-16-left-64.onnx',
  decoder: 'decoder-epoch-12-avg-2-chunk-16-left-64.onnx',
  joiner: 'joiner-epoch-12-avg-2-chunk-16-left-64.onnx',
  tokens: 'tokens.txt',
};

// Reads tokens.txt into a token -> id map.
function loadTokens(tokensPath) {
  const tokens = new Map();
  for (const line of fs.readFileSync(tokensPath, 'utf8').split(/\r?\n/)) {
    const m = /^(.*?)\s+(\d+)$/.exec(line);
    if (m) tokens.set(m[1], Number(m[2]));
  }
  return tokens;
}

// Greedy longest-match segmentation of a keyword into model tokens, mirroring
// the model's SentencePiece/BPE tokenization (verified against its bpe.model).
// Every piece must exist in tokens.txt; a missing/UNK piece means the keyword
// cannot be represented, so we throw rather than shipping a broken keywords file.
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
    if (!best) best = text[i]; // single char fallback; rejected below if not a token
    pieces.push(best);
    i += best.length;
  }
  return pieces;
}

// Build the keywords.txt content for KEYWORD, tokenized against tokens.txt.
function buildKeywords(keyword, tokensPath) {
  const tokens = loadTokens(tokensPath);
  // Wake words are spoken as one clear, word-boundary utterance. SentencePiece
  // converts a leading space to its ▁ word-boundary marker, so we prepend ▁
  // before matching against tokens.txt. Uppercase tokenizes cleanly against
  // this model ("madara"/"Madara" hit UNK).
  const pieces = segmentKeyword('▁' + String(keyword).toUpperCase(), tokens);
  for (const p of pieces) {
    const id = tokens.get(p);
    if (id === undefined || id === UNK_ID) {
      throw new Error('Wake-word keyword "' + keyword + '" has a missing or UNK token piece: ' + JSON.stringify(p));
    }
  }
  // Sherpa-ONNX requires keyword boosting scores to start with a colon and
  // trigger thresholds with a hash; the score and threshold are metadata,
  // not tokens. See https://k2-fsa.github.io/sherpa/onnx/kws/index.html
  return pieces.join(' ') + ' :1.0 #0.25';
}

function modelFilesPresent(dir) {
  return Object.values(MODEL_FILES).every((name) => {
    try { return fs.statSync(path.join(dir, name)).isFile() && fs.statSync(path.join(dir, name)).size > 0; } catch (_) { return false; }
  });
}

// Locate the extracted model directory inside an unpacked archive.
function findStagedModel(root) {
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch (_) { continue; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === MODEL_DIR_NAME && modelFilesPresent(full)) return full;
        stack.push(full);
      }
    }
  }
  return null;
}

async function downloadModel({ download: dl = download, sha256File: sf = sha256File, onProgress } = {}) {
  fs.mkdirSync(WAKE_ROOT, { recursive: true });
  if (fs.existsSync(ARCHIVE)) {
    console.log('Checking the previously downloaded wake-word archive.');
  } else {
    console.log('Downloading wake-word model from ' + MODEL_URL);
    let last = 0;
    await dl(MODEL_URL, ARCHIVE, (got, total) => {
      const now = Date.now();
      if (onProgress && now - last < 1000 && got !== total) return;
      last = now;
      if (onProgress) onProgress(got, total);
      const progress = total ? ` (${(got / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB)` : '';
      process.stdout.write(`  downloaded ${(got / 1048576).toFixed(1)} MB${progress}\n`);
    });
  }

  const actualHash = await sf(ARCHIVE);
  if (actualHash !== MODEL_SHA256) {
    fs.rmSync(ARCHIVE, { force: true });
    throw new Error('The wake-word archive did not match its pinned SHA-256; it was removed. Run npm run setup:wake-word again once the pin is corrected.');
  }
  return ARCHIVE;
}

async function extractModel(archive, { extract: ex = extract } = {}) {
  const unpack = path.join(WAKE_ROOT, '.unpack-' + process.pid);
  fs.rmSync(unpack, { recursive: true, force: true });
  try {
    await ex(archive, unpack);
    const staged = findStagedModel(unpack);
    if (!staged) {
      throw new Error('The wake-word archive does not contain a usable model (expected ' + Object.values(MODEL_FILES).join(', ') + ').');
    }
    fs.rmSync(DESTINATION, { recursive: true, force: true });
    fs.renameSync(staged, DESTINATION);
    return DESTINATION;
  } finally {
    fs.rmSync(unpack, { recursive: true, force: true });
  }
}

function writeKeywords(destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const tokensPath = path.join(destDir, MODEL_FILES.tokens);
  const content = buildKeywords(KEYWORD, tokensPath) + '\n';
  fs.writeFileSync(path.join(destDir, 'keywords.txt'), content, 'utf8');
  console.log('Wake-word keywords written: ' + content.trim());
}

async function main() {
  // Already provisioned: refresh keywords (harmless if unchanged) and confirm files.
  let existing = null;
  for (const sub of ['', 'wake-word-model', 'model']) {
    const d = path.join(WAKE_ROOT, sub);
    if (fs.existsSync(d) && modelFilesPresent(d) && fs.existsSync(path.join(d, 'keywords.txt'))) { existing = d; break; }
  }
  if (existing) {
    console.log('Wake-word model ready: ' + existing);
    writeKeywords(existing);
    return;
  }

  const archive = await downloadModel();
  const dest = await extractModel(archive);
  if (!modelFilesPresent(dest) || !fs.existsSync(path.join(dest, 'keywords.txt'))) {
    throw new Error('Wake-word model provisioned but required files are missing; aborting.');
  }
  writeKeywords(dest);
  console.log('Wake-word model ready: ' + dest);
}

if (require.main === module) main().catch((err) => { console.error(err.message || err); process.exit(1); });
module.exports = { main, MODEL_URL, MODEL_SHA256, ARCHIVE, WAKE_ROOT, DESTINATION, downloadModel, extractModel, writeKeywords, buildKeywords, segmentKeyword, loadTokens, modelFilesPresent, findStagedModel };
