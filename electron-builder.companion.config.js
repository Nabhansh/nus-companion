const base = require('./electron-builder.config.js');

// The Companion is a Windows x64 build. Keep other ONNX platforms and the
// uMadaraed DirectML GPU libraries out of its asar on every build host.
const ONNX_KEEP = [
  '!node_modules/onnxruntime-node/bin/napi-v*/darwin/**',
  '!node_modules/onnxruntime-node/bin/napi-v*/linux/**',
  '!node_modules/onnxruntime-node/bin/napi-v*/win32/arm64/**',
  '!node_modules/onnxruntime-node/bin/napi-v*/win32/x64/DirectML.dll',
  '!node_modules/onnxruntime-node/bin/napi-v*/win32/x64/dx*.dll',
];

module.exports = {
  appId: 'com.Madara.companion',
  productName: 'Madara Companion',
  copyright: base.copyright,
  extraMetadata: {
    name: 'Madara-companion',
    version: '0.1.48',
    main: 'src/main-companion.js',
    description: 'Madara Companion: the Knot that hears you and acts, on its own.',
  },
  directories: { output: 'dist-companion', buildResources: 'build' },
  // companion/** carries anonymous usage stats through plain fetch, with no SDK.
  // electron-updater stays out of this build.
  files: [
    'companion/**/*',
    'src/main-companion.js',
    'src/secrets.js',
    'src/stt-local.js',
    'src/whisper-server.js',
    'src/crash.js',
    'src/quit-guard.js',
    'src/autostart.js',
    'src/db.js',
    'src/license.js',
    'package.json',
    '!**/*.test.js',
    '!**/*.bak-*',
    '!companion/test/**',
    '!docs/**',
    '!scripts/**',
    // Developer-only checks, installer hooks, and the uMadaraed 3D Knot stay out of the asar.
    '!companion/verify-focus-guard.cjs',
    '!companion/renderer/knot3d.js',
    '!companion/installer/**',
    // The Windows build does not use the Mac-specific helper sources.
    '!companion/src/mac/**',
    '!renderer/**',
    '!src/config.js',
    '!electron-builder*.config.js',
    '!node_modules/@supabase/**',
    '!node_modules/electron-updater/**',
    // Local embeddings use the Windows x64 runtime only.
    ...ONNX_KEEP,
  ],
  // Native voice runtimes must sit outside the asar to load.
  asarUnpack: [
    'companion/src/win/ocr.ps1',
    'node_modules/onnxruntime-node/**',
    'node_modules/sherpa-onnx-node/**',
    'node_modules/sherpa-onnx-win-x64/**',
    'companion/src/voice/engine-worker.js',
    'resources/wake-word-model/**',
  ],
  win: {
    target: base.win.target,
    icon: 'build/icon.ico',
    artifactName: 'Madara-Companion-Setup.${ext}',
    extraResources: [
      ...base.win.extraResources,
      { from: 'companion/src/reflex', to: 'win', filter: ['hands.ps1'] },
      // Kokoro Fable data; espeak-ng-data licensing is documented in THIRD-PARTY.md.
      {
        from: 'vendor/voice/kokoro-multi-lang-v1_0',
        to: 'voice/kokoro-multi-lang-v1_0',
        filter: ['model.onnx', 'voices.bin', 'tokens.txt', 'lexicon-gb-en.txt', 'lexicon-us-en.txt', 'LICENSE', 'espeak-ng-data/**'],
      },
      // Pre-rendered Fable lines are made by prepare:companion before packaging.
      { from: 'vendor/voice-lines', to: 'voice-lines', filter: ['*.wav', 'lines.json'] },
      { from: 'vendor/whisper-models', to: 'whisper-models', filter: ['ggml-base.en-q5_1.bin'] },
      {
        from: 'vendor/embed-models',
        to: 'embed-models',
        filter: ['all-MiniLM-L6-v2/model_quantized.onnx', 'all-MiniLM-L6-v2/vocab.txt'],
      },
      // Wake-word model (GigaSpeech) and its tokenized keywords file; kept
      // outside the asar so the sherpa-onnx spotter can load them as real files.
      {
        from: 'vendor/wake-word/wake-word-model',
        to: 'wake-word',
        filter: ['*.onnx', 'tokens.txt', 'keywords.txt'],
      },
    ],
  },
  portable: { artifactName: 'Madara-Companion-Portable.${ext}' },
  nsis: {
    ...base.nsis,
    shortcutName: 'Madara Companion',
    uninstallDisplayName: 'Madara Companion',
    include: 'companion/installer/uninstall.nsh',
  },
  publish: [{ provider: 'github', owner: 'Nabhansh', repo: 'Madara-companion' }],
};
