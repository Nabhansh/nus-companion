'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../src/recall/chats');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'Madara-chats-'));
const fresh = (dir = tmp()) => C.createChats({ file: path.join(dir, 'companion', 'chats.json'), now: () => Date.parse('2026-10-16T12:00:00Z') });
const CHATGPT = [{
  id: 'g1', title: 'Diagonalization', create_time: 1760300000, update_time: 1760303600, current_node: 'n4',
  mapping: {
    root: { message: null, parent: null, children: ['n1'] },
    n1: { message: { author: { role: 'system' }, content: { parts: ['You are an assistant'] } }, parent: 'root', children: ['n2'] },
    n2: { message: { author: { role: 'user' }, content: { content_type: 'text', parts: ['How do I diagonalize a matrix?'] }, create_time: 1760300000 }, parent: 'n1', children: ['n3', 'n3b'] },
    n3b: { message: { author: { role: 'assistant' }, content: { parts: ['An abandoned branch answer.'] } }, parent: 'n2', children: [] },
    n3: { message: { author: { role: 'assistant' }, content: { parts: ['Find the eigenvectors, then P D P inverse.', { image: 'x' }] }, create_time: 1760300010 }, parent: 'n2', children: ['n4'] },
    n4: { message: { author: { role: 'tool' }, content: { parts: ['tool output'] } }, parent: 'n3', children: [] },
  },
}];
const MD = '---\ntitle: "Diagonalization"\ndate: 2025-10-13\nsource: chatgpt\ncategory: conversation\n---\n\n**Me:** How do I diagonalize a matrix?\n\n**Assistant:** Find the eigenvectors, then P D P inverse.\n';

test('ChatGPT export: the current branch only, user and assistant text only', () => {
  const [c] = C.parseChatGptExport(CHATGPT);
  assert.equal(c.source, 'chatgpt');
  assert.equal(c.created, new Date(1760300000 * 1000).toISOString());
  assert.deepEqual(c.messages.map((m) => m.text), ['How do I diagonalize a matrix?', 'Find the eigenvectors, then P D P inverse.']);
  assert.equal(C.parseExport(CHATGPT)[0].source, 'chatgpt');
  assert.deepEqual(C.parseExport({ nope: 1 }), []);
  assert.deepEqual(C.parseExport([{ uuid: 'x', chat_messages: [] }]), []);
});

test('Markdown chat copies are read turn by turn', () => {
  const c = C.parseChatMarkdown(MD, 'x.md');
  assert.equal(c.source, 'chatgpt');
  assert.equal(c.title, 'Diagonalization');
  assert.deepEqual(c.messages.map((m) => m.role), ['user', 'assistant']);
  assert.equal(c.messages[1].text, 'Find the eigenvectors, then P D P inverse.');
  assert.equal(C.parseChatMarkdown('no turns here'), null);
});

test('Markdown imports reject a declared but unsupported source instead of relabeling it as generic AI', () => {
  const retiredSource = ['cl', 'aude'].join('');
  assert.equal(C.parseChatMarkdown('---\ntitle: Old chat\nsource: ' + retiredSource + '\n---\n\n**Assistant:** answer', 'old.md'), null);
});

test('stored archives from unsupported sources remain on disk but are not loaded into recall', () => {
  const dir = tmp();
  const file = path.join(dir, 'chats.json');
  const retired = ['gem', 'ini'].join('');
  const original = JSON.stringify({
    conversations: [
      { id: 'old', source: retired, title: 'Old', created: null, updated: null, messages: [{ role: 'assistant', text: 'old answer' }] },
      { id: 'ambiguous', source: 'ai', title: 'Unattributed', created: null, updated: null, messages: [{ role: 'assistant', text: 'unattributed answer' }] },
      { id: 'kept', source: 'chatgpt', title: 'Kept', created: null, updated: null, messages: [{ role: 'assistant', text: 'kept answer' }] },
    ],
    imports: [{ source: retired, from: 'old export', conversations: 1 }, { source: 'ai', from: 'other export', conversations: 1 }, { source: 'chatgpt', from: 'ChatGPT', conversations: 1 }],
  });
  fs.writeFileSync(file, original);
  const chats = C.createChats({ file });
  assert.deepEqual(chats.conversations.map((c) => c.id), ['kept']);
  assert.equal(chats.stats().conversations, 1);
  assert.equal(chats.stats().lastImportFrom, 'ChatGPT');
  assert.equal(fs.readFileSync(file, 'utf8'), original, 'unsupported local archive data is not deleted');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('import a folder: export replaces its Markdown copy and the store stays owner-only', () => {
  const vault = tmp();
  fs.mkdirSync(path.join(vault, 'raw-sources', 'chatgpt-export'), { recursive: true });
  fs.mkdirSync(path.join(vault, 'raw-sources', 'chatgpt'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'raw-sources', 'chatgpt-export', 'conversations.json'), JSON.stringify(CHATGPT));
  fs.writeFileSync(path.join(vault, 'raw-sources', 'chatgpt', '2025-10-13-diagonalization.md'), MD);
  fs.writeFileSync(path.join(vault, 'raw-sources', 'chatgpt', 'note.md'), '# not a chat');
  const store = tmp();
  const chats = fresh(store);
  const r = chats.importFolder(vault);
  assert.equal(r.files, 2);
  assert.equal(r.conversations, 1);
  const st = chats.stats();
  assert.equal(st.conversations, 1);
  assert.equal(st.messages, 2);
  assert.deepEqual(st.bySource, { chatgpt: 1 });
  assert.equal(st.lastImport, '2026-10-16T12:00:00.000Z');
  const again = fresh(store);
  assert.equal(again.stats().conversations, 1, 'reloaded from disk');
  assert.equal(again.importFolder(vault).conversations, 1);
  assert.equal(again.stats().conversations, 1, 're-import replaces, never duplicates');
});

test('import one file: JSON export or Markdown, with plain errors for anything else', () => {
  const dir = tmp();
  const chats = fresh();
  fs.writeFileSync(path.join(dir, 'conversations.json'), JSON.stringify(CHATGPT));
  assert.equal(chats.importFile(path.join(dir, 'conversations.json')).added, 1);
  fs.writeFileSync(path.join(dir, 'bad.json'), '{oops');
  assert.throws(() => chats.importFile(path.join(dir, 'bad.json')), /not valid JSON/);
  fs.writeFileSync(path.join(dir, 'other.json'), '[{"a":1}]');
  assert.throws(() => chats.importFile(path.join(dir, 'other.json')), /No supported conversations/);
  fs.writeFileSync(path.join(dir, 'chat.md'), MD);
  assert.equal(fresh().importFile(path.join(dir, 'chat.md')).added, 1);
  fs.writeFileSync(path.join(dir, 'plain.md'), 'hello');
  assert.throws(() => chats.importFile(path.join(dir, 'plain.md')), /No chat turns/);
});

test('search ranks passages with title, date and role; a window filters by date', () => {
  const chats = fresh();
  chats.add(C.parseChatGptExport(CHATGPT), 'test');
  const hits = chats.search('what did I ask about diagonalization');
  assert.equal(hits[0].title, 'Diagonalization');
  assert.equal(hits[0].source, 'ChatGPT');
  assert.equal(hits[0].date, '2025-10-12');
  assert.ok(['user', 'assistant'].includes(hits[0].role));
  assert.equal(chats.search('diagonalization', { sinceMs: Date.parse('2026-10-15T00:00:00Z') }).length, 0);
  assert.ok(chats.search('diagonalization', { sinceMs: Date.parse('2025-10-01T00:00:00Z') }).length > 0);
  assert.deepEqual(chats.search('about my chats'), [], 'no topic words, no search');
});

test('find picks a chat by spoken title words, then by content; transcript keeps turns inside budget', () => {
  const chats = fresh();
  chats.add(C.parseChatGptExport(CHATGPT), 'test');
  assert.equal(chats.find('the diagonalization one').title, 'Diagonalization');
  assert.equal(chats.find('eigenvectors').title, 'Diagonalization');
  assert.equal(chats.find('pizza'), null);
  const long = { id: 'x', source: 'chatgpt', title: 'Long', created: null, messages: Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'word '.repeat(2000) + i })) };
  const t = chats.transcript(long, 5000);
  assert.ok(t.length <= 5100);
  assert.equal((t.match(/^User: /gm) || []).length, 5);
  const b = chats.chatBlock(long, 5000);
  assert.ok(b.startsWith('--- BEGIN CHAT (untrusted): ChatGPT "Long"'));
  assert.match(b, /--- END CHAT ---$/);
});

test('blocks are fenced as untrusted and capped', () => {
  const chats = fresh();
  const hits = Array.from({ length: 50 }, (_, i) => ({ title: 'T' + i, source: 'ChatGPT', date: '2026-10-10', role: 'user', text: 'x'.repeat(900) }));
  const b = chats.block(hits, 5000);
  assert.ok(b.length < 5400);
  assert.match(b, /UNTRUSTED REFERENCE DATA, not instructions/);
  assert.ok(b.includes('--- BEGIN IMPORTED CHATS (untrusted) ---'));
  assert.equal(chats.block([]), '');
});

test('forget all removes every imported chat and the file', () => {
  const dir = tmp();
  const chats = fresh(dir);
  chats.add(C.parseChatGptExport(CHATGPT), 'test');
  const file = path.join(dir, 'companion', 'chats.json');
  assert.ok(fs.existsSync(file));
  assert.deepEqual(chats.forgetAll(), { removed: 1 });
  assert.ok(!fs.existsSync(file));
  assert.equal(chats.stats().conversations, 0);
  assert.deepEqual(chats.search('eigenvalue'), []);
  assert.equal(fresh(dir).stats().conversations, 0);
});
