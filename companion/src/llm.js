	const DEBUG = false; // Set to false to disable debug logging
const thinkingConfig = { thinkingBudget: 0 }; // Gemini Flash: off so the JSON budget is not eaten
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
const LOOKS_FINISHED = /[.!?\ )"'`*:;’”…]\s*$|\n\s*$/;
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

// NVIDIA NIM is the sole AI answer provider. Models do not need a reasoning_effort override.
// On a Mac each request's instructions also say it is a Mac (companion/src/computer-words.js).
const { paramsWithComputer } = require('./computer-words');

const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
function nvidiaArgs(args) {
  return { ...args, baseURL: NVIDIA_BASE_URL };
}

function createLLM(settings, opts = {}) {
  // NVIDIA NIM is the sole AI answer provider; the person's own key from
  // console.nvidia.com (or integrate.api.nvidia.com). Keys are per-user and
  // stored encrypted via Electron safeStorage.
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
    }
  };
}

// Busy detect: 503 or error with status 503/529 indicate the model is temporarily unavailable.
function isBusy(error) {
  if (!error) return false;
  const msg = String(error);
  const status = Number(error.status || error?.status);
  if (status === 503 || status === 529) return true;
  if (msg && /high demand|overloaded|rate limit|too many requests/.test(msg)) return true;
  return false;
}

// Retry once after a busy error, but not if words have already reached the
// person via onToken/onDelta callbacks (live 2026-12-09: tests 5/6/7).
// Cancellation: if AbortSignal is aborted, do not retry.
// Assignment lane: if args.assignment is true, do not retry on busy errors.
function withBusyRetry(fn, maxRetries = 1) {
  return async function (args = {}) {
    let attempts = 0;
    let callbackInvoked = false;
    let lastError = null;
    const signal = args.signal;
    // If signal is already aborted before the first attempt, do not start it
    if (signal && signal.aborted) {
      throw new Error('Aborted by signal');
    }
    while (attempts < 1 + maxRetries) {
      attempts++;
      callbackInvoked = false;
      // If assignment lane, do not retry on busy errors
      const isAssignment = args.assignment === true;
      try {
        return await fn({ ...args, onToken: (...d) => { callbackInvoked = true; if (args.onToken) args.onToken(...d); }, onDelta: (...d) => { callbackInvoked = true; if (args.onDelta) args.onDelta(...d); } });
      } catch (e) {
        lastError = e;
        // In assignment lane, do not retry on busy errors
        if (isAssignment && isBusy(e)) {
          throw e;
        }
        if (!isBusy(e)) throw e;
        if (callbackInvoked) throw e;
      }
      if (callbackInvoked) throw e;
      // If signal is aborted, do not retry (even on busy error)
      if (signal && signal.aborted) {
        if (lastError) throw lastError;
        throw new Error('Aborted');
      }
      if (attempts < 1 + maxRetries) {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    // Exhausted all retries - throw the last busy error
    if (lastError) throw lastError;
  };
}

module.exports = { createLLM, streamOpenAI, nvidiaArgs, NVIDIA_BASE_URL, LOOKS_FINISHED, isBusy, withBusyRetry };
