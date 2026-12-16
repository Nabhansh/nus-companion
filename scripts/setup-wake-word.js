#!/usr/bin/env node
'use strict';

// Provision the local wake-word model used by companion/src/wake-word.js so
// Madara can listen for "Madara" with the mic always on. Runs on Fedora as
// well as Windows; the model archive is a platform-independent download.
//
//   npm run setup:wake-word        download + extract under vendor/wake-word
//
// The model is the sherpa-onnx keyword spotter (zipformer, WenetSpeech). The
// archive ships encoder/decoder/joiner or a single fp16.onnx plus tokens.txt;
// this script writes keywords.txt ("Madara 1.0") next to it.
//
// NOTE: pin the real SHA-256 here (and in the check below) against the actual
// release asset before a release, matching scripts/setup-voice.js. The pin is
// intentionally left as "verify on first run" until a Windows build supplies
// the published hash, so setup never fails on a hash we have not measured.
const fs = require('fs');
const path = require('path');
const { download, sha256File, extract } = require('../companion/src/voice');

const ROOT = path.join(__dirname, '..');
const WAKE_ROOT = path.join(ROOT, 'vendor', 'wake-word');
const ARCHIVE = path.join(WAKE_ROOT, '.' + path.basename(new URL('https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-wenetspeech-2023-06-26.tar.bz2').pathname));
const MODEL_URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-wenetspeech-2023-06-26.tar.bz2';
// TODO: replace with the real pinned SHA-256 of the archive above before release.
const MODEL_SHA256 = null;
const KEYWORDS = ['Madara'];

async function main() {
  const required = ['tokens.txt'];
  const modelSeen = (dir) => required.every((n) => fs.existsSync(path.join(dir, n)))
    && (fs.existsSync(path.join(dir, 'fp16.onnx')) || [ 'encoder.onnx', 'decoder.onnx', 'joiner.onnx' ].every((n) => fs.existsSync(path.join(dir, n))));
  let existing = null;
  for (const sub of ['', 'wake-word-model', 'model']) {
    const d = path.join(WAKE_ROOT, sub);
    if (fs.existsSync(d) && modelSeen(d)) { existing = d; break; }
  }
  if (existing) {
    console.log('Wake-word model ready: ' + existing);
    writeKeywords(path.dirname(existing));
    return;
  }

  fs.mkdirSync(WAKE_ROOT, { recursive: true });
  if (!fs.existsSync(ARCHIVE)) {
    console.log('Downloading wake-word model from ' + MODEL_URL);
    let last = 0;
    await download(MODEL_URL, ARCHIVE, (got, total) => {
      const now = Date.now();
      if (now - last < 1000 && got !== total) return;
      last = now;
      const progress = total ? ` (${(got / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB)` : '';
      process.stdout.write(`  downloaded ${(got / 1048576).toFixed(1)} MB${progress}\n`);
    });
  }

  if (MODEL_SHA256) {
    const actualHash = await sha256File(ARCHIVE);
    if (actualHash !== MODEL_SHA256) {
      fs.rmSync(ARCHIVE, { force: true });
      throw new Error('The wake-word archive did not match its pinned SHA-256; it was removed. Run npm run setup:wake-word again once the pin is corrected.');
    }
  } else {
    console.log('No SHA-256 pin set for the wake-word model; skipping hash verification (set MODEL_SHA256 before a release).');
  }

  const unpack = path.join(WAKE_ROOT, '.unpack-' + process.pid);
  fs.rmSync(unpack, { recursive: true, force: true });
  try {
    await extract(ARCHIVE, unpack);
    let staged = null;
    for (const sub of ['', 'sherpa-onnx-kws-zipformer-wenetspeech-2023-06-26', 'model']) {
      const d = path.join(unpack, sub);
      if (fs.existsSync(d) && modelSeen(d)) { staged = d; break; }
    }
    if (!staged) throw new Error('The wake-word archive does not contain a usable model (expected tokens.txt + fp16.onnx or encoder/decoder/joiner).');
    const destination = path.join(WAKE_ROOT, 'wake-word-model');
    fs.rmSync(destination, { recursive: true, force: true });
    fs.renameSync(path.join(unpack, path.basename(staged)), destination);
    writeKeywords(WAKE_ROOT);
    console.log('Wake-word model ready: ' + destination);
  } finally {
    fs.rmSync(unpack, { recursive: true, force: true });
  }
}

function writeKeywords(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const lines = KEYWORDS.map((k) => String(k).trim() + ' 1.0').join('\n') + '\n';
  fs.writeFileSync(path.join(dir, 'keywords.txt'), lines, 'utf8');
  console.log('Wake-word keywords written: ' + lines.trim().split('\n').join(', '));
}

if (require.main === module) main().catch((err) => { console.error(err.message || err); process.exit(1); });
module.exports = { main, ARCHIVE, WAKE_ROOT };
