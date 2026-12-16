#!/usr/bin/env node
'use strict';

// Fedora's npm install has the Linux sherpa-onnx addon needed to render the
// Fable WAVs. Windows installers also need sherpa-onnx-win-x64, an optional
// platform package which npm omits on Linux. Stage the exact locked npm package
// without replacing Fedora's runtime or changing package-lock.json.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PACKAGE = 'sherpa-onnx-win-x64';
const lock = require(path.join(ROOT, 'package-lock.json'));
const meta = lock.packages && lock.packages['node_modules/' + PACKAGE];
if (!meta || !meta.resolved || !meta.integrity || !meta.version) {
  throw new Error('package-lock.json has no pinned Windows sherpa-onnx package; run npm install to refresh the lockfile.');
}
const TARGET = path.join(ROOT, 'node_modules', PACKAGE);
const ARCHIVE = path.join(ROOT, 'vendor', '.cache', PACKAGE + '-' + meta.version + '.tgz');

function ready() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(TARGET, 'package.json'), 'utf8'));
    const addon = path.join(TARGET, 'sherpa-onnx.node');
    return pkg.name === PACKAGE && pkg.version === meta.version && fs.statSync(addon).isFile() && fs.statSync(addon).size > 0;
  } catch (_) { return false; }
}

async function fetchArchive() {
  if (!meta.resolved.startsWith('https://registry.npmjs.org/')) throw new Error('The locked sherpa-onnx package URL is not the npm registry URL.');
  if (!fs.existsSync(ARCHIVE)) {
    fs.mkdirSync(path.dirname(ARCHIVE), { recursive: true });
    console.log('Downloading locked Windows TTS runtime package ' + PACKAGE + '@' + meta.version);
    const response = await fetch(meta.resolved, { redirect: 'follow' });
    if (!response.ok) throw new Error('Windows TTS runtime download failed: HTTP ' + response.status);
    const bytes = Buffer.from(await response.arrayBuffer());
    const length = Number(response.headers.get('content-length')) || 0;
    if (length && bytes.length !== length) throw new Error('Windows TTS runtime download ended early (' + bytes.length + ' of ' + length + ' bytes).');
    const part = ARCHIVE + '.part';
    fs.writeFileSync(part, bytes);
    fs.renameSync(part, ARCHIVE);
  }
  const [algorithm, expected] = meta.integrity.split('-', 2);
  if (algorithm !== 'sha512' || !expected || crypto.createHash('sha512').update(fs.readFileSync(ARCHIVE)).digest('base64') !== expected) {
    fs.rmSync(ARCHIVE, { force: true });
    throw new Error('Windows TTS runtime archive failed the SHA-512 check from package-lock.json; it was removed.');
  }
}

async function main() {
  if (ready()) {
    console.log('Windows TTS runtime ready: ' + PACKAGE + '@' + meta.version);
    return;
  }
  await fetchArchive();
  const stage = path.join(ROOT, 'node_modules', '.Madara-' + PACKAGE + '-' + process.pid);
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  try {
    execFileSync('tar', ['-xzf', ARCHIVE, '-C', stage, '--strip-components=1'], { stdio: 'inherit' });
    const pkg = JSON.parse(fs.readFileSync(path.join(stage, 'package.json'), 'utf8'));
    const addon = path.join(stage, 'sherpa-onnx.node');
    if (pkg.name !== PACKAGE || pkg.version !== meta.version || !fs.statSync(addon).isFile() || fs.statSync(addon).size === 0) {
      throw new Error('The locked Windows TTS runtime archive has an unexpected package layout.');
    }
    fs.rmSync(TARGET, { recursive: true, force: true });
    fs.renameSync(stage, TARGET);
    fs.rmSync(ARCHIVE, { force: true });
    console.log('Windows TTS runtime ready: ' + TARGET);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (require.main === module) main().catch((err) => {
  for (const dir of [path.dirname(ARCHIVE), path.join(ROOT, 'vendor')]) {
    try { fs.rmdirSync(dir); } catch (_) { /* retain any existing assets */ }
  }
  console.error(err.message || err);
  process.exit(1);
});
module.exports = { main, ready, TARGET };
