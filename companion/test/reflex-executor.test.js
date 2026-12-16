'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function executorWith({ spawnResult = { on() {}, unref() {} }, spawnCalls = [], chordCalls = [], confirmAllowed = true } = {}) {
  const spawn = (exe, args, opts) => { spawnCalls.push({ exe, args, opts }); return spawnResult; };
  const hands = { request: async (op, p, ms) => {
    if (op === 'keys.chord') { chordCalls.push(p.keys); return { ok: true }; }
    return { ok: true };
  } };
  const confirm = async (d) => confirmAllowed;
  const { createExecutor } = require('../src/reflex/executor');
  return { exec: createExecutor({ probe: hands, hands, shell: {}, spawnFn: spawn, confirm }), spawnCalls, chordCalls, confirm };
}

test('switch_window fires the Alt+Tab chord', async () => {
  const { exec, chordCalls } = executorWith();
  const r = await exec.run({ intent: 'switch_window', label: 'switch window', final: true });
  assert.equal(r.ok, true);
  assert.deepEqual(chordCalls, [[0x12, 0x09]]);
});

test('lock_workstation spawns rundll32 LockWorkStation', async () => {
  const { exec, spawnCalls } = executorWith();
  const r = await exec.run({ intent: 'lock_workstation', label: 'lock workstation', final: true });
  assert.equal(r.ok, true);
  assert.equal(r.target, 'lock');
  assert.equal(spawnCalls.length, 1);
  assert.equal(spawnCalls[0].exe, 'rundll32.exe');
  assert.ok(/LockWorkStation/.test(spawnCalls[0].args.join(' ')));
});

test('shutdown is refused without confirmation', async () => {
  const { exec, spawnCalls, confirmAllowed } = executorWith({ confirmAllowed: false });
  const r = await exec.run({ intent: 'shutdown', label: 'shut down', final: true });
  assert.equal(r.ok, false);
  assert.equal(r.refused, 'confirmation');
  assert.equal(spawnCalls.length, 0);
});

test('shutdown runs shutdown.exe when confirmed', async () => {
  const { exec, spawnCalls } = executorWith({ confirmAllowed: true });
  const r = await exec.run({ intent: 'shutdown', label: 'shut down', final: true });
  assert.equal(r.ok, true);
  assert.equal(r.target, 'shutdown');
  assert.equal(spawnCalls.length, 1);
  assert.equal(spawnCalls[0].exe, 'shutdown.exe');
  assert.ok(spawnCalls[0].args.includes('/s'));
  assert.ok(spawnCalls[0].args.includes('/t'));
  assert.ok(spawnCalls[0].args.includes('0'));
});

test('restart runs shutdown.exe /r when confirmed', async () => {
  const { exec, spawnCalls } = executorWith({ confirmAllowed: true });
  const r = await exec.run({ intent: 'restart', label: 'restart', final: true });
  assert.equal(r.ok, true);
  assert.equal(spawnCalls[0].exe, 'shutdown.exe');
  assert.ok(spawnCalls[0].args.includes('/r'));
});

test('create_folder spawns powershell New-Item on the Desktop', async () => {
  const { exec, spawnCalls } = executorWith();
  const r = await exec.run({ intent: 'create_folder', label: 'create folder', text: 'My Notes', final: true });
  assert.equal(r.ok, true);
  assert.equal(r.target, 'folder');
  assert.equal(r.folder, 'My Notes');
  assert.equal(spawnCalls[0].exe, 'powershell.exe');
  assert.ok(spawnCalls[0].args[3].includes('New-Item'), 'command line: ' + spawnCalls[0].args[3]);
  assert.ok(spawnCalls[0].opts.env.Madara_FOLDER_PATH.endsWith(pathJoin('Desktop', 'My Notes')), 'path: ' + spawnCalls[0].opts.env.Madara_FOLDER_PATH);
});

test('empty_recycle_bin is refused without confirmation', async () => {
  const { exec, spawnCalls } = executorWith({ confirmAllowed: false });
  const r = await exec.run({ intent: 'empty_recycle_bin', label: 'empty recycle bin', final: true });
  assert.equal(r.ok, false);
  assert.equal(r.refused, 'confirmation');
  assert.equal(spawnCalls.length, 0);
});

function pathJoin(a, b) { return a + (a.endsWith('\\') || a.endsWith('/') ? '' : '/') + b; }
