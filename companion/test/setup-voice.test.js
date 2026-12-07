'use strict';
// scripts/setup-voice.js: provisions whisper.cpp Windows binaries into vendor/voice.
//
// These tests are hermetic: they never download the whisper binary or model.
// download() and extractZip() are injected, and voiceDir/modelDir point at temp
// folders, so nothing is written to the real vendor/ directory.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setupVoice } = require('../../scripts/setup-voice');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nus-setup-voice-'));
}

test('non-Windows platforms skip without downloading or extracting', async () => {
  const res = await setupVoice({ platform: 'darwin' });
  assert.equal(res.skipped, true, 'skips on macOS');
});

test('extraction failure cleans up the temp archive and unpack directory', async () => {
  const voiceDir = tmpDir();
  const modelDir = tmpDir();
  let extracted = false;
  await assert.rejects(
    () =>
      setupVoice({
        platform: 'win32',
        voiceDir,
        modelDir,
        download: () => {},
        extractZip: () => {
          extracted = true;
          throw new Error('boom');
        },
      }),
    /boom/
  );
  assert.equal(extracted, true, 'extraction was attempted');
  assert.ok(
    !fs.existsSync(path.join(voiceDir, '_unpack')),
    'unpack directory removed after failed extraction'
  );
  assert.ok(
    !fs.existsSync(path.join(voiceDir, 'whisper-bin-x64.zip')),
    'downloaded zip removed after failed extraction'
  );
});

test('nested executable is discovered and flattened alongside whisper-server.exe', async () => {
  const voiceDir = tmpDir();
  const modelDir = tmpDir();
  await setupVoice({
    platform: 'win32',
    voiceDir,
    modelDir,
    download: () => {},
    extractZip: (_zipPath, into) => {
      // The release ZIP may nest binaries in a subfolder.
      const sub = path.join(into, 'whisper-bin-x64', 'bin');
      fs.mkdirSync(sub, { recursive: true });
      fs.writeFileSync(path.join(sub, 'whisper-cli.exe'), 'cli');
      fs.writeFileSync(path.join(sub, 'whisper-server.exe'), 'server');
      fs.writeFileSync(path.join(sub, 'some.dll'), 'dll');
    },
  });
  assert.ok(fs.existsSync(path.join(voiceDir, 'whisper-cli.exe')), 'cli flattened to voice dir');
  assert.ok(
    fs.existsSync(path.join(voiceDir, 'whisper-server.exe')),
    'whisper-server.exe retained'
  );
  assert.ok(fs.existsSync(path.join(voiceDir, 'some.dll')), 'dll retained');
  assert.ok(!fs.existsSync(path.join(voiceDir, '_unpack')), 'unpack directory removed');
});

test('successful provisioning skips download and extraction when binaries are present', async () => {
  const voiceDir = tmpDir();
  const modelDir = tmpDir();
  fs.writeFileSync(path.join(voiceDir, 'whisper-cli.exe'), 'cli');
  fs.writeFileSync(path.join(voiceDir, 'whisper-server.exe'), 'server');
  // Pre-seed the model so the model download is also skipped.
  fs.mkdirSync(modelDir, { recursive: true });
  fs.writeFileSync(path.join(modelDir, 'ggml-base.en-q5_1.bin'), 'model');
  let downloaded = false;
  let extracted = false;
  const res = await setupVoice({
    platform: 'win32',
    voiceDir,
    modelDir,
    download: () => {
      downloaded = true;
    },
    extractZip: () => {
      extracted = true;
    },
  });
  assert.equal(res.skipped, false);
  assert.equal(downloaded, false, 'download skipped when binaries present');
  assert.equal(extracted, false, 'extraction skipped when binaries present');
});
