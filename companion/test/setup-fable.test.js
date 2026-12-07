'use strict';
// scripts/setup-fable.js: provisions the Kokoro "Fable" voice model into
// vendor/voice/kokoro-multi-lang-v1_0 for the Windows release build.
//
// These tests never download the 349 MB model: install behaviour is driven by an
// injected fake createVoice, and the real createVoice is only pointed at temp
// dirs holding stub files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..', '..');
const { setupFable } = require(path.join(root, 'scripts', 'setup-fable.js'));
const voiceModule = require(path.join(root, 'companion', 'src', 'voice'));
const realCreateVoice = voiceModule.createVoice;

const FOLDER = 'kokoro-multi-lang-v1_0';

// A fake createVoice returning a voice object whose install state we control.
function fakeVoiceFactory({ installed = false, installShouldThrow = false } = {}) {
  let installCalls = 0;
  let current = installed;
  const voice = {
    status: () => ({ installed: current, voice: 'fable', label: 'Fable', available: ['fable'], downloading: null, modelBytes: 0 }),
    install: async () => {
      installCalls++;
      if (installShouldThrow) throw new Error('install refused');
      current = true;
      return voice.status();
    },
    close: () => {},
  };
  return { voice, installCalls: () => installCalls };
}

test('missing Fable model is not installed and install is attempted', async () => {
  const { voice, installCalls } = fakeVoiceFactory({ installed: false, installShouldThrow: true });
  await assert.rejects(
    () => setupFable({ createVoice: () => voice }),
    /install refused/,
    'setup:fable attempts install when the model is missing'
  );
  assert.equal(installCalls(), 1, 'install was attempted for the missing model');
});

test('existing complete Fable model skips the download (install not called)', async () => {
  const { voice, installCalls } = fakeVoiceFactory({ installed: true });
  const st = await setupFable({ createVoice: () => voice });
  assert.equal(st.installed, true, 'reports installed');
  assert.equal(installCalls(), 0, 'no download when the complete model is already present');
});

test('successful installation marks the model installed', async () => {
  const { voice, installCalls } = fakeVoiceFactory({ installed: false });
  const st = await setupFable({ createVoice: () => voice });
  assert.equal(st.installed, true, 'installed after a successful install');
  assert.equal(installCalls(), 1, 'install was called exactly once');
});

test('invalid model files (voices.bin without model.onnx) are not installed', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-fable-invalid-'));
  const f = path.join(d, 'voice', FOLDER);
  fs.mkdirSync(f, { recursive: true });
  fs.writeFileSync(path.join(f, 'voices.bin'), 'x'); // deliberately no model.onnx
  const voice = realCreateVoice({ userData: d, settings: { get: () => ({ voice: 'fable' }) }, log: () => {} });
  assert.equal(voice.status().voice, 'fable', 'the Fable settings adapter selects Fable');
  assert.equal(voice.status().installed, false, 'incomplete model files are not treated as installed');
  fs.rmSync(d, { recursive: true, force: true });
});

test('build requires all voice assets and refuses to package without them', () => {
  const cfg = fs.readFileSync(path.join(root, 'electron-builder.companion.config.js'), 'utf8');
  assert.match(cfg, /from: 'vendor\/voice\/kokoro-multi-lang-v1_0'/, 'config bundles the Fable model');
  assert.match(cfg, /from: 'vendor\/voice-lines'/, 'config bundles the shipped voice lines');
  assert.match(cfg, /from: 'vendor\/whisper-models'/, 'config bundles the whisper models');
  assert.match(cfg, /from: 'vendor\/whisper'/, 'config bundles the whisper binaries');

  const mv = fs.readFileSync(path.join(root, 'scripts', 'make-voice-lines.js'), 'utf8');
  assert.match(mv, /npm run setup:fable/, 'make-voice-lines points developers at setup:fable');

  // With no Fable model on this machine, --check must refuse rather than package.
  // make-voice-lines never calls install(), so nothing is downloaded here.
  let status = 0;
  try { execFileSync(process.execPath, [path.join(root, 'scripts', 'make-voice-lines.js'), '--check'], { cwd: root, stdio: 'ignore' }); }
  catch (e) { status = e.status; }
  assert.notEqual(status, 0, 'make-voice-lines --check exits non-zero without the voice on disk');
});

test('setupFable gives createVoice a settings adapter and skips install when already installed', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-fable-adapter-'));
  let installCalled = false;
  try {
    let seenSettings = null;
    const voice = {
      status: () => ({ installed: true, voice: 'fable', label: 'Fable', available: ['fable'], downloading: null, modelBytes: 0 }),
      install: async () => { installCalled = true; throw new Error('install must not be called when already installed'); },
      close: () => {},
    };
    const st = await setupFable({
      createVoice: (opts) => { seenSettings = opts.settings; return voice; },
      userData: d,
      log: () => {},
    });
    assert.equal(st.installed, true, 'reports installed');
    assert.equal(installCalled, false, 'idempotent: install is skipped when the complete model is present');
    assert.equal(seenSettings.get().voice, 'fable', 'createVoice received the Fable settings adapter');
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('setupFable never calls createVoice without a settings object', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-fable-nosettings-'));
  // Mirrors voiceName() in companion/src/voice: it calls settings.get(), so a
  // createVoice that omits settings crashes the provisioning script.
  const strictCreateVoice = (opts) => {
    const voice = opts.settings.get(); // TypeError when setup-fable forgets settings
    return {
      status: () => ({ installed: true, voice: String(voice && voice.voice), label: 'Fable', available: ['fable'], downloading: null, modelBytes: 0 }),
      install: async () => { throw new Error('install must not be called'); },
      close: () => {},
    };
  };
  try {
    const st = await setupFable({ createVoice: strictCreateVoice, userData: d, log: () => {} });
    assert.equal(st.installed, true, 'provisioning completes with the settings adapter');
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('setupFable with the real createVoice skips an installed stub model and downloads nothing', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-fable-setup-real-'));
  const f = path.join(d, 'voice', FOLDER);
  fs.mkdirSync(f, { recursive: true });
  fs.writeFileSync(path.join(f, 'voices.bin'), 'stub-voices-bin');
  fs.writeFileSync(path.join(f, 'model.onnx'), 'stub-model-onnx');
  try {
    const st = await setupFable({ createVoice: realCreateVoice, userData: d, log: () => {} });
    assert.equal(st.installed, true, 'already-installed model is reported installed');
    assert.equal(st.voice, 'fable', 'the Fable settings adapter selects Fable');
    const entries = fs.readdirSync(path.join(d, 'voice'));
    assert.ok(!entries.includes('kokoro-multi-lang-v1_0.tar.bz2'), 'no 349 MB archive is downloaded');
    assert.ok(!entries.some((e) => e.endsWith('.part')), 'no partial download is left behind');
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('real createVoice with the Fable adapter reports a stubbed complete model as installed', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-fable-real-'));
  const f = path.join(d, 'voice', FOLDER);
  fs.mkdirSync(f, { recursive: true });
  fs.writeFileSync(path.join(f, 'voices.bin'), 'stub-voices-bin');
  fs.writeFileSync(path.join(f, 'model.onnx'), 'stub-model-onnx');
  try {
    const voice = realCreateVoice({ userData: d, settings: { get: () => ({ voice: 'fable' }) }, log: () => {} });
    const st = voice.status();
    assert.equal(st.voice, 'fable', 'settings adapter selects Fable');
    assert.equal(st.installed, true, 'complete model files are treated as installed');
    const entries = fs.readdirSync(path.join(d, 'voice'));
    assert.ok(!entries.includes('kokoro-multi-lang-v1_0.tar.bz2') && !entries.some((e) => e.endsWith('.part')), 'nothing was downloaded');
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('real createVoice with the Fable adapter reports an incomplete stub model as not installed', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-fable-real-incomplete-'));
  const f = path.join(d, 'voice', FOLDER);
  fs.mkdirSync(f, { recursive: true });
  fs.writeFileSync(path.join(f, 'voices.bin'), 'x'); // deliberately no model.onnx
  try {
    const voice = realCreateVoice({ userData: d, settings: { get: () => ({ voice: 'fable' }) }, log: () => {} });
    const st = voice.status();
    assert.equal(st.voice, 'fable', 'settings adapter selects Fable');
    assert.equal(st.installed, false, 'incomplete model files are not treated as installed');
    const entries = fs.readdirSync(path.join(d, 'voice'));
    assert.ok(!entries.includes('kokoro-multi-lang-v1_0.tar.bz2') && !entries.some((e) => e.endsWith('.part')), 'no download was attempted');
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});
