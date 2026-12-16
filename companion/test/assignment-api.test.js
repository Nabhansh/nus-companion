const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGroqFetch } = require('./helpers/groq-sse');

// Groq streaming (OpenAI-compatible) forwards the model, token budget and
// messages to https://api.groq.com/openai/v1 directly.
test('groq streaming sends the pinned endpoint, key, model, token budget and messages', async () => {
  const mock = createGroqFetch({ chunks: ['hello'] });
  const { createLLM } = require('../src/llm');
  const llm = createLLM({ provider: 'groq', apiKeys: { groq: 'gsk_test' }, models: { groq: { fast: 'qwen/qwen3.8-27b', smart: 'qwen/qwen3.8-27b' } } });
  let tokens = '';
  await llm.stream({ system: 'S', turns: [{ role: 'user', text: 'T' }], model: 'qwen/qwen3.8-27b', maxTokens: 512, fetchImpl: mock.fetchImpl, onToken: (t) => { tokens += t; } });
  assert.equal(tokens, 'hello');
  assert.equal(mock.requests[0].url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(new Headers(mock.requests[0].init.headers).get('authorization'), 'Bearer gsk_test');
  const body = JSON.parse(mock.requests[0].init.body);
  assert.equal(body.model, 'qwen/qwen3.8-27b');
  assert.equal(body.max_tokens, 512);
  assert.deepEqual(body.messages, [{ role: 'system', content: 'S' }, { role: 'user', content: 'T' }]);
  assert.equal(body.stream, true);
});
