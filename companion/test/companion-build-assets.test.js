'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { inspect } = require('../../scripts/check-companion-build-assets');
const { inspectTtsAssets, MODEL, REQUIRED_FILES } = require('../../scripts/tts-voice-assets');
const pkg = require('../../package.json');
const lock = require('../../package-lock.json');
const { wantedLines } = require('../../scripts/make-voice-lines');
const { fileName, voiceKeyOf } = require('../src/voice/lines');
const { VOICES, DEFAULT_VOICE } = require('../src/voice');
const { pcmToWav } = require('../src/wav');

function put(file, data = 'resource') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

function root() { return fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-build-assets-')); }

test('the Windows asset check identifies missing resources and their setup command', () => {
  const dir = root();
  const missing = inspect(dir);
  assert.ok(missing.some((m) => m.item.includes('model.onnx') && m.command === 'npm run setup:voice'));
  assert.ok(missing.some((m) => m.item.includes('voice-lines') && m.command === 'npm run voice:lines'));
  assert.ok(missing.some((m) => m.item.includes('whisper-cli.exe') && m.command === 'npm run setup:whisper'));
  assert.ok(missing.some((m) => m.item.includes('sherpa-onnx-win-x64') && m.command === 'npm run setup:win:tts-runtime'));
  assert.ok(missing.some((m) => m.item.includes('model_quantized.onnx') && m.command === 'npm run setup:embed'));
});

test('the Windows asset check accepts complete Fable, WAV, Whisper, and embedding resources', () => {
  const dir = root();
  const vendor = path.join(dir, 'vendor');
  const modelDir = path.join(vendor, 'voice', MODEL.folder);
  for (const name of REQUIRED_FILES) put(path.join(modelDir, name));
  put(path.join(modelDir, 'espeak-ng-data', 'phontab'));

  const voice = VOICES[DEFAULT_VOICE];
  const key = voiceKeyOf(DEFAULT_VOICE, voice);
  const lines = wantedLines();
  const pcm = Buffer.alloc(24000);
  put(path.join(vendor, 'voice-lines', 'lines.json'), JSON.stringify({ voice: key, lines: lines.length }));
  for (const line of lines) put(path.join(vendor, 'voice-lines', fileName(key, line)), pcmToWav(pcm, 24000));
  put(path.join(vendor, 'whisper', 'whisper-cli.exe'));
  put(path.join(vendor, 'whisper-models', 'ggml-base.en-q5_1.bin'));
  const runtime = path.join(dir, 'node_modules', 'sherpa-onnx-win-x64');
  put(path.join(runtime, 'package.json'), JSON.stringify({ name: 'sherpa-onnx-win-x64', version: require('../../package.json').optionalDependencies['sherpa-onnx-win-x64'] }));
  put(path.join(runtime, 'sherpa-onnx.node'), 'native-addon-fixture');
  put(path.join(vendor, 'embed-models', 'all-MiniLM-L6-v2', 'model_quantized.onnx'));
  put(path.join(vendor, 'embed-models', 'all-MiniLM-L6-v2', 'vocab.txt'));

  const wakeModel = path.join(vendor, 'wake-word', 'wake-word-model');
  for (const name of ['encoder-epoch-12-avg-2-chunk-16-left-64.onnx', 'decoder-epoch-12-avg-2-chunk-16-left-64.onnx', 'joiner-epoch-12-avg-2-chunk-16-left-64.onnx', 'tokens.txt', 'keywords.txt']) {
    put(path.join(wakeModel, name));
  }

  assert.deepEqual(inspectTtsAssets(path.join(vendor, 'voice')).missing, []);
  assert.deepEqual(inspect(dir), []);
});

test('the Windows installer maps Fable data and rendered WAV lines to extraResources', () => {
  const config = require('../../electron-builder.companion.config');
  const resources = config.win.extraResources;
  const voice = resources.find((r) => r.from === path.join('vendor', 'voice', MODEL.folder) && r.to === path.join('voice', MODEL.folder));
  const lines = resources.find((r) => r.from === 'vendor/voice-lines' && r.to === 'voice-lines');
  assert.ok(voice, 'Kokoro model directory is copied outside the asar');
  assert.ok(lines, 'prerendered WAV directory is copied outside the asar');
  for (const name of ['model.onnx', 'voices.bin', 'tokens.txt', 'lexicon-gb-en.txt', 'lexicon-us-en.txt', 'LICENSE', 'espeak-ng-data/**']) assert.ok(voice.filter.includes(name), name);
  assert.deepEqual(lines.filter, ['*.wav', 'lines.json']);
  const wake = resources.find((r) => r.from === path.join('vendor', 'wake-word', 'wake-word-model') && r.to === path.join('wake-word'));
  assert.ok(wake, 'wake-word model directory is copied outside the asar');
  for (const name of ['*.onnx', 'tokens.txt', 'keywords.txt']) assert.ok(wake.filter.includes(name), name);
  assert.ok(config.asarUnpack.includes('node_modules/sherpa-onnx-win-x64/**'), 'the Windows sherpa addon is unpacked for native loading');
  // extraResources are already outside the ASAR, so the wake-word model needs
  // no asarUnpack entry (the obsolete resources/wake-word-model/** entry was removed).
  assert.ok(!config.asarUnpack.some((p) => p.includes('wake-word-model')), 'no obsolete wake-word asarUnpack entry');
});

test('TTS provisioning uses the pinned app model, and Windows gets its locked sherpa runtime', () => {
  const setupVoice = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'setup-voice.js'), 'utf8');
  assert.match(setupVoice, /sha256File\(ARCHIVE\)/);
  assert.match(setupVoice, /await extract\(ARCHIVE, unpack\)/);
  assert.match(setupVoice, /inspectTtsAssets\(unpack\)/);

  const setupWinRuntime = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'setup-win-tts-runtime.js'), 'utf8');
  const win = lock.packages['node_modules/sherpa-onnx-win-x64'];
  assert.equal(pkg.optionalDependencies['sherpa-onnx-win-x64'], win.version);
  assert.match(setupWinRuntime, /meta\.resolved/);
  assert.match(setupWinRuntime, /meta\.integrity/);
  assert.ok(pkg.scripts['prepare:companion'].includes('npm run setup:win:tts-runtime'));

  assert.ok(pkg.scripts['prepare:companion'].includes('npm run setup:wake-word'), 'wake-word provisioning runs before packaging');

  const setupWhisper = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'setup-whisper.js'), 'utf8');
  assert.match(setupWhisper, /require\('adm-zip'\)/);
  assert.doesNotMatch(setupWhisper, /process\.platform !== 'win32'/, 'Windows Whisper assets can be provisioned on Fedora');
  assert.ok(pkg.scripts['setup:whisper'].includes('setup-whisper.js'));
});
