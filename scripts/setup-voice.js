#!/usr/bin/env node
'use strict';

// Provision the pinned Kokoro Fable model used by createVoice(). This is
// platform independent data; the sherpa-onnx native runtime comes from npm.
// The model URL and SHA-256 are the same pins used by companion/src/voice and
// the original build-mac workflow. The archive extracts under vendor/voice.
const fs = require('fs');
const path = require('path');
const { sha256File, download, extract } = require('../companion/src/voice');
const { MODEL, inspectTtsAssets } = require('./tts-voice-assets');

const ROOT = path.join(__dirname, '..');
const VOICE_ROOT = path.join(ROOT, 'vendor', 'voice');
const ARCHIVE = path.join(VOICE_ROOT, '.' + path.basename(new URL(MODEL.url).pathname));

async function main() {
  const existing = inspectTtsAssets(VOICE_ROOT);
  if (!existing.missing.length) {
    console.log('Fable TTS assets ready: ' + existing.dir);
    return;
  }

  fs.mkdirSync(VOICE_ROOT, { recursive: true });
  if (!fs.existsSync(ARCHIVE)) {
    console.log('Downloading pinned Kokoro v1.0 Fable assets from ' + MODEL.url);
    let last = 0;
    await download(MODEL.url, ARCHIVE, (got, total) => {
      const now = Date.now();
      if (now - last < 1000 && got !== total) return;
      last = now;
      const progress = total ? ` (${(got / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB)` : '';
      process.stdout.write(`  downloaded ${(got / 1048576).toFixed(1)} MB${progress}\n`);
    });
  } else {
    console.log('Checking the previously downloaded Kokoro v1.0 archive.');
  }

  const actualHash = await sha256File(ARCHIVE);
  if (actualHash !== MODEL.sha256) {
    fs.rmSync(ARCHIVE, { force: true });
    throw new Error('The Kokoro v1.0 archive did not match its pinned SHA-256; it was removed. Run npm run setup:voice to download it again.');
  }

  const unpack = path.join(VOICE_ROOT, '.unpack-' + process.pid);
  const staged = path.join(unpack, MODEL.folder);
  fs.rmSync(unpack, { recursive: true, force: true });
  try {
    await extract(ARCHIVE, unpack);
    const checked = inspectTtsAssets(unpack);
    if (checked.missing.length) {
      throw new Error('The pinned Kokoro archive is missing required assets: ' + checked.missing.join(', '));
    }
    const destination = path.join(VOICE_ROOT, MODEL.folder);
    fs.rmSync(destination, { recursive: true, force: true });
    fs.renameSync(staged, destination);
    fs.rmSync(ARCHIVE, { force: true });
    console.log('Fable TTS assets ready: ' + destination);
  } finally {
    fs.rmSync(unpack, { recursive: true, force: true });
  }
}

function cleanEmptyParents() {
  for (const dir of [VOICE_ROOT, path.dirname(VOICE_ROOT)]) {
    try { fs.rmdirSync(dir); } catch (_) { /* a download part or another asset is kept */ }
  }
}

if (require.main === module) main().catch((err) => { cleanEmptyParents(); console.error(err.message || err); process.exit(1); });
module.exports = { main, ARCHIVE, VOICE_ROOT };
