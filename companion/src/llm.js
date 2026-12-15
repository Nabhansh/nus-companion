const DEBUG = false; // Set to false to disable debug logging
// LLM factory: Groq is the only external AI provider, reached directly (no
// LiteLLM, no middleware). Groq's API is OpenAI-compatible, so the openai SDK
// talks to https://api.groq.com/openai/v1 with `Authorization: Bearer <key>`.
// stream({ system, turns:[{role,text}], imageDataUrl, maxTokens, onToken, signal }) -> Promise<fullText>

function stripDataUrl(dataUrl) {
  const m = /^data:(.+?);base64,(.*)$/s.exec(dataUrl || '');
  return m ? { mime: m[1], b64: m[2] } : null;
}

// idleAfterTextMs: once text has arrived, that long without a new token ends the
// call with the text, so a provider that holds the connection open after the
// last token does not leave the ask hanging.
const LOOKS_FINISHED = /[.!?\])"'`*:;’”…]\s*$|\n\s*$/;
function streamUntilIdle(args, idleMs, stream = streamGroqCompatible) {
  const inner = new AbortController();
  const outer = args.signal;
  let full = '', timer = null, idled = false, waitedOnce = false;
  const onAbort = () => inner.abort();
  if (outer) { if (outer.aborted) inner.abort(); else outer.addEventListener('abort', onAbort, { once: true }); }
  const quiet = () => {
    if (!waitedOnce && !LOOKS_FINISHED.test(full)) { waitedOnce = true; timer = setTimeout(quiet, idleMs); if (timer.unref) timer.unref(); return; }
    idled = true; inner.abort();
  };
  const arm = () => { clearTimeout(timer); timer = setTimeout(quiet, idleMs); if (timer.unref) timer.unref(); };
  const onToken = (d) => { full += d; arm(); if (args.onToken) args.onToken(d); };
  const done = () => { clearTimeout(timer); if (outer) outer.removeEventListener('abort', onAbort); };
  const { idleAfterTextMs: _drop, ...rest } = args;
  return stream({ ...rest, signal: inner.signal, onToken }).then(
    (text) => { done(); if (outer && outer.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; throw e; } return idled ? full : text; },
    (err) => { done(); if (idled && !(outer && outer.aborted) && full) return full; throw err; });
}

// Groq's chat completions stream, OpenAI-shaped: delta.content per chunk.
// The endpoint is pinned to Groq. Tests inject fetch without changing the URL.
const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
async function streamGroq({ apiKey, model, system, turns, imageDataUrl, maxTokens, onToken, signal, fetchImpl }) {
  if (DEBUG) console.log('[DEBUG LLM] streamGroq called', { model, baseURL: GROQ_BASE_URL, hasImage: !!imageDataUrl, maxTokens });
  return streamGroqCompatible({ apiKey, model, system, turns, imageDataUrl, maxTokens, onToken, signal, fetchImpl });
}

// Groq's OpenAI-compatible chat completions stream.
// idleAfterTextMs: once text has arrived, that long of silence ends the call,
// so a stream that hangs after its text still finishes.
async function streamGroqCompatible({ apiKey, model, system, turns, imageDataUrl, maxTokens, onToken, signal, idleAfterTextMs, fetchImpl }) {
  if (idleAfterTextMs > 0) { const { idleAfterTextMs: _drop, ...rest } = { apiKey, model, system, turns, imageDataUrl, maxTokens, onToken, signal, fetchImpl }; return streamUntilIdle(rest, idleAfterTextMs); }
  if (DEBUG) console.log('[DEBUG LLM] Groq stream called', { model, hasImage: !!imageDataUrl, maxTokens });
  const CompatibleClient = require('openai');
  const client = new CompatibleClient({ apiKey, baseURL: GROQ_BASE_URL, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  const messages = [{ role: 'system', content: system }];
  turns.forEach((t, i) => {
    const last = i === turns.length - 1;
    if (last && imageDataUrl && t.role === 'user') {
      messages.push({ role: 'user', content: [
        { type: 'text', text: t.text },
        { type: 'image_url', image_url: { url: imageDataUrl } }
      ] });
    } else {
      messages.push({ role: t.role, content: t.text });
    }
  });
  if (DEBUG) console.log('[DEBUG LLM] Groq sending request with messages count:', messages.length);
  try {
    // signal: a stop (Esc, "stop") closes the stream instead of letting the reply run to completion.
    const stream = await client.chat.completions.create({ model, messages, stream: true, max_tokens: maxTokens }, signal ? { signal } : undefined);
    let full = '';
    for await (const part of stream) {
      if (signal && signal.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
      const d = part.choices && part.choices[0] && part.choices[0].delta && part.choices[0].delta.content;
      if (d) { full += d; onToken(d); }
    }
    if (DEBUG) console.log('[DEBUG LLM] Groq stream finished successfully, total length:', full.length);
    return full;
  } catch (err) {
    if (DEBUG) console.error('[DEBUG LLM] Groq stream error:', err);
    throw err;
  }
}

const { paramsWithComputer } = require('./computer-words');

// A retry helper for transient provider failures (5xx / overloaded). Not a
// provider integration; kept so existing busy-retry behaviour stays testable.
const BUSY_RETRY_MS = 700;
function isBusy(err) {
  if (!err) return false;
  const status = Number(err.status || err.code);
  if (status === 502 || status === 503 || status === 504 || status === 529) return true;
  return /\b50[234]\b|\b529\b|UNAVAILABLE|overloaded|high demand/i.test(String(err.message || err));
}
function withBusyRetry(fn, waitMs = BUSY_RETRY_MS) {
  return async (args) => {
    let said = false;
    const heard = (cb) => (typeof cb === 'function' ? (t) => { said = true; return cb(t); } : cb);
    const a = { ...args, onToken: heard(args.onToken), onDelta: heard(args.onDelta) };
    const stopped = () => !!(args.signal && args.signal.aborted);
    try { return await fn(a); } catch (err) {
      if (said || stopped() || args.assignment || !isBusy(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      if (stopped()) throw err;
      return fn(a);
    }
  };
}

// createLLM: Groq is the only AI provider. The stored Groq key answers.
function createLLM(settings) {
  const provider = 'groq';
  const keys = settings.apiKeys || {};
  const apiKey = keys.groq;
  const tier = settings.smart ? 'smart' : 'fast';
  const model = (settings.models && settings.models[provider] || {})[tier];

  // Set to 4096 (effectively unlimited for a single response).
  const maxTokens = 4096;

  if (DEBUG) console.log('[DEBUG LLM] createLLM initialized:', { provider, model, isKeyPresent: !!apiKey, ready: !!apiKey && !!model });

  return {
    provider, model, apiKey,
    ready: !!apiKey && !!model,
    async stream(params) {
      if (DEBUG) console.log('[DEBUG LLM] stream() invoked for provider:', provider);
      const args = { apiKey, model, maxTokens, ...paramsWithComputer(params) };
      return streamGroq(args);
    },
    async complete(params) {
      const args = { apiKey, maxTokens: params.maxTokens || 512, ...paramsWithComputer(params), model: params.model || model, onToken: params.onToken || params.onDelta || (() => {}) };
      return streamGroq(args);
    }
  };
}

module.exports = { createLLM, streamGroq, streamUntilIdle, GROQ_BASE_URL, LOOKS_FINISHED, withBusyRetry, isBusy, BUSY_RETRY_MS };
