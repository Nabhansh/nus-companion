# Madara Companion

Madara Companion is a Windows desktop app, with a beta for Apple Silicon Macs. The Knot sits on your screen: ask about the current window by voice or text, get a walkthrough, or ask it to act in an app.

## Download

Download the Windows installer or Mac beta from the [Madara Companion GitHub releases](https://github.com/Nabhansh/Madara-companion/releases). Installation notes are in [setup/windows.md](setup/windows.md) and [setup/macos.md](setup/macos.md).

## AI answers

Madara uses Groq's API directly at `https://api.groq.com/openai/v1`. Add your Groq API key in the app's Settings. Madara stores it with Electron `safeStorage` using the operating system's protected storage. If encryption is unavailable, the key is kept only for the current run and is not written in plaintext.

Speech recognition, speech output, screen reading, and local notes search run on the computer. Madara sends the question and, when needed, a screenshot to Groq to answer.

## Build from source

```sh
npm install
npm run setup:voice
npm run setup:whisper
npm run setup:embed
npm run start:companion
```

`npm run setup:voice` downloads the pinned Kokoro Fable TTS model into `vendor/voice`. `npm run setup:whisper` separately downloads the Windows whisper.cpp binaries and Whisper model for speech recognition. Both provisioning scripts run on Fedora as well as Windows.

`npm run dist:companion` provisions the TTS, Whisper, and embedding assets, renders the fixed Fable WAV lines, checks every required resource, and builds the Windows installer with the project's local electron-builder. On Fedora, Wine is required by electron-builder for the Windows NSIS target. The app icon is read from `build/`.

## Licence

The code in this repository is Apache-2.0. Third-party components and their licences are listed in [THIRD-PARTY.md](THIRD-PARTY.md).
