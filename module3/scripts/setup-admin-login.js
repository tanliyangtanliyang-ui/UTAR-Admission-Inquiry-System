'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const readline = require('node:readline');
const { Writable } = require('node:stream');
const { randomBytes } = require('node:crypto');
const { localDevelopmentPool, loginPath } = require('../backend/runtime');
const { createAdminRepository } = require('../backend/admin/repository');
const { hashPassword } = require('../backend/admin/auth');
const { verifiedWindowsIdentity } = require('./provenance-operations');
const local = require('./local-mysql');

async function secret(prompt) {
  const muted = new Writable({ write(_chunk, _encoding, next) { next(); } });
  const input = readline.createInterface({ input: process.stdin, output: muted, terminal: true, historySize: 0 });
  try {
    process.stdout.write(prompt);
    return await new Promise((resolve, reject) => {
      input.once('line', resolve);
      input.once('SIGINT', () => reject(new Error('Cancelled')));
      input.once('close', () => reject(new Error('Cancelled')));
    });
  } finally { input.close(); process.stdout.write('\n'); }
}

async function setup() {
  assert(process.argv.length === 3 && process.argv[2] === '--create' && process.stdin.isTTY && process.stdout.isTTY,
    'Run the create operation in a private interactive terminal');
  local.assertPaths();
  assert(!fs.existsSync(loginPath), 'An administrator verifier already exists');
  const subject = verifiedWindowsIdentity().subject;
  const database = localDevelopmentPool('curator');
  try {
    const actor = await createAdminRepository(database).actor(subject);
    assert(actor?.id === '1' && actor.roles.includes('CURATOR'), 'The local identity has no existing Module 3 Curator binding');
  } finally { await database.end(); }
  const first = await secret('New Module 3 passphrase (at least 16 characters): ');
  assert(first.length >= 16 && Buffer.byteLength(first) <= 256, 'Passphrase length requirements were not met');
  assert.equal(first === await secret('Confirm passphrase: '), true, 'Passphrases differ');
  const salt = randomBytes(32);
  const verifier = await hashPassword(first, salt);
  fs.writeFileSync(loginPath, JSON.stringify({ salt: salt.toString('hex'), verifier: verifier.toString('hex') }) + '\n', { flag: 'wx', mode: 0o600 });
  console.log('Local application verifier saved. Restart Module 3 to enable administrator login.');
}

setup().catch(() => { console.error('Local login setup did not complete. Check the private terminal, curator binding, passphrase and existing verifier.'); process.exitCode = 1; });
