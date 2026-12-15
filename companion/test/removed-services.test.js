'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createLLM, GROQ_BASE_URL } = require('../src/llm');

const root = path.resolve(__dirname, '..', '..');
const retiredNames = [
  ['pub', 'lik'], ['pot', 'lakai'], ['type', 'safe'], ['gem', 'ini'],
  ['nvid', 'ia'], ['nvid', 'ia', '_n', 'im'], ['n', 'im'], ['anthro', 'pic'], ['cl', 'aude'], ['j', 'ev'],
].map((parts) => parts.join(''));

function projectFiles(dir, relative = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && ['node_modules', '.git', 'dist', 'build', 'release', '.cache'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = path.join(relative, entry.name);
    if (entry.isDirectory()) out.push(...projectFiles(full, rel));
    else if (entry.isFile()) out.push({ full, rel });
  }
  return out;
}

test('removed service names are absent from project text', () => {
  const matches = [];
  for (const file of projectFiles(root)) {
    const stat = fs.statSync(file.full);
    if (stat.size > 2 * 1024 * 1024) continue;
    const buffer = fs.readFileSync(file.full);
    if (buffer.includes(0)) continue;
    const text = buffer.toString('utf8');
    for (const name of retiredNames) {
      const re = new RegExp('\\b' + name + '\\b', 'i');
      if (re.test(text)) matches.push(file.rel + ': ' + name);
    }
  }
  assert.deepEqual(matches, []);
});

test('Groq is the only key and provider accepted by the answer client', () => {
  const legacyProvider = ['open', 'ai'].join('');
  const removedProvider = ['gem', 'ini'].join('');
  const llm = createLLM({
    provider: legacyProvider,
    apiKeys: { groq: 'gsk_only_key', [legacyProvider]: 'legacy_key', [removedProvider]: 'another_legacy_key' },
    models: {
      groq: { fast: 'llama-3.1-8b-instant', smart: 'llama-3.3-70b-versatile' },
      [legacyProvider]: { fast: 'legacy-model' },
      [removedProvider]: { fast: 'another-model' },
    },
  });
  assert.equal(GROQ_BASE_URL, 'https://api.groq.com/openai/v1');
  assert.equal(llm.provider, 'groq');
  assert.equal(llm.apiKey, 'gsk_only_key');
  assert.equal(llm.model, 'llama-3.1-8b-instant');
  assert.equal(llm.ready, true);
});

test('memory imports expose only ChatGPT archive sources', () => {
  const html = fs.readFileSync(path.join(root, 'companion/home/index.html'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main-companion.js'), 'utf8');
  const { createMemory } = require('../src/memory');
  const { parseChatMarkdown } = require('../src/recall/chats');
  assert.match(html, /<select id="memory-source"[\s\S]*?<option value="chatgpt">ChatGPT<\/option>[\s\S]*?<\/select>/);
  assert.doesNotMatch(html, /another assistant|value="ai"/i);
  assert.match(main, /if \(source !== 'chatgpt'\) throw new Error\('Unknown source\.'\)/);
  assert.throws(() => createMemory().merge('ai', []), /Unknown source/);
  assert.equal(parseChatMarkdown('---\ntitle: Unattributed\n---\n\n**Assistant:** text', 'unattributed.md'), null);
});
