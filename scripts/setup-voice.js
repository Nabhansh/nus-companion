// Downloads the whisper.cpp Windows binary and the base English model for local voice.
// Usage: npm run setup:voice [-- --small]
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const WHISPER_TAG = 'b4938';
const BIN_URL = `https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER_TAG}/whisper-bin-x64.zip`;
const MODEL_BASE_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en-q5_1.bin';
const MODEL_SMALL_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en-q5_1.bin';

const root = path.join(__dirname, '..');
const DEFAULT_VOICE_DIR = path.join(root, 'vendor', 'whisper');
const DEFAULT_MODEL_DIR = path.join(root, 'vendor', 'whisper-models');

async function download(url, dest) {
  console.log(`Downloading ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log(`  saved ${dest} (${(buf.length / 1048576).toFixed(1)} MB)`);
}

function findExe(dir) {
  for (const name of ['whisper-cli.exe', 'main.exe']) {
    const stack = [dir];
    while (stack.length) {
      const d = stack.pop();
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (entry.name.toLowerCase() === name) return full;
      }
    }
  }
  return null;
}

// Keep only what the Companion runs: whisper-cli, and whisper-server, which
// keeps the model loaded between asks (src/whisper-server.js). The zip also
// ships benches, tests and demos. DLLs required by the executables are kept.
function prune(dir) {
  const keep = /^(whisper-cli\.exe|whisper-server\.exe|main\.exe|.*\.dll)$/i;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) fs.rmSync(full, { recursive: true, force: true });
    else if (!keep.test(entry.name)) fs.rmSync(full, { force: true });
  }
}

// Extract the whisper.zip archive with Windows' own tar.exe so the build does
// not depend on PowerShell's Expand-Archive (which throws
// "Cannot find an overload for ExtractToDirectory and the argument count: 3"
// on some Windows runners). Arguments are passed separately -- no shell
// command string is constructed. execFileSync throws when the process exits
// non-zero, so a failed extraction surfaces as an error here.
function extractZip(zipPath, into, { run = execFileSync, tar = 'tar.exe' } = {}) {
  fs.mkdirSync(into, { recursive: true });
  run(tar, ['-xf', zipPath, '-C', into], { stdio: 'inherit' });
}

async function setupVoice({
  platform = process.platform,
  voiceDir = DEFAULT_VOICE_DIR,
  modelDir = DEFAULT_MODEL_DIR,
  download: injectDownload,
  extractZip: injectExtract,
} = {}) {
  if (platform !== 'win32') {
    console.error('setup:voice downloads the Windows whisper.cpp build only; the Mac app ships without local voice for now.');
    console.error('On macOS: brew install whisper-cpp, then start Nus with NUS_WHISPER_DIR=$(brew --prefix)/bin and it finds whisper-cli there.');
    return { skipped: true };
  }

  fs.mkdirSync(voiceDir, { recursive: true });
  fs.mkdirSync(modelDir, { recursive: true });

  const zipPath = path.join(voiceDir, 'whisper-bin-x64.zip');
  const unpack = path.join(voiceDir, '_unpack');
  const doExtract = typeof injectExtract === 'function' ? injectExtract : extractZip;

  // A vendor folder from before whisper-server was kept is fetched again.
  if (!findExe(voiceDir) || !fs.existsSync(path.join(voiceDir, 'whisper-server.exe'))) {
    await (injectDownload || download)(BIN_URL, zipPath);
    try {
      fs.rmSync(unpack, { recursive: true, force: true });
      fs.mkdirSync(unpack, { recursive: true });
      doExtract(zipPath, unpack);
      const found = findExe(unpack);
      if (found) {
        for (const entry of fs.readdirSync(path.dirname(found))) {
          const from = path.join(path.dirname(found), entry);
          if (fs.statSync(from).isFile()) fs.renameSync(from, path.join(voiceDir, entry));
        }
      }
    } finally {
      fs.rmSync(unpack, { recursive: true, force: true });
      try { fs.unlinkSync(zipPath); } catch (_) { /* already removed or never written */ }
    }
  }

  prune(voiceDir);
  const exe = findExe(voiceDir);
  if (!exe) throw new Error('whisper binary not found after extract');
  console.log(`Binary ready: ${exe}`);
  if (!fs.existsSync(path.join(voiceDir, 'whisper-server.exe'))) console.warn('whisper-server.exe is not in this release: voice works, without the resident server.');

  const wantSmall = process.argv.includes('--small');
  const modelUrl = wantSmall ? MODEL_SMALL_URL : MODEL_BASE_URL;
  const modelPath = path.join(modelDir, path.basename(new URL(modelUrl).pathname));
  if (!fs.existsSync(modelPath)) await (injectDownload || download)(modelUrl, modelPath);
  console.log(`Model ready: ${modelPath}`);
  console.log('Voice setup complete.');
  return { skipped: false };
}

async function main() {
  await setupVoice();
}

if (require.main === module) {
  main().catch((err) => { console.error(err.message || err); process.exit(1); });
}

module.exports = { setupVoice, download, findExe, prune, extractZip };
