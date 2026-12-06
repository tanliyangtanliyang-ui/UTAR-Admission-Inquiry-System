'use strict';

const { createApp } = require('./app');
const config = require('./config');

if (require.main === module) {
  const host = config.host === 'localhost' ? '127.0.0.1' : config.host;
  if (!['127.0.0.1', '::1'].includes(host)) throw new Error('Module 3 requires a loopback HOST.');
  const authority = host === '::1' ? '[::1]' : host;
  const runtime = require('./runtime').createRuntime(config);
  const server = createApp(runtime).listen(config.port, host, () => {
    console.log(`Module 3 API: http://${authority}:${config.port}/api/module3/health`);
  });

  let closing = false;
  async function stop() {
    if (closing) return;
    closing = true;
    try {
      if (server.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    } catch { process.exitCode = 1; }
    try { await runtime.end(); }
    catch { process.exitCode = 1; }
  }
  server.on('error', (error) => {
    console.error('Module 3 could not start:', error.message);
    process.exitCode = 1;
    void stop();
  });

  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
}
