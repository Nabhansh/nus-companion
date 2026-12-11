const base = require('./electron-builder.config.js');
const path = require('path');
// No third-party AI build: there is no gate, no third-party provider, and the folder and
// the app token stay out of the installer.
const THIRD_PARTY_AI = false;
// Windows x64 is the only build target. Keep only the Windows ONNX Runtime and
// sherpa-onnx native binaries in the asar; macOS and Linux binaries stay out.
const ONNX_KEEP = ['!node_modules/onnxruntime-node/bin/napi-v*/darwin/**', '!node_modules/onnxruntime-node/bin/napi-v*/linux/**', '!node_modules/onnxruntime-node/bin/napi-v*/win32/arm64/**',
  // CPU only: the GPU (DirectML) libraries are not loaded for this model.
  '!node_modules/onnxruntime-node/bin/napi-v*/win32/x64/DirectML.dll', '!node_modules/onnxruntime-node/bin/napi-v*/win32/x64/dx*.dll'];
module.exports = {
  appId: 'com.nus.companion',
  productName: 'Nus Companion',
  copyright: base.copyright,
  extraMetadata: { name: 'nus-companion', version: '0.1.41', main: 'src/main-companion.js',
    description: 'Nūs Companion: the Knot that hears you and acts, on its own.' },
  directories: { output: 'dist-companion', buildResources: 'build' },
  // companion/** carries companion/src/stats.js (anonymous usage stats, plain
  // fetch, no SDK); @supabase and electron-updater stay out of this build.
  // src/license.js (no requires) reads the optional account's plan.
  files: ['companion/**/*', 'src/main-companion.js', 'src/ai.js', 'src/claude-pool.js', 'src/secrets.js', 'src/stt-local.js', 'src/whisper-server.js',
    'src/crash.js', 'src/quit-guard.js', 'src/autostart.js', 'src/db.js', 'src/license.js', 'package.json',
    '!**/*.test.js', '!**/*.bak-*', '!companion/test/**', '!docs/**', '!scripts/**', '!supabase/**',
    // Developer-only checks and the unused 3D Knot stay out of the asar.
    '!companion/verify-focus-guard.cjs', '!companion/renderer/knot3d.js', '!companion/installer/**',
    // The Mac's Hands helper ships compiled (Resources/hands), never as source; it is not part of a Windows build.
    '!companion/src/mac/**',
    '!renderer/**', '!src/config.js', '!electron-builder*.config.js',
    '!node_modules/@supabase/**', '!node_modules/electron-updater/**',
    // Local embeddings (companion/src/recall/embed.js): Windows x64 runtime only.
    ...ONNX_KEEP,
    // The Mac sherpa-onnx native and the Mac Hands helper stay out of the Windows build.
    '!node_modules/sherpa-onnx-darwin-arm64/**', '!node_modules/sherpa-onnx-linux-x64/**',
    '!companion/src/mac/**'],
  // The voice runtime (sherpa-onnx, N-API) must sit on disk, not inside the asar, to load.
  // Windows unpacks its own sherpa-onnx native addon and shared libraries.
  asarUnpack: ['node_modules/onnxruntime-node/**', 'node_modules/sherpa-onnx-node/**', 'node_modules/sherpa-onnx-win-x64/**', 'companion/src/voice/engine-worker.js', 'companion/src/voice/parakeet-worker.js', 'companion/src/win/ocr.ps1'],
  win: {
    target: base.win.target, icon: 'build/icon.ico', artifactName: 'Nus-Companion-Setup.${ext}',
    extraResources: [...base.win.extraResources,
      { from: 'companion/src/reflex', to: 'win', filter: ['hands.ps1'] },
      // Fable, the Knot's own voice (Kokoro v1.0 via sherpa-onnx, Apache-2.0; espeak-ng-data is
      // GPL-3.0, see THIRD-PARTY.md), so the first word is Fable with no download. The English files only.
      { from: 'vendor/voice/kokoro-multi-lang-v1_0', to: 'voice/kokoro-multi-lang-v1_0', filter: ['model.onnx', 'voices.bin', 'tokens.txt', 'lexicon-gb-en.txt', 'lexicon-us-en.txt', 'LICENSE', 'espeak-ng-data/**'] },
      // The Knot's fixed lines in Fable, made at build time (scripts/make-voice-lines.js, which
      // dist:companion:win runs first), so a new install makes none of them on its own processor.
      { from: 'vendor/voice-lines', to: 'voice-lines', filter: ['*.wav', 'lines.json'] },
      // Windows whisper.cpp binaries (setup:voice), spawned as a real exe outside the asar.
      { from: 'vendor/whisper', to: 'whisper', filter: ['**/*'] },
      { from: 'vendor/whisper-models', to: 'whisper-models', filter: ['ggml-base.en-q5_1.bin'] },
      // all-MiniLM-L6-v2, int8 ONNX (Apache-2.0): search by meaning. npm run setup:embed fetches it.
      { from: 'vendor/embed-models', to: 'embed-models', filter: ['all-MiniLM-L6-v2/model_quantized.onnx', 'all-MiniLM-L6-v2/vocab.txt'] }],
  },
  portable: { artifactName: 'Nus-Companion-Portable.${ext}' },
  // 0.1.38: on uninstall (never on an update), one anonymous app_exit {reason: uninstall}
  // row and the site's one question. companion/installer/uninstall.nsh.
  nsis: { ...base.nsis, shortcutName: 'Nus Companion', uninstallDisplayName: 'Nūs Companion', include: 'companion/installer/uninstall.nsh' },
  // afterPack hook: placeholder for any post-packaging steps (code signing,
  // extra resource copying, etc.). Kept as a no-op today so unsigned Windows
  // builds ship without SmartScreen signature complaints.
  afterPack: function () {},
  publish: [{ provider: 'github', owner: 'Nabhansh', repo: 'nus-companion' }],
};
