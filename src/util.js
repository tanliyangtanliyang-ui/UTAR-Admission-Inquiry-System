const crypto = require('crypto');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Lets async Express handlers pass errors to the error middleware.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- Signed tokens (live-chat sessions & officer logins) ----------
const APP_SECRET = process.env.APP_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.APP_SECRET) {
  console.warn('[warn] APP_SECRET is not set: live-chat links and officer logins reset on every restart.');
}

function sign(value) {
  return crypto.createHmac('sha256', APP_SECRET).update(String(value)).digest('hex').slice(0, 40);
}

function verifySig(value, token) {
  if (typeof token !== 'string') return false;
  const expected = Buffer.from(sign(value));
  const given = Buffer.from(token);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// Constant-time string comparison (compares HMACs of both values).
function safeEqual(a, b) {
  return verifySig(a, sign(b));
}

// ---------- IDs: 1 uppercase prefix + 4 random digits (e.g. A4829) ----------
function randomId(prefix) {
  return prefix + crypto.randomInt(1000, 10000);
}

// Runs insertFn(id) with fresh random ids until the primary key does not collide.
async function insertWithId(prefix, insertFn) {
  for (let i = 0; i < 40; i++) {
    const id = randomId(prefix);
    try {
      await insertFn(id);
      return id;
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY' && /PRIMARY/i.test(e.message)) continue;
      throw e;
    }
  }
  throw new Error(`Could not allocate a free ${prefix}xxxx id`);
}

// ---------- Time (Asia/Kuala_Lumpur, UTC+8, no DST) ----------
function klParts(date = new Date()) {
  const d = new Date(date.getTime() + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return {
    yyyy: String(d.getUTCFullYear()),
    yy: p(d.getUTCFullYear() % 100),
    mm: p(d.getUTCMonth() + 1),
    dd: p(d.getUTCDate()),
    hh: p(d.getUTCHours()),
    mi: p(d.getUTCMinutes()),
    ss: p(d.getUTCSeconds()),
  };
}

function klDateTime(date = new Date()) {
  const p = klParts(date);
  return `${p.yyyy}-${p.mm}-${p.dd} ${p.hh}:${p.mi}:${p.ss}`;
}

// ---------- Input validation ----------
const REF_RE = /^ADM-\d{6}-\d{4}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/;
const cleanRef = (v) => String(v || '').trim().toUpperCase();
const cleanEmail = (v) => String(v || '').trim().toLowerCase();
const cleanText = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// ---------- Simple in-memory limiter for failed verification attempts ----------
function createLimiter({ max, windowMs }) {
  const hits = new Map();
  return {
    blocked(key) {
      const h = hits.get(key);
      if (!h) return false;
      if (Date.now() > h.reset) {
        hits.delete(key);
        return false;
      }
      return h.count >= max;
    },
    fail(key) {
      const now = Date.now();
      let h = hits.get(key);
      if (!h || now > h.reset) {
        h = { count: 0, reset: now + windowMs };
        hits.set(key, h);
      }
      h.count++;
    },
    clear(key) {
      hits.delete(key);
    },
  };
}

const verifyLimiter = createLimiter({ max: 10, windowMs: 15 * 60 * 1000 });

module.exports = {
  HttpError,
  wrap,
  sign,
  verifySig,
  safeEqual,
  randomId,
  insertWithId,
  klParts,
  klDateTime,
  REF_RE,
  EMAIL_RE,
  cleanRef,
  cleanEmail,
  cleanText,
  verifyLimiter,
};
