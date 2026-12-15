# Install Nūs Companion on macOS

The Mac beta supports Apple Silicon (M1 or newer) on macOS 12 or newer.

1. Download `Nus-Companion-mac-arm64.dmg` from the [latest GitHub release](https://github.com/Nabhansh/nus-companion/releases/latest).
2. Open the disk image and drag **Nus Companion** into **Applications**.
3. Open the app. If macOS blocks it because it is not notarized, use **System Settings → Privacy & Security → Open Anyway** after confirming the app came from the official release page.
4. Add your Groq API key in **Settings → Keys**. Nūs uses the key to send questions to Groq. The key is protected with macOS secure storage.
5. Hold **Control+Option+Space**, speak, and release to create an editable draft in the island. Press **Enter** to submit it. You can also click the Knot and type.
6. Allow microphone, screen recording, and Accessibility access when macOS asks for them.

If a key cannot be saved securely on the current system, Nūs keeps it only until the app closes and does not write it in plaintext.

The Mac beta does not yet update itself. Download a newer build from the [Nūs Companion releases](https://github.com/Nabhansh/nus-companion/releases) page to update.
