'use strict';
// The key helpers that outlived Get started (companion/src/get-started.js):
// the Groq key shape check, plain-words provider errors, the answer source.
// The first screen of a new install is the tour now (companion/src/tour.js,
// tour.test.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const gs = require('../src/get-started');
const { createStats, EVENTS } = require('../src/stats');

const root = path.resolve(__dirname, '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('a Groq key is shape-checked before any network call, in plain words', () => {
  const good = 'gsk_' + 'B'.repeat(40);
  assert.deepEqual(gs.groqKeyShape('  ' + good + '\n'), { ok: true, key: good, message: '' });
  assert.equal(gs.groqKeyShape('"' + good + '"').ok, true, 'quotes from a copy are dropped');
  for (const bad of ['', 'legacy-opaque-key', 'hello world', 'gsk_Short', 'ya29.' + 'x'.repeat(40)]) {
    const r = gs.groqKeyShape(bad);
    assert.equal(r.ok, false, bad);
    assert.ok(r.message.length > 10 && r.message.length < 140, bad);
    assert.doesNotMatch(r.message, /[{}]/);
  }
  assert.match(gs.groqKeyShape('legacy-opaque-key').message, /Groq key/);
  assert.match(gs.groqKeyShape('gsk_Short').message, /cut off/);
  assert.deepEqual(gs.groqKeyShape(' ' + good + ' '), { ok: true, key: good, message: '' });
  assert.match(gs.groqKeyShape('gsk_Ab8').message, /cut off/);
  assert.equal(gs.groqKeyShape('gskAb8RN6' + 'x'.repeat(40)).ok, false, 'no underscore, not a key');
});

test('provider failures become one sentence a person can act on (Apple review fix 4)', () => {
  assert.match(gs.plainKeyError('groq', 'got status: 401. {"error":{"code":401,"message":"Invalid API Key"}}'), /did not accept/);
  assert.match(gs.plainKeyError('groq', '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}'), /out of free asks/);
  assert.match(gs.plainKeyError('groq', 'TypeError: fetch failed'), /could not reach Groq/);
  assert.match(gs.plainKeyError('groq', 'network timed out'), /could not reach Groq/);
  assert.match(gs.plainKeyError('groq', '{"error":{"code":403,"status":"PERMISSION_DENIED"}}'), /cannot use Groq/);
  for (const p of ['groq', 'other']) {
    const m = gs.plainKeyError(p, '{"weird":"thing"}');
    assert.doesNotMatch(m, /[{}"]/, p);
    assert.ok(m.length < 160, p);
  }
});

test('the answer source follows the Knot order; Groq is the only own key', () => {
  assert.equal(gs.answerSource({ keys: { groq: 'x' } }), 'groq');
  assert.equal(gs.answerSource({ keys: {} }), null, 'no key: nothing answers');
});

test('launch to first ask is kept on this computer, once, even with stats off, and nothing new is sent', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-gs-'));
  const calls = [];
  const clock = { t: Date.parse('2026-10-20T10:00:00Z') };
  const make = (packaged, sendStats) => createStats({ userData: dir, settings: { get: () => ({ sendStats }), set: () => {} }, appVersion: '0.1.7', platform: 'win32', packaged, env: {},
    fetch: async (url, init) => { calls.push(JSON.parse(init.body)); return { status: 204 }; }, now: () => clock.t, setInterval: () => ({ unref() {} }), clearInterval: () => {} });
  const stats = make(false, false);   // a dev run with stats off: sends nothing
  await stats.boot();
  clock.t += 42400;
  await stats.ask('text', 'chat', 'ok');
  clock.t += 30000;
  await stats.ask('voice', 'chat', 'ok');
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'stats-state.json'), 'utf8'));
  assert.equal(state.firstAskSeconds, 42.4);
  assert.equal(stats.status().firstAskSeconds, 42.4);
  assert.equal(calls.length, 0);
  // Packaged and on: the same first_ask as before, with no extra props.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-gs-'));
  const sent = [];
  const on = createStats({ userData: dir2, settings: { get: () => ({ sendStats: true }), set: () => {} }, appVersion: '0.1.7', platform: 'win32', packaged: true, env: {},
    fetch: async (url, init) => { sent.push(JSON.parse(init.body)); return { status: 204 }; }, now: () => clock.t, setInterval: () => ({ unref() {} }), clearInterval: () => {} });
  await on.boot();
  await on.ask('text', 'chat', 'ok');
  const first = sent.find(b => b.name === 'first_ask');
  assert.deepEqual(first.props, { mode: 'text', outcome: 'ok', feature: 'chat' });
  for (const b of sent) assert.ok(EVENTS.has(b.name), b.name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(dir2, { recursive: true, force: true });
});

test('Get started adds no telemetry: the event list matches the contract and the onboarding steps are unchanged', () => {
  const { STEPS } = require('../src/stats');
  assert.deepEqual([...EVENTS].sort(), ['ai_ready', 'app_exit', 'app_open', 'app_session', 'ask', 'ask_speed', 'companion_session', 'crash', 'engaged', 'feature_session', 'first_ask', 'first_run_end', 'first_win', 'hook_shown', 'hook_used', 'install', 'key_connected', 'notice_clicked', 'notice_shown', 'onboarding_step', 'source_answer', 'stats_off', 'update_installed', 'update_offered']);
  assert.deepEqual(STEPS.slice(0, 6), ['welcome_seen', 'stats_notice_seen', 'key_prompt_seen', 'key_skipped', 'key_connected', 'first_window_closed']);
  assert.doesNotMatch(read('companion/src/get-started.js'), /track\(|onboardingStep\(/);
});

test('a Groq key can be pasted, tested and used from Home, without a restart', () => {
  const html = read('companion/home/index.html');
  const home = read('companion/home/home.js');
  const host = read('src/main-companion.js');
  const store = read('companion/src/store.js');
  for (const id of ['key-groq-home', 'groq-state', 'data-test="groq"', 'data-clear="groq"']) assert.ok(html.includes(id), id);
  assert.match(home, /apiKeys:keys\}/);
  assert.match(host, /groq: \(\) => s\.apiKeys\.groq \? timed\(ping\)/);
  assert.match(store, /setSettings\(patch\) \{ load\(\); data = deepMerge\(data, patch \|\| \{\}\); normalizeAISettings\(data\); save\(\);/);
  assert.match(gs.plainKeyError('groq', 'Invalid API Key'), /starts with gsk_/);
  assert.match(gs.plainKeyError('groq', '429 Too Many Requests'), /out of free asks/);
  assert.match(gs.plainKeyError('groq', 'TypeError: fetch failed'), /could not reach Groq/);
});
