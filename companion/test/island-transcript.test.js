'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPressDraft, bindComposer } = require('../renderer/island-draft');

function inputBox() {
  const listeners = new Map();
  return {
    value: '',
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    emit(name, event) { for (const fn of listeners.get(name) || []) fn(event); },
  };
}
function key(input, { key = 'Enter', shiftKey = false } = {}) {
  let prevented = false;
  const event = { key, shiftKey, metaKey: false, ctrlKey: false, altKey: false, preventDefault() { prevented = true; } };
  input.emit('keydown', event);
  return { handled: prevented, event };
}

test('one press accumulates unique final segments into one editable draft and release does not submit', () => {
  const input = inputBox(), submitted = [], displayed = [];
  let composer;
  const press = createPressDraft((text) => { displayed.push(text); if (composer) composer.setDraft(text); });
  composer = bindComposer(input, () => { submitted.push(input.value); input.value = ''; }, () => true);
  press.begin();
  assert.deepEqual(displayed, ['']);
  assert.equal(press.append('Open Settings', 1).accepted, true);
  assert.equal(press.append('then choose Privacy', 2).accepted, true);
  assert.equal(press.append('Open Settings duplicate', 1).accepted, false);
  assert.equal(press.text, 'Open Settings then choose Privacy');
  assert.equal(input.value, 'Open Settings then choose Privacy');
  input.value += ' and edit it';
  input.emit('input', {});
  assert.equal(input.value, 'Open Settings then choose Privacy and edit it', 'the composer stays editable');
  assert.equal(press.release(), 'Open Settings then choose Privacy');
  assert.equal(press.active, false);
  assert.deepEqual(submitted, [], 'release does not execute a command or call the answer path');
  assert.equal(press.append('late segment', 3).accepted, false, 'a final arriving after release cannot leak into the next state');
});

test('Enter submits once; Shift+Enter leaves the newline to the textarea', () => {
  const input = inputBox(), submitted = [];
  const composer = bindComposer(input, () => { submitted.push(input.value.trim()); input.value = ''; }, () => true);
  composer.setDraft('Type hello');
  const shift = key(input, { shiftKey: true });
  assert.equal(shift.handled, false, 'the native textarea inserts a line break');
  input.value += '\n';
  input.emit('input', {});
  assert.equal(input.value, 'Type hello\n');
  assert.deepEqual(submitted, []);
  const enter = key(input);
  assert.equal(enter.handled, true);
  assert.deepEqual(submitted, ['Type hello']);
  assert.equal(key(input).handled, true, 'empty Enter in the island is swallowed');
  assert.deepEqual(submitted, ['Type hello'], 'no duplicate submission');
});

test('an unchanged composer value cannot submit twice, and a new press starts clean', () => {
  const input = inputBox(), submitted = [];
  const composer = bindComposer(input, () => submitted.push(input.value.trim()), () => true);
  const press = createPressDraft();
  press.begin();
  assert.equal(press.append('First sentence', 5).accepted, true);
  assert.equal(press.append('First sentence again', 5).accepted, false);
  const transcript = press.release();
  composer.setDraft(transcript);
  assert.equal(key(input).handled, true);
  assert.equal(key(input).handled, true);
  assert.deepEqual(submitted, ['First sentence']);
  press.begin();
  assert.equal(press.text, '');
  assert.equal(press.append('Second press', 5).accepted, true, 'segment IDs are scoped to a press');
  assert.equal(press.release(), 'Second press');
  assert.deepEqual(submitted, ['First sentence'], 'the next release also waits for Enter');
});

test('the desktop press path keeps the island draft-only through key release', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
  const join = main.slice(main.indexOf('function joinFinal('), main.indexOf('function routeHeldText('));
  const release = main.slice(main.indexOf('async function pttStop('), main.indexOf('// -------- dictation:'));
  assert.match(join, /if \(ptt\.drafting\) \{[\s\S]*pressDraft\.append\([\s\S]*return;/);
  const island = release.slice(release.indexOf('if (ptt.drafting)'), release.indexOf('// The live words stay'));
  assert.match(island, /await getListener\(\)\.flush\(\)/);
  assert.match(island, /pressDraft\.release\(\)/);
  assert.doesNotMatch(island, /routeUtterance\(|getLLM\(|createLLM\(/);
  assert.match(main, /if \(!ptt\.drafting\) \{ getReflex\(\)\.warm\(\); warmGuideBrain\(\); \}/);
});
