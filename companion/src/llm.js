const DEBUG = false; // Set to false to disable debug logging
// LLM factory: NVIDIA NIM behind one streaming interface.
// stream({ system, turns:[{role,text}], imageDataUrl, maxTokens, onToken }) -> Promise<fullText>

function stripDataUrl(dataUrl) {
  const m = /^data:(.+?);base64,(.*)$/s.exec(dataUrl || '');
  return m ? { mime: m[1], b64: m[2] } : null;
}

async function streamOpenAI({ apiKey, model, system, turns, imageDataUrl, maxTokens, onToken, baseURL, signal, idleAfterTextMs, extra }) {
  if (idleAfterTextMs > 0) return streamUntilIdle({ apiKey, model, system, turns, imageDataUrl, maxTokens, onToken, baseURL, signal, extra }, idleAfterTextMs);
  if (DEBUG) console.log('[DEBUG LLM] streamOpenAI called', { model, baseURL, hasImage: !!imageDataUrl, maxTokens });
  const OpenAI = require('openai');
  const client = new OpenAI({ apiKey, baseURL });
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
  if (DEBUG) console.log('[DEBUG LLM] streamOpenAI sending request to OpenAI SDK with messages count:', messages.length);
  try {
    // signal: a stop (Esc, "stop") closes the stream instead of letting the
    // reply run to completion.
    const stream = await client.chat.completions.create({ ...(extra || {}), model, messages, stream: true, max_tokens: maxTokens }, signal ? { signal } : undefined);
    let full = '';
    for await (const part of stream) {
      if (signal && signal.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
      const d = part.choices && part.choices[0] && part.choices[0].delta && part.choices[0].delta.content;
      if (d) { full += d; onToken(d); }
    }
    if (DEBUG) console.log('[DEBUG LLM] streamOpenAI finished successfully, total length:', full.length);
    return full;
  } catch (err) {
    if (DEBUG) console.error('[DEBUG LLM] streamOpenAI error:', err);
    throw err;
  }
}

// A reply that has reached the end of a sentence, a tag or a line. One that goes
// quiet mid-word or mid-sentence ("Click ") gets one more idle window before it
// is taken as it is, so a slow chunk is never cut short at the first pause.
const LOOKS_FINISHED = /[.!?\])"'`*:;’”…]\s*$|\n\s*$/;
function streamUntilIdle(args, idleMs) {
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
  return streamOpenAI({ ...args, signal: inner.signal, onToken }).then(
    (text) => { done(); if (outer && outer.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; throw e; } return idled ? full : text; },
    (err) => { done(); if (idled && !(outer && outer.aborted) && full) return full; throw err; });
}

// Nvidia's OpenAI-compatible endpoint. Nemotron models think before answering unless told not to
// (reasoning_effort defaults to "high" there): slower asks, and the key Test's 8-token budget
// would be spent on thinking. Other Nvidia models refuse fields they do not list, so only
// Nemotron gets it.
// On a Mac each request's instructions also say it is a Mac (companion/src/computer-words.js).
const { paramsWithComputer } = require('./computer-words');

const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
function nvidiaArgs(args) {
  const extra = /nemotron/i.test(String(args.model || '')) ? { reasoning_effort: 'none' } : undefined;
  return { ...args, baseURL: NVIDIA_BASE_URL, extra };
}

function createLLM(settings, opts = {}) {
  // NVIDIA NIM is the sole AI answer provider; the person's own key from build.nvidia.com.
  const provider = 'nvidia';
  const keys = settings.apiKeys || {};
  const apiKey = keys[provider];
  const tier = settings.smart ? 'smart' : 'fast';
  const model = (settings.models[provider] || {})[tier];

  // Set to 4096 (effectively unlimited for a single response)
  // since some SDKs like Anthropic require a maxTokens value.
  const maxTokens = 4096;

  if (DEBUG) console.log('[DEBUG LLM] createLLM initialized:', { provider, model, isKeyPresent: !!apiKey, ready: !!apiKey && !!model });

  return {
    provider, model, apiKey,
    ready: !!apiKey && !!model,
    async stream(params) {
      if (DEBUG) console.log('[DEBUG LLM] stream() invoked for provider:', provider);
      const args = { apiKey, model, maxTokens, ...paramsWithComputer(params) };
      return streamOpenAI(nvidiaArgs(args));
    },
    async complete(params) {
      // params.model: one call on another model of the same provider (a problem
      // walkthrough wants the smart tier). Unset leaves the configured one.
      // params.onDelta: streamed text for callers that can use it as it arrives.
      const args = { apiKey, maxTokens: params.maxTokens || 512, ...paramsWithComputer(params), model: params.model || model, onToken: params.onToken || params.onDelta || (() => {}) };
      return streamOpenAI(nvidiaArgs(args));
    }
  };
}

module.exports = { createLLM, streamOpenAI, nvidiaArgs, NVIDIA_BASE_URL, LOOKS_FINISHED };
