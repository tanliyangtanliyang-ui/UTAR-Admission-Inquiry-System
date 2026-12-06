'use strict';

const fs = require('node:fs');
const path = require('node:path');

const rootEnv = path.join(__dirname, '..', '.env');
const envPath = fs.existsSync(rootEnv) ? rootEnv : path.join(__dirname, '..', 'database', 'local', 'app.env');
if (fs.existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

function port(value, fallback, name) {
  const parsed = Number(value ?? fallback);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`${name} must be an integer between 1 and 65535.`);
  }
  return parsed;
}

function readConfig(env) {
  const runtime = env.MODULE3_RUNTIME || 'local';
  if (!['local', 'simulation', 'team'].includes(runtime)) throw new Error('MODULE3_RUNTIME must be local, simulation or team.');
  return {
    host: env.HOST || '127.0.0.1',
    port: port(env.PORT, 3000, 'PORT'),
    runtime,
    // Legacy standalone database probes still use the existing local configuration.
    get database() {
      return { host: env.DB_HOST || '127.0.0.1', port: port(env.DB_PORT, 3307, 'DB_PORT'),
        database: env.DB_NAME || 'utar_module3_dev', user: env.DB_USER, password: env.DB_PASSWORD };
    },
    get teamReader() {
      const { MODULE3_READER_DATABASE: database, MODULE3_READER_USER: user, MODULE3_READER_PASSWORD: password } = env;
      if (!database || !user || !password) return null;
      const host = env.MODULE3_READER_HOST || '127.0.0.1';
      if (!['127.0.0.1', '::1'].includes(host) || !/^[a-z0-9_]{1,64}$/i.test(database) || /(?:^|_)test(?:_|$)/i.test(database) ||
          /^(?:root$|m3_test_|m3_dev_(?:owner|curator|governor)$)/i.test(user)) {
        throw new Error('Team reader requires a restricted local non-test database account.');
      }
      return { host, port: port(env.MODULE3_READER_PORT, 3307, 'MODULE3_READER_PORT'), database, user, password };
    }
  };
}

module.exports = readConfig(process.env);
module.exports.readConfig = readConfig;
