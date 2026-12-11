# Nūs Companion

Ask about your screen by voice or text. The Knot points, guides and can act.

![The first run: Nūs opens Notepad and types a hello, then the Knot says hi from the corner of the screen](https://raw.githubusercontent.com/Nabhansh/nus-companion/main/docs/first-run.png)

The first time you start it, Nūs opens Notepad, types this, and the Knot says
hello from the corner of your screen.

The Nūs Companion is a Windows app (Electron). The Knot sits on your screen.
Hold Ctrl+Alt and ask about what you see, and it answers, points at the right
place, walks you through it step by step, or does it for you with Hands.

## Get it

Download the installer from the
[latest release](https://github.com/Nabhansh/nus-companion/releases/latest),
or from https://nabhansh.github.io/nus.
Windows 10 and 11, x64. The installer is not code-signed yet, so Windows
SmartScreen may ask you to confirm.

## Who answers

Groq API (https://api.groq.com/openai/v1, model
llama-3.3-70b-versatile), using your own Groq API key
(`gsk-...`) from console.groq.com. Enter it in Settings, Keys. Speech to
text, text to speech and search over your own notes run on this computer.

## What Nūs collects

Anonymous usage stats (an install id, the version, which features are used,
no content). You can turn them off in Settings.

## Build from source

```
npm install
npm run setup:voice
npm run setup:embed
npm run start:companion
```

`npm run setup:voice` downloads the whisper.cpp Windows binaries
(vendor/whisper) and sets up the Windows speech pipeline. It only runs on
Windows (`setup-voice.js` exits on other platforms).

`npm run dist:companion:win` builds the NSIS installer (and a portable build)
for Windows 10/11 x64 in `dist-companion/`. It first generates the Knot's
fixed voice lines (vendor/voice-lines), then runs electron-builder against
electron-builder.companion.config.js (Windows target only).

## Licence

Apache-2.0 for the code in this repo. "Nūs" and the Knot are trademarks of
Pranav Desu. Third-party parts are listed in `THIRD-PARTY.md`.
