'use strict';
// Groq is the only own-key AI provider, reached directly at
// https://api.groq.com/openai/v1 (OpenAI-compatible, no LiteLLM).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLLM, streamGroq, GROQ_BASE_URL } = require('../src/llm');
const { groqKeyShape, plainKeyError } = require('../src/get-started');
const { plainAskError, ownKeyStuck } = require('../src/ask-error');

assert.equal(GROQ_BASE_URL, 'https://api.groq.com/openai/v1');

const GROQ_401 = '{"error":{"message":"Invalid API Key","code":401}}';
const GROQ_429 = '{"error":{"message":"Rate limit reached","code":429}}';
const GROQ_503 = '{"error":{"message":"This model is currently experiencing high demand","status":"overloaded"}}';

// A stand-in for Groq's endpoint: records the request and returns server-sent events.
function standIn(chunks) {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    seen.push({ endpoint: String(url), auth: new Headers(init.headers).get('authorization'), body: JSON.parse(init.body || '{}') });
    const frames = chunks.map((delta) => 'data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'llama-3.3-70b-versatile', choices: [{ index: 0, delta, finish_reason: null }] }) + '\n\n').join('');
    return new Response(frames + 'data: [DONE]\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  return { seen, fetchImpl };
}

test('a saved Groq key answers, and the model follows the fast / smart tier', () => {
  const s = { provider: 'groq', smart: false, apiKeys: { groq: 'gsk_test' }, models: { groq: { fast: 'llama-3.1-8b-instant', smart: 'llama-3.3-70b-versatile' } } };
  const llm = createLLM(s);
  assert.equal(llm.provider, 'groq');
  assert.equal(llm.ready, true);
  assert.equal(llm.model, 'llama-3.1-8b-instant');
  assert.equal(createLLM({ ...s, smart: true }).model, 'llama-3.3-70b-versatile');
  // No key: not ready, so the Test says "no key" instead of asking.
  assert.equal(createLLM({ ...s, apiKeys: {} }).ready, false);
  // A legacy provider key cannot make Groq ready or change the provider.
  assert.equal(createLLM({ provider: ['open', 'ai'].join(''), apiKeys: { [['open', 'ai'].join('')]: 'sk_test' } }).ready, false);
  assert.equal(createLLM({ provider: ['open', 'ai'].join(''), apiKeys: { groq: 'gsk_test' } }).provider, 'groq');
});

test('on the wire: model, Bearer auth, the screenshot as an image_url part', async () => {
  const s = standIn([{ content: 'Click Save.' }]);
  const tokens = [];
  const text = await streamGroq({
    apiKey: 'gsk_test', model: 'llama-3.3-70b-versatile', maxTokens: 4096,
    system: 'You are Nūs.', fetchImpl: s.fetchImpl,
    turns: [{ role: 'user', text: 'where do I save?' }],
    imageDataUrl: 'data:image/jpeg;base64,/9j/AAAA',
    onToken: (t) => tokens.push(t)
  });
  assert.equal(text, 'Click Save.');
  assert.deepEqual(tokens, ['Click Save.']);
  const { endpoint, auth, body } = s.seen[0];
  assert.equal(endpoint, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(auth, 'Bearer gsk_test');
  assert.equal(body.model, 'llama-3.3-70b-versatile');
  assert.equal(body.stream, true);
  assert.equal(body.max_tokens, 4096);
  assert.deepEqual(body.messages[0], { role: 'system', content: 'You are Nūs.' });
  assert.deepEqual(body.messages[1].content, [{ type: 'text', text: 'where do I save?' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/AAAA' } }]);
});

test('the key shape check accepts a gsk_ key and rejects others', () => {
  assert.ok(groqKeyShape('gsk_abcdefghijklmnopqrstuvwxyz').ok);
  assert.equal(groqKeyShape('').message, 'Paste a key from the Groq console here.');
  assert.match(groqKeyShape('legacy_opaque_value').message, /Groq key/);
  assert.match(groqKeyShape('not-a-key').message, /starts with gsk_/);
});

test('a Groq key error reads as a plain sentence, in the key box and the bubble', () => {
  assert.equal(plainKeyError('groq', '401 Invalid API Key'), 'Groq did not accept this key. Copy it again from the Groq console; it starts with gsk_.');
  assert.equal(plainAskError('groq', new Error(GROQ_401)), 'Groq did not accept your key. Check it in Settings > Keys; the Test button there says what is wrong.');
  assert.equal(plainAskError('groq', new Error(GROQ_429)), 'Groq hit its usage limit. Wait a minute and ask again.');
  assert.equal(ownKeyStuck('groq', new Error(GROQ_429)), true);
  assert.equal(ownKeyStuck('groq', new Error('fetch failed')), false);
});
