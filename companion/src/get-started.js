// The key helpers that outlived Get started: the Groq key shape check, the
// plain-words provider errors Settings shows, and the answer source. The first
// screen of a new install is the tour now (companion/src/tour.js).
//
// Pure Node, no Electron.

// A Groq key from https://console.groq.com. Groq keys start with "gsk_".
const GROQ_CONSOLE_URL = 'https://console.groq.com';
function groqKeyShape(raw) {
  const key = String(raw || '').trim().replace(/^["']|["']$/g, '');
  if (!key) return { ok: false, key, message: 'Paste a key from the Groq console here.' };
  if (/\s/.test(key)) return { ok: false, key, message: 'That has spaces in it. Copy only the key, it is one word that starts with gsk_.' };
  if (!/^gsk_/.test(key)) return { ok: false, key, message: 'That does not look like a Groq key. It starts with gsk_. Copy it again from the Groq console.' };
  if (!/^gsk_[0-9A-Za-z]+$/.test(key) || key.length < 20) return { ok: false, key, message: 'That key looks cut off. Copy the whole key again from the Groq console.' };
  return { ok: true, key, message: '' };
}

// Apple review fix 4: one sentence a person can act on, never provider JSON.
// The raw text stays available behind "Details" (scrubbed of the key by the host).
function plainKeyError(provider, raw) {
  const text = String(raw || '');
  const net = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|fetch failed|network|getaddrinfo|socket hang up/i;
  if (provider === 'groq') {
    if (/no key/i.test(text)) return 'Paste a key from the Groq console here.';
    if (net.test(text)) return 'Madara could not reach Groq. Check your internet, then paste the key again.';
    if (/\b400\b|invalid api key|INVALID_ARGUMENT/i.test(text)) return 'Groq did not accept this key. Copy it again from the Groq console; it starts with gsk_.';
    if (/expired/i.test(text)) return 'This key has expired. Make a new one in the Groq console and paste it here.';
    if (/RESOURCE_EXHAUSTED|quota|rate limit|\b429\b/i.test(text)) return 'This key is out of free asks for now. Try again in a minute, or tomorrow.';
    if (/PERMISSION_DENIED|SERVICE_DISABLED|not been used|disabled|\b403\b/i.test(text)) return 'This key cannot use Groq yet. Make the key in the Groq console, and paste that one.';
    if (/location|region|not supported/i.test(text)) return 'Groq does not offer keys where you are.';
    return 'That key did not work. Copy it again from the Groq console and paste it here.';
  }
  return 'That did not work. Try again.';
}

// Which answer source is ready: the person's Groq key.
function answerSource({ keys = {} } = {}) {
  if (keys.groq) return 'groq';
  return null;
}

const SOURCE_LABELS = { groq: 'Groq' };

module.exports = { GROQ_CONSOLE_URL, SOURCE_LABELS, groqKeyShape, plainKeyError, answerSource };
