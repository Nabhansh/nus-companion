# Madara Companion development notes

## AI service

- Groq is the only AI service used by the app.
- Requests go directly to `https://api.groq.com/openai/v1` using Groq model IDs.
- Store the user's Groq API key through Electron `safeStorage`; never print or log it.
- The OpenAI SDK is used only as a client for Groq's compatible protocol. Do not add another provider, key field, or provider selector.
- User setup must not require an account or subscription with another service.

## Island voice flow

- Ctrl+Alt accumulates speech into one editable draft in the island.
- Releasing Ctrl+Alt only ends the draft capture. Enter submits it once; Shift+Enter inserts a newline.
- Do not execute commands or start AI requests before Enter.

## Updates

- The GitHub release repository is `Nabhansh/Madara-companion`.
- Keep Ed25519 signature verification enabled. Signed-channel installation stays disabled until a release build supplies a configured channel URL and its matching public key.
