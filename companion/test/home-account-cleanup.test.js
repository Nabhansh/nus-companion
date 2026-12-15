'use strict';
// Proves the renderer no longer references any obsolete account IPC channels or
// account UI after the Publik/account backend removal. The deleted account
// modules (account.js, account-link.js, account-offer.js, entitlement.js,
// settings-sync.js) must not be reachable from the home renderer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const HOME = path.join(__dirname, '..');

function read(rel) { return fs.readFileSync(path.join(HOME, rel), 'utf8'); }

const homeJs = read('home/home.js');
const homeHtml = read('home/index.html');
const homePreload = read('home/preload.js');
const homeShare = read('home/share.js');

// IPC channel names that must never be invoked from the home renderer.
const OBSOLETE_CHANNELS = [
  'account:status', 'account:signin', 'account:signout', 'account:cancel',
  'account:unlink', 'account:link', 'account:sync', 'account:sync-now',
  'account:delete', 'account:dismiss',
];

test('home.js makes no calls to deleted account IPC channels', () => {
  for (const ch of OBSOLETE_CHANNELS) {
    assert.ok(!homeJs.includes(`'home:${ch}'`) && !homeJs.includes(`"home:${ch}"`),
      `home.js must not invoke home:${ch}`);
  }
  // No api.account* method calls may remain.
  assert.ok(!/api\.account\w*\(/.test(homeJs), 'home.js must not call api.account* methods');
  // No paintAccount / accountSignIn / accountStatus remnants.
  assert.ok(!/paintAccount|accountSignIn|accountStatus/.test(homeJs),
    'home.js must not reference paintAccount, accountSignIn, or accountStatus');
});

test('index.html has no account sign-in / subscription / linking / sync UI', () => {
  assert.ok(!/account-offer|account-signin|account-offer-signin|account-offer-later/.test(homeHtml),
    'index.html must not contain the account-offer section or its buttons');
  assert.ok(!idRe('account-out') && !idRe('account-in') && !idRe('account-pending') &&
    !idRe('account-email') && !idRe('account-link') && !idRe('account-plan') &&
    !idRe('account-sync') && !idRe('account-unlink') && !idRe('account-relink') &&
    !idRe('account-delete') && !idRe('account-note'), 'index.html must not contain account DOM ids');
  function idRe(id) { return new RegExp('id="' + id + '"').test(homeHtml); }
});

test('preload.js exposes no account methods or channels', () => {
  assert.ok(!/account/.test(homePreload), 'preload.js must not reference account at all');
  // The on() whitelist must not carry a home:account channel.
  assert.ok(!/home:account/.test(homePreload), 'preload.js must not whitelist home:account');
});

test('share.js has no account references', () => {
  assert.ok(!/account/.test(homeShare), 'share.js must not reference account');
});
