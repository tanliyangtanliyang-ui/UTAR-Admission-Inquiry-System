'use strict';

const { createHash, randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const derive = promisify(scrypt);

const digest = value => createHash('sha256').update(value).digest('hex');
const hashPassword = (password, salt) => derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });

function createAuthenticator({ credential, actorForSubject, now = Date.now, sessionMs = 30 * 60_000,
  attemptWindowMs = 15 * 60_000, maxAttempts = 6 }) {
  if (!credential || !/^[a-f0-9]{64}$/.test(credential.salt) || !/^[a-f0-9]{128}$/.test(credential.verifier) ||
      typeof credential.subject !== 'string' || !credential.subject || typeof credential.actorId !== 'string') throw new Error('Invalid local login verifier');
  const salt = Buffer.from(credential.salt, 'hex');
  const verifier = Buffer.from(credential.verifier, 'hex');
  const sessions = new Map();
  let attempts = [];
  let deriving = false;

  async function identity() {
    const actor = await actorForSubject(credential.subject);
    return actor?.id === credential.actorId && actor.roles.length ? actor : null;
  }

  return {
    async login(password) {
      const time = now();
      attempts = attempts.filter(at => at + attemptWindowMs > time);
      if (deriving || attempts.length >= maxAttempts) return { limited: true };
      attempts.push(time);
      let matches;
      deriving = true;
      try { matches = timingSafeEqual(await hashPassword(password, salt), verifier); }
      finally { deriving = false; }
      const actor = matches ? await identity() : null;
      if (!actor) return null;
      attempts = [];
      // A successful login rotates this single local account's session.
      sessions.clear();
      const token = randomBytes(32).toString('base64url');
      const expiry = now() + sessionMs;
      sessions.set(digest(token), expiry);
      return { token, expiresAt: new Date(expiry).toISOString(), actor };
    },
    async authenticate(token) {
      const key = digest(token);
      if (!(sessions.get(key) > now())) { sessions.delete(key); return null; }
      const actor = await identity();
      if (!actor) sessions.delete(key);
      return sessions.get(key) > now() ? actor : null;
    },
    logout(token) { sessions.delete(digest(token)); }
  };
}

function createSharedAdministrator({ issuer, issuerKey, readVerifiedIdentity, actorForSubject }) {
  if (typeof issuer !== 'string' || !issuer || typeof issuerKey !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(issuerKey) ||
      typeof readVerifiedIdentity !== 'function' || typeof actorForSubject !== 'function') throw new TypeError('Invalid shared identity adapter');

  return async (request, response) => {
    // The mounting server supplies this callback after authenticating the session
    // or credential. Only the verified issuer and subject participate in lookup.
    const identity = await readVerifiedIdentity(request, response);
    if (identity?.issuer !== issuer || typeof identity.subject !== 'string' || !identity.subject || Buffer.byteLength(identity.subject) > 96) return null;
    const subject = `shared:${issuerKey}:${Buffer.from(identity.subject).toString('base64url')}`;
    return actorForSubject(subject);
  };
}

module.exports = { createAuthenticator, createSharedAdministrator, hashPassword };
