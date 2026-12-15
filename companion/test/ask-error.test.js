'use strict';
// A failed ask becomes one sentence, never provider JSON (companion/src/ask-error.js).
// Groq's error shapes: 401 bad key, 429 rate limit, 503 busy, fetch failed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { plainAskError, providerName } = require('../src/ask-error');

const GROQ_401 = '{"error":{"message":"Invalid API Key","code":401}}';
const GROQ_429 = '{"error":{"message":"Rate limit reached","code":429}}';
const GROQ_503 = '{"error":{"message":"This model is currently experiencing high demand","status":"overloaded"}}';

function plain(s) {
  assert.ok(!/[{}"]|\\n/.test(s), 'no JSON in: ' + s);
  assert.ok(s.length < 220, 'one or two sentences: ' + s);
  assert.ok(!/[–—]/.test(s), 'no dashes: ' + s);
}

test('the feedback errors read as plain sentences', () => {
  const rate = plainAskError('groq', GROQ_429);
  plain(rate);
  assert.match(rate, /Groq hit its usage limit/);
  const busy = plainAskError('groq', new Error(GROQ_503));
  plain(busy);
  assert.match(busy, /Groq is busy right now/);
  const net = plainAskError('groq', 'fetch failed');
  plain(net);
  assert.match(net, /could not reach Groq\. Check your internet/);
});

test('the provider name comes from the id, or from the text when the id is missing', () => {
  assert.equal(providerName('groq', ''), 'Groq');
  assert.equal(providerName('', 'groq said no'), 'Groq');
  assert.equal(providerName(undefined, 'boom'), '');
  assert.match(plainAskError('', 'ECONNRESET'), /^I could not reach the AI\./);
  assert.match(plainAskError('', '429'), /^The AI hit its usage limit/);
});

test('each kind of failure gets its own next step', () => {
  assert.match(plainAskError('groq', 'API key not valid. Please pass a valid API key.'), /Groq did not accept your key/);
  assert.match(plainAskError('groq', '404 model not found'), /Groq no longer offers the model/);
  assert.match(plainAskError('groq', 'something odd'), /Something went wrong getting an answer from Groq\. Ask again/);
});

test('our own no-key sentence passes through unchanged', () => {
  const NO_KEY = 'No AI is set up yet. Add a Groq key in Settings > Keys.';
  assert.equal(plainAskError('', new Error(NO_KEY)), NO_KEY);
});
