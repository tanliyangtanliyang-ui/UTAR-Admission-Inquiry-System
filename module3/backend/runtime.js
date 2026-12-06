'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createDatabasePool } = require('./database');
const { createAdminRepository } = require('./admin/repository');
const { createAuthenticator } = require('./admin/auth');
const { createSourceVerifier } = require('./admin/source-verification');
const { createOfficialRepository } = require('./official/repository');
const { loadBundle } = require('../scripts/check-consolidated-datasets');
const { readArtifactFrom } = require('../scripts/controlled-import-batch');
const { verifiedWindowsIdentity } = require('../scripts/provenance-operations');
const local = require('../scripts/local-mysql');

const loginPath = path.join(local.local, 'admin-login.json');
const database = 'utar_module3_dev';
const withoutDatabase = () => ({ end: async () => {} });

function localDevelopmentPool(role) {
  if (!['reader','curator'].includes(role)) throw new Error('Invalid Module 3 development runtime role');
  const { user, password } = local.secrets().accounts[`dev_${role}`];
  if (user !== `m3_dev_${role}`) throw new Error('Unexpected development database principal');
  return createDatabasePool({ host: '127.0.0.1', port: 3307, database, user, password });
}

function createDevelopmentRuntime() {
  if (!fs.existsSync(path.join(local.local, 'credentials.json'))) return withoutDatabase();
  let reader;
  let curator;
  let admin;
  try { reader = localDevelopmentPool('reader'); }
  catch { console.warn('Module 3 local official reader is unavailable.'); }
  if (fs.existsSync(loginPath)) {
    try {
      local.assertPaths();
      if (fs.lstatSync(loginPath).isSymbolicLink()) throw new Error('Redirected administrator verifier');
      const { salt, verifier } = JSON.parse(fs.readFileSync(loginPath, 'utf8'));
      const { subject } = verifiedWindowsIdentity();
      curator = localDevelopmentPool('curator');
      const repository = createAdminRepository(curator);
      const auth = createAuthenticator({ credential: { salt, verifier, subject, actorId: '1' }, actorForSubject: repository.actor });
      let bundle;
      admin = { auth, repository, verifySource: createSourceVerifier({ repository }), readArtifact: ref => readArtifactFrom(bundle ??= loadBundle(), ref) };
    } catch { console.error('Module 3 local administrator login is disabled.'); }
  }
  return { officialReader: reader ? createOfficialRepository(reader) : undefined, admin,
    end: async () => { await Promise.allSettled([reader?.end(), curator?.end()]); } };
}

function createRuntime(config) {
  if (config.runtime === 'simulation') return withoutDatabase();
  if (config.runtime === 'local') return createDevelopmentRuntime();
  try {
    const settings = config.teamReader;
    if (!settings) return withoutDatabase();
    const reader = createDatabasePool(settings);
    return { officialReader: createOfficialRepository(reader), end: () => reader.end() };
  } catch {
    console.warn('Module 3 team official reader is unavailable.');
    return withoutDatabase();
  }
}

module.exports = { createRuntime, createDevelopmentRuntime, localDevelopmentPool, loginPath };
