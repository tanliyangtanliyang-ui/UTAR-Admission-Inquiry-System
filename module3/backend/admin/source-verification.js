'use strict';

const https = require('node:https');
const { lookup } = require('node:dns/promises');
const { BlockList, SocketAddress, isIP } = require('node:net');
const { bytesHash } = require('../../scripts/controlled-import-batch');

const trusted = ['utar.edu.my', 'mqa.gov.my', 'customs.gov.my'];
const blocked = new BlockList();
for (const cidr of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12',
  '192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24',
  '224.0.0.0/3','2001::/23','2001:db8::/32','2002::/16','3fff::/20']) {
  const [address, prefix] = cidr.split('/');
  blocked.addSubnet(address, Number(prefix), isIP(address) === 6 ? 'ipv6' : 'ipv4');
}
const globalIPv6 = new BlockList();
globalIPv6.addSubnet('2000::', 3, 'ipv6');
const formats = new Set(['text/html','application/xhtml+xml','application/pdf','text/plain','image/png','image/jpeg','image/webp','image/gif']);
const redirectCodes = new Set([301, 302, 303, 307, 308]);

class RetrievalError extends Error {
  constructor(outcome) { super(outcome); this.outcome = outcome; }
}

function safeDestination(address) {
  const family = isIP(address);
  if (!family || (family === 6 && !globalIPv6.check(address, 'ipv6'))) return false;
  return !blocked.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

function approvedUrl(value) {
  let url;
  try { url = new URL(value); }
  catch { throw new RetrievalError('unsafe_destination'); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.href.length > 2048 ||
      !trusted.some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`))) throw new RetrievalError('unsafe_destination');
  url.hash = '';
  return url;
}

function withDeadline(promise, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new RetrievalError('timeout'));
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

const canonicalAddress = address => new SocketAddress({ address, family: isIP(address) === 6 ? 'ipv6' : 'ipv4' }).address;

function httpsResponse(url, destination, signal, idleTimeoutMs) {
  return new Promise((resolve, reject) => {
    const agent = new https.Agent({ keepAlive: false, proxyEnv: {} });
    const request = https.request(url, {
      agent, signal, family: destination.family, autoSelectFamily: false, rejectUnauthorized: true,
      headers: { 'Accept-Encoding': 'identity', 'User-Agent': 'UTAR-Module3-SourceVerification' },
      lookup: (_host, options, callback) => options.all ? callback(null, [destination]) : callback(null, destination.address, destination.family)
    }, resolve);
    request.on('socket', socket => socket.once('connect', () => {
      if (!socket.remoteAddress || canonicalAddress(socket.remoteAddress) !== canonicalAddress(destination.address)) {
        request.destroy(new RetrievalError('unsafe_destination'));
      }
    }));
    request.on('error', reject);
    request.on('close', () => agent.destroy());
    request.setTimeout(idleTimeoutMs, () => request.destroy(new RetrievalError('timeout')));
    request.end();
  });
}

function createSourceVerifier({ repository, resolve = host => lookup(host, { all: true }), transport = httpsResponse,
  byteLimit = 8 * 1024 * 1024, deadlineMs = 10000, idleTimeoutMs = 4000, maxRedirects = 3 }) {
  return async function verify(sourceId) {
    const source = await repository.source(sourceId);
    if (!source) return null;
    const signal = AbortSignal.timeout(deadlineMs);
    const result = { sourceId: source.id, requestedUrl: source.url, checkedAt: null, finalUrl: null, httpStatus: null,
      redirectCount: 0, accessible: null, outcome: 'uncertain', contentSha256: null, contentType: null };
    let body = null;
    try {
      let url = approvedUrl(source.url);
      for (;;) {
        const addresses = await withDeadline(Promise.resolve().then(() => resolve(url.hostname)), signal);
        if (!addresses.length || !addresses.every(item => item.family === isIP(item.address) && safeDestination(item.address))) {
          throw new RetrievalError('unsafe_destination');
        }
        const response = await withDeadline(transport(url, addresses[0], signal, idleTimeoutMs), signal);
        result.finalUrl = url.href;
        result.httpStatus = response.statusCode;
        if (redirectCodes.has(response.statusCode)) {
          response.destroy();
          if (!response.headers.location || result.redirectCount >= maxRedirects) throw new RetrievalError('redirect_limit_or_missing_location');
          result.redirectCount++;
          let target;
          try { target = new URL(response.headers.location, url); }
          catch { throw new RetrievalError('unsafe_destination'); }
          url = approvedUrl(target);
          continue;
        }
        if (response.statusCode !== 200) {
          response.destroy();
          if ([404, 410].includes(response.statusCode)) { result.accessible = false; result.outcome = 'broken'; }
          break;
        }
        result.accessible = true;
        const format = response.headers['content-type']?.split(';', 1)[0].trim().toLowerCase();
        if (!formats.has(format) || (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity')) {
          response.destroy();
          throw new RetrievalError('unsupported_content');
        }
        if (Number(response.headers['content-length']) > byteLimit) { response.destroy(); throw new RetrievalError('oversized'); }
        body = await withDeadline((async () => {
          let size = 0;
          const chunks = [];
          for await (const chunk of response) {
            size += chunk.length;
            if (size > byteLimit) { response.destroy(); throw new RetrievalError('oversized'); }
            chunks.push(chunk);
          }
          if (!size) throw new RetrievalError('empty_response');
          return Buffer.concat(chunks, size);
        })(), signal);
        result.contentType = format;
        result.contentSha256 = bytesHash(body);
        result.outcome = !source.latestHash ? 'retrieved' : result.contentSha256 === source.latestHash ? 'unchanged' : 'changed';
        break;
      }
    } catch (error) {
      result.outcome = signal.aborted ? 'timeout' : error instanceof RetrievalError ? error.outcome : 'uncertain';
    }
    result.checkedAt = new Date().toISOString();
    return { result, body };
  };
}

module.exports = { createSourceVerifier, safeDestination };
