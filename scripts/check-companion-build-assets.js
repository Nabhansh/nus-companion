#!/usr/bin/env node
'use strict';

// A pre-pack check for the Windows installer. electron-builder may warn about
// absent extraResources and still produce an installer, so fail here with the
// exact setup command for each missing resource instead.
const fs = require('fs');
const path = require('path');
const { inspectTtsAssets, MODEL } = require('./tts-voice-assets');
const { wantedLines } = require('./make-voice-lines');
const { fileName, readWav, voiceKeyOf } = require('../companion/src/voice/lines');
const { VOICES, DEFAULT_VOICE } = require('../companion/src/voice');
const EXPECTED_WIN_TTS_VERSION = require('../package.json').optionalDependencies['sherpa-onnx-win-x64'];

const ROOT = path.join(__dirname, '..');

function existsFile(file) {
  try { return fs.statSync(file).isFile() && fs.statSync(file).size > 0; } catch (_) { return false; }
}

function findFile(dir, names) {
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch (_) { continue; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (names.has(entry.name.toLowerCase()) && existsFile(full)) return full;
    }
  }
  return '';
}

function inspect(root = ROOT) {
  const missing = [];
  const vendor = path.join(root, 'vendor');
  const tts = inspectTtsAssets(path.join(vendor, 'voice'));
  for (const item of tts.missing) missing.push({ item: path.join('vendor', 'voice', item), command: 'npm run setup:voice' });

  const voice = VOICES[DEFAULT_VOICE];
  const key = voiceKeyOf(DEFAULT_VOICE, voice);
  const linesDir = path.join(vendor, 'voice-lines');
  const expected = [...new Set(wantedLines())];
  let info = null;
  try { info = JSON.parse(fs.readFileSync(path.join(linesDir, 'lines.json'), 'utf8')); } catch (_) { /* reported below */ }
  if (!info || info.voice !== key || info.lines !== expected.length) {
    missing.push({ item: 'vendor/voice-lines/lines.json (current Fable line manifest)', command: 'npm run voice:lines' });
  }
  for (const line of expected) {
    const name = fileName(key, line);
    let audio = null;
    try { audio = readWav(fs.readFileSync(path.join(linesDir, name))); } catch (_) { /* reported below */ }
    if (!audio || audio.sampleRate !== 24000 || !audio.pcm || !audio.pcm.length) {
      missing.push({ item: path.join('vendor', 'voice-lines', name), command: 'npm run voice:lines' });
    }
  }

  const whisper = path.join(vendor, 'whisper');
  if (!findFile(whisper, new Set(['whisper-cli.exe']))) {
    missing.push({ item: 'vendor/whisper/whisper-cli.exe', command: 'npm run setup:whisper' });
  }
  if (!existsFile(path.join(vendor, 'whisper-models', 'ggml-base.en-q5_1.bin'))) {
    missing.push({ item: 'vendor/whisper-models/ggml-base.en-q5_1.bin', command: 'npm run setup:whisper' });
  }
  const winTts = path.join(root, 'node_modules', 'sherpa-onnx-win-x64');
  let winTtsReady = false;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(winTts, 'package.json'), 'utf8'));
    winTtsReady = pkg.name === 'sherpa-onnx-win-x64'
      && pkg.version === EXPECTED_WIN_TTS_VERSION
      && existsFile(path.join(winTts, 'sherpa-onnx.node'));
  } catch (_) { /* reported below */ }
  if (!winTtsReady) missing.push({ item: 'node_modules/sherpa-onnx-win-x64/sherpa-onnx.node', command: 'npm run setup:win:tts-runtime' });

  const wakeModel = path.join(vendor, 'wake-word', 'wake-word-model');
  for (const name of ['encoder-epoch-12-avg-2-chunk-16-left-64.onnx', 'decoder-epoch-12-avg-2-chunk-16-left-64.onnx', 'joiner-epoch-12-avg-2-chunk-16-left-64.onnx', 'tokens.txt', 'keywords.txt']) {
    if (!existsFile(path.join(wakeModel, name))) {
      missing.push({ item: path.join('vendor', 'wake-word', 'wake-word-model', name), command: 'npm run setup:wake-word' });
    }
  }
  for (const name of ['model_quantized.onnx', 'vocab.txt']) {
    if (!existsFile(path.join(vendor, 'embed-models', 'all-MiniLM-L6-v2', name))) {
      missing.push({ item: path.join('vendor', 'embed-models', 'all-MiniLM-L6-v2', name), command: 'npm run setup:embed' });
    }
  }

  return missing;
}

function main() {
  const missing = inspect();
  if (missing.length) {
    console.error('Windows Companion build resources are incomplete:');
    for (const m of missing) console.error('  missing ' + m.item + ' — run ' + m.command);
    process.exitCode = 1;
    return;
  }
  console.log('Windows Companion build resources are present: Fable model, WAV lines, Whisper, embeddings, and wake-word model + keywords.');
}

if (require.main === module) main();
module.exports = { inspect, main };
