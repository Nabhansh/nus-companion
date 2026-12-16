'use strict';

// A failed Groq request, in one sentence the person can act on. Raw provider
// text stays in local diagnostics; the bubble only shows this plain wording.
const NET = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|fetch failed|network|getaddrinfo|socket hang up/i;

function providerName(provider, text) {
  return String(provider || '').toLowerCase() === 'groq' || /groq/i.test(String(text || '')) ? 'Groq' : '';
}

function plainAskError(provider, raw) {
  const text = String((raw && raw.message) || raw || '');
  const name = providerName(provider, text);
  const who = name || 'the AI';
  const head = name || 'The AI';
  const keys = 'Settings > Keys';
  if (/^No AI is set up/i.test(text)) return text;
  if (/no_ai/i.test(text)) return 'No AI is set up yet. Add a Groq key in ' + keys + '.';
  if (/aborted|AbortError/i.test(text)) return 'Stopped.';
  if (NET.test(text)) return 'I could not reach ' + who + '. Check your internet and ask again.';
  if (/\b429\b|RESOURCE_EXHAUSTED|quota|rate.?limit|too many requests/i.test(text)) return head + ' hit its usage limit. Wait a minute and ask again.';
  if (/\b50[234]\b|\b529\b|UNAVAILABLE|overloaded|high demand|temporarily/i.test(text)) return head + ' is busy right now. Ask again in a few seconds.';
  if (/timed? ?out|deadline/i.test(text)) return head + ' took too long to answer. Ask again.';
  if (/API key not valid|API_KEY_INVALID|invalid.{0,12}(api.?)?key|authentication|unauthori[sz]ed|\b401\b/i.test(text)) {
    return head + ' did not accept your key. Check it in ' + keys + '; the Test button there says what is wrong.';
  }
  if (/PERMISSION_DENIED|SERVICE_DISABLED|forbidden|\b403\b/i.test(text)) return head + ' refused this key. Check it in ' + keys + '.';
  if (/location|region|not supported in your/i.test(text)) return "Groq's key does not work where you are. Check the Groq console for availability.";
  if (/\b404\b|\b410\b|not found|no longer available|end of life/i.test(text)) return head + ' no longer offers the model Madara asked for. Ask again later.';
  if (/SAFETY|blocked|content policy|refus/i.test(text)) return head + ' would not answer that one. Try asking another way.';
  if (/incomplete model reply|max_tokens|MAX_TOKENS/i.test(text)) return 'The answer got cut off. Ask again, or ask for less at once.';
  if (/empty reply/i.test(text)) return head + ' sent back nothing. Ask again.';
  return 'Something went wrong getting an answer from ' + who + '. Ask again, and if it keeps happening, tell Pranav from the Feedback button.';
}

function ownKeyStuck(provider, raw) {
  if (String(provider || '').toLowerCase() !== 'groq') return false;
  const text = String((raw && raw.message) || raw || '');
  if (!text || /aborted|AbortError/i.test(text)) return false;
  if (/^No AI is set up|no_ai/i.test(text)) return true;
  if (/\b429\b|RESOURCE_EXHAUSTED|quota|rate.?limit|too many requests/i.test(text)) return true;
  if (NET.test(text)) return false;
  if (/\b50[234]\b|\b529\b|UNAVAILABLE|overloaded|high demand|temporarily|timed? ?out|deadline/i.test(text)) return false;
  return /API key not valid|API_KEY_INVALID|invalid.{0,12}(api.?)?key|authentication|unauthori[sz]ed|\b401\b|PERMISSION_DENIED|SERVICE_DISABLED|forbidden|\b403\b|location|region|not supported in your|\b404\b|\b410\b|not found|no longer available|end of life/i.test(text);
}

module.exports = { plainAskError, providerName, ownKeyStuck };
