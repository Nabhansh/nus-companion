'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function spotterFactory(result) {
  const stream = { acceptWaveform: () => {} };
  return {
    createStream: () => stream,
    reset: () => {},
    decodeKeywordStream: () => {},
    getResult: () => result,
    stream,
  };
}

test('available() is false when no spotter can be built', () => {
  const ww = require('../src/wake-word').createWakeWord({ keywords: ['Madara'], createSpotter: () => null });
  assert.equal(ww.available(), false);
  assert.equal(ww.enabled, false);
  assert.equal(ww.state, 'idle');
  assert.equal(ww.keyword, 'Madara');
});

test('start() returns false when there is no model', () => {
  const ww = require('../src/wake-word').createWakeWord({ keywords: ['Madara'], createSpotter: () => null });
  assert.equal(ww.start(), false);
  assert.equal(ww.state, 'idle');
});

test('setEnabled(true) then push() reports a keyword and resets to listening', (t) => {
  const fake = spotterFactory({ keyword: 'Madara' });
  let fired = null;
  const ww = require('../src/wake-word').createWakeWord({
    keywords: ['Madara'],
    createSpotter: () => ({ spotter: fake, stream: fake.stream }),
    onKeyword: (k) => { fired = k; },
    log: () => {},
  });
  ww.setEnabled(true);
  assert.equal(ww.available(), true);
  assert.equal(ww.state, 'listening');
  const pcm = Buffer.alloc(320, 0); // 10 ms of silence
  const firedOnce = ww.push(pcm);
  assert.equal(firedOnce, true);
  assert.equal(fired, 'Madara');
  assert.equal(ww.state, 'listening'); // reset back to listening after the keyword
});

test('push() does not fire when the spotter reports no keyword', () => {
  const fake = spotterFactory({ keyword: '' });
  let fired = null;
  const ww = require('../src/wake-word').createWakeWord({
    keywords: ['Madara'],
    createSpotter: () => ({ spotter: fake, stream: fake.stream }),
    onKeyword: (k) => { fired = k; },
    log: () => {},
  });
  ww.setEnabled(true);
  const firedOnce = ww.push(Buffer.alloc(320, 0));
  assert.equal(firedOnce, false);
  assert.equal(fired, null);
  assert.equal(ww.state, 'listening');
});

test('stop() moves to idle', () => {
  const ww = require('../src/wake-word').createWakeWord({
    keywords: ['Madara'],
    createSpotter: () => ({ spotter: spotterFactory({}), stream: {} }),
    log: () => {},
  });
  ww.setEnabled(true);
  ww.stop();
  assert.equal(ww.state, 'idle');
});

test('mute() sets speaking, reset() returns to listening', () => {
  const ww = require('../src/wake-word').createWakeWord({
    keywords: ['Madara'],
    createSpotter: () => ({ spotter: spotterFactory({}), stream: {} }),
    log: () => {},
  });
  ww.setEnabled(true);
  ww.mute();
  assert.equal(ww.state, 'speaking');
  ww.reset();
  assert.equal(ww.state, 'listening');
});

test('setEnabled(false) stops listening', () => {
  const ww = require('../src/wake-word').createWakeWord({
    keywords: ['Madara'],
    createSpotter: () => ({ spotter: spotterFactory({}), stream: {} }),
    log: () => {},
  });
  ww.setEnabled(true);
  ww.setEnabled(false);
  assert.equal(ww.enabled, false);
  assert.equal(ww.state, 'idle');
});
