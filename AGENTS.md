# Agents working on the Nūs Companion

## NVIDIA NIM (sole AI provider)
- Base URL: https://integrate.api.nvidia.com/v1 (OpenAI Chat Completions compatible)
- Model: nvidia/nemotron-3.5-super-vl-120b-a12b (smart tier / fast tier)
- Key: per-user NVIDIA API key (`gsk-...`) from integrate.api.nvidia.com, entered in Settings, Keys and stored encrypted via Electron safeStorage (Linux: Secret Service/GNOME Keyring/libsecret)
- Env override: NVIDIA_API_KEY / NVIDIA_API_BASE_URL
- The provider is hard-coded to `nvidia` in `companion/src/store.js` (validProviders = ['nvidia']) and `companion/src/llm.js` (only the nvidia branch remains). There is no third-party AI provider, no gate, no paywall.
- Errors: 401/403 from NVIDIA point to integrate.api.nvidia.com and the required NVIDIA key prefix; shown in `companion/src/ask-error.js`
- Never print or log a key

## Where things live in this repo
- AI provider: `companion/src/llm.js` (createLLM, streamOpenAI, streamUntilIdle, groqArgs), `companion/src/store.js` (DEFAULTS.provider = 'groq'), `companion/src/ask-error.js` (Groq-focused error words)
- Settings UI: `companion/home/index.html` (groq key row + Claude Code detection), `companion/home/home.js` (key loop only ['groq'])
- The start-up gate, the paywall, the Top up button, the third-party app token, and the third-party AI folder are all removed.

## Fedora Linux
- Tested on Windows 10/11 x64, Node 22.23.2, npm 10.9.8
- `npm run dist:companion:win` builds the NSIS installer and a portable build (x64) via `electron-builder.companion.config.js` (Windows target only)
- The old third-party credential at the third-party config path is no longer used or created

## Build commands
- `npm install`
- `npm run setup:embed` (fetches the all-MiniLM-L6-v2 int8 ONNX embedding model)
- `npm run setup:voice` (whisper.cpp binaries + kokoro voice files)
- `npm test`
- `npm run start:companion`
- `npm run dist:companion:win` (NSIS installer + portable, x64)
- `npm run dist:check:companion`
