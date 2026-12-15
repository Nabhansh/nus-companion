'use strict';

const fs = require('fs');
const path = require('path');
const { MODELS, VOICES, DEFAULT_VOICE } = require('../companion/src/voice');

const VOICE = VOICES[DEFAULT_VOICE];
const MODEL = MODELS[VOICE.model];
const REQUIRED_FILES = [
  'model.onnx',
  'voices.bin',
  'tokens.txt',
  'lexicon-gb-en.txt',
  'lexicon-us-en.txt',
  'LICENSE',
];

function inspectTtsAssets(root) {
  const dir = path.join(root, MODEL.folder);
  const missing = REQUIRED_FILES
    .filter((name) => {
      try { const s = fs.statSync(path.join(dir, name)); return !s.isFile() || s.size === 0; } catch (_) { return true; }
    })
    .map((name) => path.join(MODEL.folder, name));
  const espeak = path.join(dir, 'espeak-ng-data');
  try {
    if (!fs.statSync(espeak).isDirectory() || fs.readdirSync(espeak).length === 0) missing.push(path.join(MODEL.folder, 'espeak-ng-data/'));
  } catch (_) {
    missing.push(path.join(MODEL.folder, 'espeak-ng-data/'));
  }
  return { dir, missing };
}

module.exports = { VOICE, MODEL, REQUIRED_FILES, inspectTtsAssets };
