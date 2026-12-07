'use strict';
// Downloads the Kokoro "Fable" voice model into vendor/voice/kokoro-multi-lang-v1_0
// so the Windows release build can package it.
//
// Reuses createVoice()/install() from companion/src/voice: SHA-256 verification,
// the resumable downloader, and extraction. Idempotent: skips the download when
// the complete model is already present.
//
// Only runs when explicitly invoked (npm run setup:fable) -- never on npm install
// (the 349 MB model is not fetched during ordinary installs).
//
// Usage: npm run setup:fable
const fs = require('fs');
const path = require('path');

const repoRoot = path.join(__dirname, '..');
const vendorDir = path.join(repoRoot, 'vendor');
const voiceDir = path.join(vendorDir, 'voice');

async function setupFable({ createVoice: cv, userData = vendorDir, log } = {}) {
  const createVoice = cv || require('../companion/src/voice').createVoice;
  const onLog = typeof log === 'function' ? log : (m) => console.log('  ' + m);
  // Build-time settings adapter: no Electron, no store.js -- just the voice this
  // script provisions. createVoice's voiceName() calls settings.get(), so it is
  // required; without it the script crashes before provisioning anything.
  const settings = {
    get: () => ({ voice: 'fable' }),
  };
  const voice = createVoice({
    userData,
    settings,
    log: onLog
  });

  const st = voice.status();
  if (st.installed) {
    console.log('Fable already installed: ' + path.join(userData, 'voice', 'kokoro-multi-lang-v1_0'));
    return st;
  }

  await voice.install('fable');

  const after = voice.status();
  if (!after.installed) throw new Error('Fable model did not install completely');
  console.log('Fable installed: ' + path.join(userData, 'voice', 'kokoro-multi-lang-v1_0'));
  return after;
}

async function main() {
  await setupFable();
  console.log('Fable setup complete.');
}

if (require.main === module) {
  main().catch((err) => { console.error(err.message || err); process.exit(1); });
}

module.exports = { setupFable, voiceDir };
