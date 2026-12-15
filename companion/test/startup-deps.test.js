'use strict';
// Startup dependency test: walks every relative require() reachable from the app's
// main entry (src/main-companion.js) and fails if any target file is missing.
//
// Runs before packaging so a deleted or renamed module (for example
// companion/src/guide/solve-budget after a provider migration) is caught here as
// a test failure instead of as a "Cannot find module" Windows startup crash.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const ENTRY = path.join(ROOT, 'src', 'main-companion.js');
const REQUIRE_RE = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

function resolveRelative(fromFile, specifier) {
  if (!specifier.startsWith('.')) return null; // bare package names are not relative imports
  const base = path.dirname(fromFile);
  const candidates = [
    path.join(base, specifier),
    path.join(base, specifier + '.js'),
    path.join(base, specifier, 'index.js'),
  ];
  for (const candidate of candidates) {
    try { if (fs.statSync(candidate).isFile()) return candidate; } catch (_) { /* not this candidate */ }
  }
  return null;
}

test('startup dependencies: all relative imports reachable from the app entry resolve', (t) => {
  const seen = new Set();
  const missing = [];
  const stack = [ENTRY];

  while (stack.length) {
    const file = stack.pop();
    const key = path.relative(ROOT, file);
    if (seen.has(key)) continue;
    seen.add(key);

    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch (_) {
      missing.push({ file: key, spec: '<entry>', reason: 'unreadable' });
      continue;
    }

    for (const match of text.matchAll(REQUIRE_RE)) {
      const spec = match[1];
      if (!spec.startsWith('.')) continue; // bare module names (node built-ins / packages) are not relative imports
      const resolved = resolveRelative(file, spec);
      if (!resolved) {
        missing.push({ file: key, spec });
        continue;
      }
      const resolvedKey = path.relative(ROOT, resolved);
      if (!seen.has(resolvedKey)) stack.push(resolved);
    }
  }

  assert.deepStrictEqual(missing, [], 'Unresolved relative imports reachable from startup:\n' + JSON.stringify(missing, null, 2));
});
