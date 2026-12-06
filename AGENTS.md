# Agents working on the Nūs Companion

## NVIDIA NIM (sole AI provider)
- Base URL: https://integrate.api.nvidia.com/v1 (OpenAI Chat Completions compatible)
- Model: nvidia/nemotron-3.5-super-vl-120b-a12b (vision-capable; needs `reasoning_effort: 'none'`)
- Key: per-user NVIDIA API key (`nvapi-...`) from build.nvidia.com, entered in Settings, Keys and stored encrypted via Electron safeStorage (Linux: Secret Service/GNOME Keyring/libsecret)
- Env override: NVIDIA_API_KEY / NVIDIA_API_BASE_URL
- The provider is hard-coded to `nvidia` in `companion/src/store.js` (validProviders = ['nvidia']) and `companion/src/llm.js` (only the nvidia branch remains). There is no third-party AI provider, no gate, no paywall.
- Errors: 401/403 from NVIDIA point to build.nvidia.com and the `nvapi-` key prefix; shown in `companion/src/ask-error.js`
- Never print or log a key

## Where things live in this repo
- AI provider: `companion/src/llm.js` (createLLM, streamOpenAI, streamUntilIdle, nvidiaArgs), `companion/src/store.js` (DEFAULTS.provider = 'nvidia'), `companion/src/ask-error.js` (NVIDIA-focused error words)
- Settings UI: `companion/home/index.html` (typesafe/nvidia key rows + Claude Code detection), `companion/home/home.js` (key loop only ['typesafe','nvidia'])
- The start-up gate, the paywall, the Top up button, the third-party app token, and the third-party AI folder are all removed.

## Fedora Linux
- Tested on Fedora 45, Wayland, Node 22.23.2, npm 10.9.8
- Electron may need ozone/wayland flags (`--ozone-platform-hint=auto`, `--enable-features=WaylandWindowDecorations`) when running under Wayland
- `npm run dist:companion:linux` builds an AppImage and an RPM (x64) via `electron-builder.companion.config.js` (linux target: AppImage + RPM)
- The old third-party credential at the third-party config path is no longer used or created

## Build commands
- `npm install`
- `npm run setup:embed` (fetches the all-MiniLM-L6-v2 int8 ONNX embedding model)
- `npm run setup:voice` (whisper.cpp binaries + kokoro voice files)
- `npm test`
- `npm run start:companion`
- `npm run dist:companion:linux` (AppImage + RPM)
- `npm run dist:check:companion`
