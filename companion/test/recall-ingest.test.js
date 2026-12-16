'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const JSZip = require('jszip');
const { openZip } = require('../src/recall/zip');
const I = require('../src/recall/ingest');
const { createImportWatcher } = require('../src/recall/watcher');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-ingest-'));
async function zipOf(files, compression = 'DEFLATE') {
  const z = new JSZip();
  for (const [name, data] of Object.entries(files)) z.file(name, data);
  return z.generateAsync({ type: 'nodebuffer', compression });
}
function zip64Of(name, data) {
  const n = Buffer.from(name), d = Buffer.from(data);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(45, 4); local.writeUInt32LE(d.length, 18); local.writeUInt32LE(d.length, 22); local.writeUInt16LE(n.length, 26);
  const extra = Buffer.alloc(28); extra.writeUInt16LE(1, 0); extra.writeUInt16LE(24, 2); extra.writeBigUInt64LE(BigInt(d.length), 4); extra.writeBigUInt64LE(BigInt(d.length), 12); extra.writeBigUInt64LE(0n, 20);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(45, 6); cen.writeUInt32LE(0xffffffff, 20); cen.writeUInt32LE(0xffffffff, 24); cen.writeUInt16LE(n.length, 28); cen.writeUInt16LE(extra.length, 30); cen.writeUInt32LE(0xffffffff, 42);
  const cdOff = local.length + n.length + d.length, cd = Buffer.concat([cen, n, extra]);
  const e64 = Buffer.alloc(56); e64.writeUInt32LE(0x06064b50, 0); e64.writeBigUInt64LE(44n, 4); e64.writeBigUInt64LE(1n, 24); e64.writeBigUInt64LE(1n, 32); e64.writeBigUInt64LE(BigInt(cd.length), 40); e64.writeBigUInt64LE(BigInt(cdOff), 48);
  const loc = Buffer.alloc(20); loc.writeUInt32LE(0x07064b50, 0); loc.writeBigUInt64LE(BigInt(cdOff + cd.length), 8); loc.writeUInt32LE(1, 16);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0xffff, 8); end.writeUInt16LE(0xffff, 10); end.writeUInt32LE(0xffffffff, 12); end.writeUInt32LE(0xffffffff, 16);
  return Buffer.concat([local, n, d, cd, e64, loc, end]);
}
const CHAT = [{ id: 'g1', title: 'Diagonalization', create_time: 1760300000, current_node: 'b', mapping: {
  a: { message: { author: { role: 'user' }, content: { parts: ['How do I diagonalize?'] }, create_time: 1760300000 }, parent: null, children: ['b'] },
  b: { message: { author: { role: 'assistant' }, content: { parts: ['Eigenvectors first.'] }, create_time: 1760300001 }, parent: 'a', children: [] },
} }];

test('zip reads deflated, stored and ZIP64 entries with size limits', async () => {
  const buf = await zipOf({ 'a/conversations.json': '[1,2,3]', 'b.txt': 'hello '.repeat(1000) });
  const z = openZip(buf);
  assert.deepEqual(z.entries.map((e) => e.name), ['a/conversations.json', 'b.txt']);
  assert.equal(z.read(z.entries[0]).toString(), '[1,2,3]');
  assert.equal(z.read(z.entries[1]).length, 6000);
  assert.throws(() => z.read(z.entries[1], 100), /larger than/);
  const stored = openZip(await zipOf({ 'x.json': '{"a":1}' }, 'STORE'));
  assert.equal(stored.read(stored.entries[0]).toString(), '{"a":1}');
  const z64 = openZip(zip64Of('Takeout/Keep/n.json', '{"title":"t","textContent":"hi"}'));
  assert.equal(z64.entries[0].name, 'Takeout/Keep/n.json');
  assert.equal(JSON.parse(z64.read(z64.entries[0]).toString()).textContent, 'hi');
  assert.throws(() => openZip(Buffer.from('not a zip at all, sorry')), /not a zip/);
  void zlib;
});

test('ChatGPT and Keep archive entries import; unsupported chat-shaped data is ignored', async () => {
  const buf = await zipOf({
    'conversations.json': JSON.stringify(CHAT),
    'Takeout/Keep/Groceries.json': JSON.stringify({ title: 'Groceries', listContent: [{ text: 'milk', isChecked: true }, { text: 'eggs' }], userEditedTimestampUsec: 1760300000000000 }),
    'Takeout/Keep/Old.json': JSON.stringify({ title: 'Old', textContent: 'gone', isTrashed: true }),
    'Takeout/Keep/Groceries.html': '<html></html>',
    'Takeout/YouTube/history.json': '[]',
  });
  const r = I.readExportZip(buf);
  assert.deepEqual(r.kinds, ['chats', 'keep']);
  assert.deepEqual(r.conversations.map((x) => x.source), ['chatgpt', 'keep']);
  assert.equal(r.conversations[0].id, 'chatgpt:g1');
  assert.equal(r.conversations[1].messages[0].text, '[x] milk\n[ ] eggs');
  assert.equal(I.importedLine(r.conversations), 'Imported 1 conversation from ChatGPT and 1 note from Google Keep');
  assert.deepEqual(I.readExportZip(await zipOf({ 'conversations.json': JSON.stringify([{ uuid: 'x', chat_messages: [] }]) })).conversations, []);
});

test('Apple data copy reads notes inside an outer archive', async () => {
  const inner = await zipOf({ 'iCloud Notes/Trip ideas/Trip ideas.txt': 'Kyoto in April', 'iCloud Notes/Trip ideas/photo.jpg': 'jpg', 'iCloud Notes/Empty/Empty.txt': '' });
  const outer = await zipOf({ 'Apple Data/iCloud Notes.zip': inner, 'Apple Data/readme.pdf': 'pdf' });
  for (const src of [inner, outer]) {
    const r = I.readExportZip(src);
    assert.deepEqual(r.kinds, ['apple-notes']);
    assert.equal(r.conversations.length, 1);
    assert.equal(r.conversations[0].title, 'Trip ideas');
    assert.equal(r.conversations[0].source, 'apple-notes');
  }
});

test('a ZIP that is not an export is recognised from its directory alone', async () => {
  const r = I.readExportZip(await zipOf({ 'setup.exe': 'MZ', 'readme.txt': 'hi' }));
  assert.equal(r.kinds, null);
  assert.deepEqual(r.conversations, []);
});

test('watcher imports a settled archive once, remembers it, never deletes it, and can be off', async () => {
  const dir = tmp(), state = path.join(tmp(), 'seen.json');
  let clock = Date.now() + 60000;
  const zip = path.join(dir, 'export.zip');
  fs.writeFileSync(zip, await zipOf({ 'conversations.json': JSON.stringify(CHAT) }));
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a zip');
  const calls = [], imported = [];
  let on = true;
  const make = () => createImportWatcher({ folders: () => [dir, ''], enabled: () => on, seenFile: state, now: () => clock, onImported: (r) => imported.push(r.line),
    importZip: async (f) => { calls.push(f); const r = I.readExportZip(f); return { kinds: r.kinds, conversations: r.conversations.length, line: I.importedLine(r.conversations) }; } });
  const w = make();
  assert.deepEqual(await w.scan(), [], 'first look: remembered, not yet read');
  assert.equal((await w.scan()).length, 1);
  assert.deepEqual(imported, ['Imported 1 conversation from ChatGPT']);
  assert.equal(calls.length, 1);
  await w.scan(); assert.equal(calls.length, 1);
  assert.ok(fs.existsSync(zip), 'never deleted');
  const again = make(); await again.scan(); await again.scan();
  assert.equal(calls.length, 1, 'remembered after restart');
  on = false; await again.scan(); await again.scan(); assert.equal(calls.length, 1, 'off means off');
  clock = Date.now() - 1000; fs.writeFileSync(path.join(dir, 'fresh.zip'), 'still downloading');
  await again.scan(); await again.scan(); assert.equal(calls.length, 1, 'a file touched seconds ago waits');
  assert.equal(again.status().imported, 1);
});
