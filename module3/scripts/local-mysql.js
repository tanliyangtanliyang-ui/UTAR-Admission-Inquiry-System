'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const mysql = require('mysql2/promise');

const project = path.resolve(__dirname, '..');
const local = path.join(project, 'database', 'local');
const data = path.join(local, 'mysql84');
const ini = path.join(local, 'my.ini');
const secretsFile = path.join(local, 'credentials.json');
const manifestFile = path.join(local, 'instance.json');
const binary = 'C:\\Program Files\\MySQL\\MySQL Server 8.4\\bin\\mysqld.exe';
const client = path.join(path.dirname(binary), 'mysql.exe');
const port = 3307;

function assertPaths() {
  for (let item = data; ; item = path.dirname(item)) {
    if (fs.existsSync(item)) {
      if (fs.lstatSync(item).isSymbolicLink() || fs.realpathSync.native(item).toLowerCase() !== path.resolve(item).toLowerCase()) {
        throw new Error(`Refusing a redirected/junction path: ${item}`);
      }
    }
    if (path.dirname(item) === item) break;
  }
  for (const name of ['mysql84/ibdata1', 'credentials.json', 'my.ini', 'instance.json']) {
    execFileSync('git', ['check-ignore', '--quiet', path.join(local, name)], { cwd: project, windowsHide: true });
  }
}

function secrets() { return JSON.parse(fs.readFileSync(secretsFile, 'utf8')); }
function redact(text) {
  let value = String(text);
  if (fs.existsSync(secretsFile)) {
    for (const entry of Object.values(secrets().accounts)) if (entry.password) value = value.split(entry.password).join('[REDACTED]');
  }
  return value;
}
function writePrivate(file, text) { fs.writeFileSync(file, text, { flag: 'wx', mode: 0o600 }); }
function filePath(file) { return file.replaceAll('\\', '/'); }
function normalized(file) { return path.resolve(file).toLowerCase(); }
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connection(account = 'root', database) {
  const entry = secrets().accounts[account];
  if (!entry) throw new Error(`Unknown dedicated account ${account}`);
  return mysql.createConnection({ host: '127.0.0.1', port, ...entry, database,
    connectTimeout: 5000, timezone: 'Z', multipleStatements: false,
    supportBigNumbers: true, bigNumberStrings: true });
}

async function identity(conn) {
  const [rows] = await conn.query({ sql: `SELECT @@version AS version, @@port AS port, @@datadir AS datadir,
    @@basedir AS basedir, @@server_uuid AS uuid, @@bind_address AS bindAddress,
    @@pid_file AS pidFile, @@session.time_zone AS sessionTimezone`, timeout: 5000 });
  const info = rows[0];
  if (normalized(info.datadir) !== normalized(data) || Number(info.port) !== port || info.bindAddress !== '127.0.0.1' || !info.version.startsWith('8.4.9')) {
    throw new Error('Connected server does not match the dedicated Module 3 identity');
  }
  if (fs.existsSync(manifestFile) && JSON.parse(fs.readFileSync(manifestFile, 'utf8')).uuid !== info.uuid) {
    throw new Error('Dedicated server UUID does not match the saved manifest');
  }
  return info;
}

function processIdentity(pid) {
  if (!Number.isInteger(pid) || pid < 1) throw new Error('Invalid dedicated server PID');
  const command = `$p=Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}'; if($null -eq $p){throw 'Server process not found'}; $o=Invoke-CimMethod -InputObject $p -MethodName GetOwner; [pscustomobject]@{pid=$p.ProcessId;executable=$p.ExecutablePath;commandLine=$p.CommandLine;owner=$o.User} | ConvertTo-Json -Compress`;
  const info = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', windowsHide: true }).trim());
  if (normalized(info.executable) !== normalized(binary) || !info.commandLine.toLowerCase().includes(ini.toLowerCase())) {
    throw new Error('PID is not the dedicated configured MySQL process');
  }
  return info;
}

function verifyProcess(info) {
  if (normalized(info.pidFile) !== normalized(path.join(local, 'mysqld.pid'))) throw new Error('Unexpected PID file path');
  const pid = Number(fs.readFileSync(info.pidFile, 'utf8').trim());
  const process = processIdentity(pid);
  return { pid, owner: process.owner };
}

async function assertPortFree() {
  await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', () => reject(new Error('Port 3307 is already occupied; no initialization/start attempted')));
    probe.listen(port, '127.0.0.1', () => probe.close(resolve));
  });
}

async function initialize() {
  assertPaths();
  await assertPortFree();
  if (fs.existsSync(data) && fs.readdirSync(data).length) throw new Error('Data directory is not empty; initialization refused');
  if (fs.existsSync(ini) || fs.existsSync(secretsFile)) throw new Error('Local setup already exists; no reset/reinitialization is permitted');
  for (const name of ['mysql84', 'logs', 'tmp', 'exports']) fs.mkdirSync(path.join(local, name), { recursive: true });
  assertPaths();
  const accounts = {};
  for (const name of ['root', 'dev_owner', 'test_owner', 'dev_reader', 'test_reader', 'dev_curator', 'test_curator', 'dev_governor', 'test_governor']) {
    accounts[name] = { user: name === 'root' ? 'root' : `m3_${name}`, password: crypto.randomBytes(32).toString('base64url') };
  }
  writePrivate(secretsFile, JSON.stringify({ accounts }, null, 2));
  const settingPath = (name) => `"${filePath(path.join(local, name))}"`;
  writePrivate(ini, `[mysqld]\nbasedir="${filePath(path.dirname(path.dirname(binary)))}"\ndatadir=${settingPath('mysql84')}\nport=3307\nbind-address=127.0.0.1\nmysqlx=OFF\npersisted-globals-load=OFF\ndefault-time-zone=+00:00\ncharacter-set-server=utf8mb4\ncollation-server=utf8mb4_0900_ai_ci\nsql-mode=ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION\nlog-error=${settingPath('logs/mysql-error.log')}\npid-file=${settingPath('mysqld.pid')}\ntmpdir=${settingPath('tmp')}\nsecure-file-priv=${settingPath('exports')}\nlocal-infile=OFF\nskip-log-bin\ngeneral-log=OFF\nslow-query-log=OFF\nmax-connections=30\ninnodb-buffer-pool-size=128M\ninnodb-lock-wait-timeout=5\n`);
  // Offline bootstrap: no network listener is opened by --initialize-insecure.
  // The first real startup MUST execute the password assignment before accepting clients.
  writePrivate(path.join(local, 'bootstrap.sql'), `ALTER USER 'root'@'localhost' IDENTIFIED BY '${accounts.root.password}';\n`);
  await new Promise((resolve, reject) => {
    const child = spawn(binary, [`--defaults-file=${ini}`, '--initialize-insecure'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let diagnostic = '';
    child.stdout.on('data', (chunk) => { diagnostic += chunk; });
    child.stderr.on('data', (chunk) => { diagnostic += chunk; });
    child.on('error', reject);
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`Offline initialization failed (${code}); state preserved. ${redact(diagnostic)}`)));
  });
  writePrivate(path.join(local, 'initialized.json'), JSON.stringify({ initializedAt: new Date().toISOString(), dataDirectory: data }));
  console.log('Dedicated offline data directory initialized. Credentials remain in ignored local configuration.');
}

async function start() {
  assertPaths();
  if (!fs.existsSync(path.join(local, 'initialized.json'))) throw new Error('Initialization marker missing; initialization will not run automatically');
  try {
    const existing = await connection();
    try { const info = await identity(existing); console.log(JSON.stringify({ status: 'already_running', ...verifyProcess(info), port, datadir: info.datadir })); return; }
    finally { await existing.end(); }
  } catch (error) { if (error.code !== 'ECONNREFUSED') throw error; }
  await assertPortFree();
  const args = [`--defaults-file=${ini}`];
  const bootstrap = path.join(local, 'bootstrap.sql');
  if (fs.existsSync(bootstrap)) args.push(`--init-file=${filePath(bootstrap)}`);
  const child = spawn(binary, args, { detached: true, windowsHide: true, stdio: 'ignore' });
  child.on('error', (error) => { console.error(redact(error.message)); });
  child.unref();
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await pause(500);
    let conn;
    try {
      conn = await connection();
      const info = await identity(conn);
      const process = verifyProcess(info);
      if (!fs.existsSync(manifestFile)) writePrivate(manifestFile, JSON.stringify({ uuid: info.uuid, binary, dataDirectory: data, port }, null, 2));
      if (fs.existsSync(bootstrap)) fs.unlinkSync(bootstrap);
      console.log(JSON.stringify({ status: 'running', ...process, port, datadir: info.datadir, version: info.version }));
      return;
    } catch (error) {
      if (!['ECONNREFUSED', 'PROTOCOL_CONNECTION_LOST'].includes(error.code)) throw error;
    } finally { if (conn) await conn.end(); }
  }
  throw new Error('Dedicated server did not become ready within 20 seconds. Files preserved; inspect ignored local error log.');
}

async function status(stop = false) {
  assertPaths();
  const conn = await connection();
  try {
    const info = await identity(conn);
    const process = verifyProcess(info);
    if (stop) {
      await conn.query({ sql: 'SHUTDOWN', timeout: 10000 });
      for (let attempt = 0; attempt < 40; attempt += 1) {
        try { global.process.kill(process.pid, 0); } catch (error) { if (error.code === 'ESRCH') { console.log('Dedicated Module 3 MySQL instance stopped gracefully.'); return; } throw error; }
        await pause(250);
      }
      throw new Error('Shutdown requested; process exit not yet confirmed. No force termination attempted.');
    }
    console.log(JSON.stringify({ status: 'running', ...process, ...info }));
  } finally { await conn.end(); }
}

async function runSql(account, database, sql) {
  const allowed = { dev_owner: 'utar_module3_dev', test_owner: 'utar_module3_test', root: 'mysql' };
  if (allowed[account] !== database) throw new Error('Native SQL execution target/account is not authorized');
  const guard = await connection();
  try { verifyProcess(await identity(guard)); } finally { await guard.end(); }
  const entry = secrets().accounts[account];
  if (!entry) throw new Error('Unknown dedicated migration account');
  const optionFile = path.join(local, `client-${crypto.randomUUID()}.cnf`);
  writePrivate(optionFile, `[client]\nprotocol=TCP\nhost=127.0.0.1\nport=3307\nuser=${entry.user}\npassword=${entry.password}\ndefault-character-set=utf8mb4\n`);
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(client, [`--defaults-file=${optionFile}`, '--no-login-paths', '--batch', '--binary-mode', `--database=${database}`], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.on('error', reject);
      child.on('exit', (code) => code === 0 ? resolve(stdout) : reject(new Error(`MySQL client failed (${code}): ${redact(stderr)}`)));
      child.stdin.end(`SET SESSION time_zone = '+00:00';\n${sql}\n`);
    });
  } finally { fs.unlinkSync(optionFile); }
}

if (require.main === module) {
  const actions = { init: initialize, start, status: () => status(), stop: () => status(true) };
  const action = actions[process.argv[2]];
  if (!action) { console.error('Usage: node scripts/local-mysql.js init|start|status|stop'); process.exitCode = 1; }
  else action().catch((error) => { console.error(redact(error.message)); process.exitCode = 1; });
}

module.exports = { project, local, data, port, connection, identity, runSql, secrets, redact, assertPaths };
