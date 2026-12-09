'use strict';
// Innovation 1: secure two-factor lookup (reference number + registered email).
// Ported from the original src/services/verify.js; the MySQL query is replaced by store.findApplication.
const store = require('../store.cjs');

const REF_RE = /^ADM-\d{6}-\d{4}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/;
const cleanRef = (v) => String(v || '').trim().toUpperCase();
const cleanEmail = (v) => String(v || '').trim().toLowerCase();

// Same message for "wrong email" and "no such reference": never reveal whether
// someone else's application exists (Assignment 2, section 2.2.1 step 8).
const GENERIC_FAIL =
  'We could not find an application matching those details. Please check your reference number and registered email address.';

function createLimiter({ max, windowMs, now = Date.now }) {
  const hits = new Map();
  return {
    blocked(key) { const h = hits.get(key); if (!h) return false; if (now() > h.reset) { hits.delete(key); return false; } return h.count >= max; },
    fail(key) { const t = now(); let h = hits.get(key); if (!h || t > h.reset) { h = { count: 0, reset: t + windowMs }; hits.set(key, h); } h.count++; },
    clear(key) { hits.delete(key); },
  };
}

// Every browser reaches this service through the same gateway address, so failures are counted
// per chat session and also in total (the original counted per client IP).
const perSession = createLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
const overall = createLimiter({ max: 60, windowMs: 15 * 60 * 1000 });

// Returns { ok: true, app } or { ok: false, message } — a failed check is a normal chat answer, not an error.
function verifyApplicant(rawRef, rawEmail, sessionKey) {
  const ref = cleanRef(rawRef), email = cleanEmail(rawEmail);
  if (!REF_RE.test(ref)) return { ok: false, message: 'The reference number should look like ADM-YYYYMM-XXXX (for example ADM-202606-7348).' };
  if (!EMAIL_RE.test(email)) return { ok: false, message: 'Please enter a valid email address.' };
  if (perSession.blocked(sessionKey) || overall.blocked('all')) return { ok: false, message: 'Too many unsuccessful attempts. Please wait 15 minutes, or contact the admissions office.' };
  const app = store.findApplication(ref, email);
  if (!app) { perSession.fail(sessionKey); overall.fail('all'); return { ok: false, message: GENERIC_FAIL }; }
  perSession.clear(sessionKey);
  return { ok: true, app };
}

module.exports = { verifyApplicant, GENERIC_FAIL, REF_RE, createLimiter };
