/* Module 2 prototype server (Node.js + Express). PROTO_LEVEL (1-5) switches on the features of Prototype 1..5.

Blocks of the Assignment 2 block diagram:
  1 chat interface    static/index.html, static/chat.js     (staff page: static/admin.html)
  2 understanding     language.js  (+ Rasa NLU in rasa/)
  3 dialogue manager  chat() below: stand-in for the Rasa forms when Rasa is not running
  4 rule engine       engine.js, exposed at /api/rules/... for the Rasa custom actions
  5 rule base         schema.sql, seed.js, db.js
  6 response builder  responses.js
*/
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import * as db from "./db.js";
import * as engine from "./engine.js";
import * as seed from "./seed.js";
import * as responses from "./responses.js";
import * as L from "./language.js";
import { QUESTIONS, PROFILE, HINTS, B, kind, askFromLabel, FIELDS, STREAMS, AREAS, PROGRAMME_TITLES } from "./questions.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LEVEL = Number(process.env.PROTO_LEVEL || "5");
export const CONF_THRESHOLD = 0.5;      // theta in the design: below this, ask to rephrase once, then fall back
const SESSION_TTL = 30 * 60 * 1000;     // ms a conversation is remembered
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
export const SESSIONS = new Map();      // sender -> {slots, intent, asking, misses, t}
const has = (o, k) => Object.hasOwn(o, k);

// Stand-in for Rasa NLU when Rasa is not running (Rasa files are in /rasa). Whole-word phrases with weights:
// specific words count fully, generic ones such as "apply" only a little. Confidence = min(1, sum of weights).
export const INTENT_WORDS = {
  check_requirements: { qualify: 1, qualified: 1, eligible: 1, eligibility: 1, requirement: 1, entry: .6,
    "can i get in": 1, "get into": .8, "can i enter": 1, "foundation for": .5, "want to study": .6, "can i do": .6, "can i take": .6, "want to do": .6, "can i study": .8, meet: .6, layak: 1, syarat: 1, kelayakan: 1,
    minimum: .6, accept: .6, accepted: .6, enough: .6, grade: .8, score: .6, "boleh tak": .8,
    ielts: .5, toefl: .5, muet: .5, pte: .5, qualification: .5, "can i apply": .5, graduate: .4,
    "additional mathematics": .6, math: .4, "can i join": .8, "still apply": .8, "what do i need for": .6 },
  application_steps: { "how do i apply": 1, "how to apply": 1, "how can i apply": 1, "where can i apply": 1,
    procedure: 1, prosedur: 1, step: .8, process: .8, apply: .3, application: .3, mohon: .4,
    memohon: .6, permohonan: .3, cara: .6, "macam mana": .6, bagaimana: .6, register: .6, online: .6,
    offline: .6, portal: .6, fee: .5, visa: .8, offer: .6, "after i submit": .8,
    "submit my application": 1, "walk me through": 1, guide: .5, post: .5, form: .3 },
  important_dates: { deadline: 1, closing: 1, close: .8, closed: .8, date: .8, when: .6, bila: .6,
    intake: 1, "days left": 1, "last day": 1, open: .6, "still open": 1, tarikh: 1, tutup: 1, due: .8,
    "too late": 1, "how long": .8, interview: .8, semester: .6, "still accepting": 1, "apply by": 1 },
  document_checklist: { document: 1, dokumen: 1, checklist: 1, senarai: .6, bring: .8, bawa: .8,
    submit: .5, paper: 1, passport: 1, transcript: 1, photo: 1, prepare: .8, disediakan: 1,
    certify: .8, certificate: .6, upload: .8, attach: .8, file: .6, mykad: 1, proof: .8,
    "need to send": .8, supporting: .8, list: .4, required: .4 },
};
const PATTERNS = Object.fromEntries(Object.entries(INTENT_WORDS).map(([i, ws]) =>
  [i, Object.entries(ws).map(([p, w]) => [new RegExp(String.raw`\b` + L.escapeRe(p) + String.raw`(s|es)?\b`), w])]));
// qualification is asked before the programme, so the programme can be offered in two steps that fit it:
// SPM / O-Level -> a Foundation stream (P, S, X, Y); STPM, A-Level, Foundation, Diploma -> a degree field.
// "field" is only a helper for choosing the programme and is skipped once the programme is known.
const SLOTS_FOR = { check_requirements: ["citizenship", "qualification", "field", "programme"],
                    application_steps: ["citizenship", "field", "programme"],
                    important_dates: ["field", "programme"],
                    document_checklist: ["citizenship", "qualification", "field", "programme"] };
const FOUNDATION_ENTRY = ["SPM", "UEC", "O-Level / IGCSE"];   // qualification buttons shown for Foundation in Science
const SCHOOL_ONLY = ["SPM", "O-Level / IGCSE"];               // not degree entry qualifications
const START = B(["Can I qualify for entry?", "Can I qualify for entry?"], ["How do I apply?", "How do I apply?"],
                ["What is the closing date?", "What is the closing date?"], ["Which documents do I need?", "Which documents do I need?"]);
const FOLLOW_UP = { check_requirements: 0, application_steps: 1, important_dates: 2, document_checklist: 3 };

// ---------------------------------------------------------------- understanding (stand-in NLU)
export function classify(text) {
  const t = text.toLowerCase();
  let best = null, score = 0;
  for (const [intent, pats] of Object.entries(PATTERNS)) {
    let s = pats.reduce((sum, [p, w]) => sum + (p.test(t) ? w : 0), 0);
    if (intent === "check_requirements" && L.qualification(text)) s += .4;   // "... with STPM" hints at eligibility
    if (s > score) { best = intent; score = s; }
  }
  return [best, Math.min(1, score)];
}

function clearAnswers(slots) {
  for (const a of Object.keys(slots)) if (!PROFILE.includes(a)) delete slots[a];
}

/** Stores a value. Changing programme or qualification clears the answers that depended on it, so the
    rule engine never compares old answers with new rules (Assignment 2, conclusion point 1). */
function setSlot(slots, key, value) {
  if (value == null || slots[key] === value) return false;
  if ((key === "programme" || key === "qualification") && has(slots, key)) clearAnswers(slots);
  slots[key] = value;
  return true;
}

/** Validates the answer to the question we just asked. Returns true when the slot was filled. */
async function parseAnswer(slot, text, slots) {
  if (slot === "field") {
    const v = has(FIELDS, text.trim()) ? text.trim() : null;
    if (v) slots.field = v;
    return Boolean(v);
  }
  if (slot === "programme" && await engine.programmeInfo(text.trim())) {   // a button payload is the programme code
    setSlot(slots, "programme", text.trim());
    return true;
  }
  if (PROFILE.includes(slot)) {
    const v = { citizenship: L.citizenship, programme: L.programme, qualification: L.qualification }[slot](text, true);
    if (v) setSlot(slots, slot, v);
    return Boolean(v);
  }
  const k = kind(slot);
  let v;
  if (k === "yes_no") v = L.yesNo(text);
  else if (k === "english_test") {
    v = L.englishTest(text); const n = L.number(text);
    if (v && v !== "none" && n && L.validScore(v, n)) slots.english_score = n;   // "IELTS 6.5" answers both
  } else if (k === "english_score") {
    v = L.number(text);
    if (v && !L.validScore(slots.english_test, v)) v = null;
  } else if (k === "number") {     // CGPA
    v = L.number(text);
    if (v && !(0 <= Number(v) && Number(v) <= 4)) v = null;
  } else v = null;
  if (v == null) return false;
  slots[slot] = v;
  return true;
}

// ---------------------------------------------------------------- helpers
function session(sender) {
  const now = Date.now();
  for (const [k, v] of SESSIONS) if (now - v.t > SESSION_TTL) SESSIONS.delete(k);
  if (!SESSIONS.has(sender)) SESSIONS.set(sender, { slots: {}, intent: null, asking: null, misses: 0 });
  const s = SESSIONS.get(sender);
  s.t = now;
  return s;
}

export async function profile(slots) {
  const out = {};
  if (slots.citizenship) { const c = String(slots.citizenship); out.citizenship = c[0].toUpperCase() + c.slice(1).toLowerCase(); }
  const info = await engine.programmeInfo(slots.programme);
  if (info) out.programme = `${info.university}: ${info.name}`;
  if (slots.qualification) out.qualification = await engine.qualificationName(slots.qualification);
  return out;
}

async function reply(slots, text, { buttons = [], ...extra } = {}) {
  return { text, profile: await profile(slots), buttons, ...extra };
}

function localNow() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return `${engine.todayIso()}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

async function logUnanswered(msg, slots = null, reason = null) {
  const ctx = PROFILE.filter(k => slots && slots[k]).map(k => `${k}=${slots[k]}`).join(", ") || null;
  await db.execute("INSERT INTO unanswered (message, context, reason, created_at, resolved) VALUES (?,?,?,?,0)",
                   [String(msg || "").slice(0, 500), ctx, reason ?? null, localNow()]);
}

async function fallback(msg, slots, reason) {
  if (LEVEL >= 5) await logUnanswered(msg, slots, reason);
  return reply(slots, await responses.fallbackText(slots.programme, reason), { fallback: true, buttons: START });
}

async function question(slot, slots) {
  if (!has(QUESTIONS, slot))       // a rule criterion: ask about the rule's own wording
    return [askFromLabel(await engine.criterionLabel(slot, slots.programme, slots.qualification)), B(["Yes", "yes"], ["No", "no"])];
  let [, q, buttons] = QUESTIONS[slot];
  if (slot === "qualification" && slots.programme) {   // only the qualifications that lead into the chosen programme
    if (String(slots.programme).startsWith("F_")) buttons = buttons.filter(b => FOUNDATION_ENTRY.includes(b.title));
    else buttons = buttons.filter(b => !SCHOOL_ONLY.includes(b.title));
  }
  if (slot === "field") {
    const qual = slots.qualification;
    let keys;
    if (qual === "SPM" || qual === "OLEVEL") [keys, q] = [STREAMS, "With SPM / O-Level you start with Foundation. Which Foundation stream?"];
    else if (qual === "UEC") [keys, q] = [[...AREAS, ...STREAMS], "With UEC you can apply for a degree directly, or start with Foundation. What would you like to apply for?"];
    else if (qual) [keys, q] = [AREAS, "Which field of degree are you interested in?"];
    else [keys, q] = [[...AREAS, ...STREAMS], "What would you like to apply for? (degree fields first, then Foundation streams)"];
    buttons = keys.map(k => ({ title: FIELDS[k][0], payload: k }));
  }
  if (slot === "programme" && has(FIELDS, slots.field ?? "")) {
    const [title, codes] = FIELDS[slots.field];
    const stream = slots.field.startsWith("STREAM_");
    q = stream ? `${title}: which degree do you plan to study after Foundation?` : `${title}: which programme?`;
    buttons = codes.map(c => ({ title: PROGRAMME_TITLES[c] ?? c, payload: c }));
  }
  return [q.replaceAll("{test}", L.ENGLISH_NAMES[slots.english_test] ?? "English test"), buttons];
}

async function neededSlots(intent, slots, today) {
  const need = SLOTS_FOR[intent].filter(s => !(s === "field" && slots.programme));
  if (intent === "check_requirements" && slots.programme && slots.qualification) {
    for (const k of await engine.requiredSlots(slots.programme, slots.qualification, slots.citizenship ?? null, slots, today))
      if (!need.includes(k)) need.push(k);
  }
  return need;
}

const parseToday = body => engine.parseIsoDate(body.today) || engine.todayIso();

// ---------------------------------------------------------------- dialogue manager (block 3)
export async function chat(body) {
  const sender = String(body.sender ?? "web").slice(0, 64), msg = String(body.message ?? "").trim().slice(0, 500);
  const today = parseToday(body);
  if (LEVEL === 1)   // Prototype 1: interface only, canned replies
    return reply({}, "(Prototype 1) Thanks! The admission rules are not connected yet.", { buttons: START });
  const s = session(sender), slots = s.slots;
  if (!msg) return reply(slots, "Please type a question.", { buttons: START });
  if (L.isReset(msg)) {
    SESSIONS.delete(sender);
    return reply({}, "Okay, I have forgotten your details. What would you like to know?", { buttons: START });
  }

  const asking = s.asking, oldIntent = s.intent;
  const filled = asking ? await parseAnswer(asking, msg, slots) : false;
  let skip;
  if (filled && !PROFILE.includes(asking)) skip = PROFILE;                 // "yes, B in Biology..." must not change the programme
  else if (asking === "qualification") skip = ["citizenship", "programme"]; // "Diploma in engineering" is a result
  else if (filled && asking === "programme") skip = PROFILE;               // a code such as F_ACCOUNTING is already understood
  else skip = [];
  const progress = Object.entries(L.extractProfile(msg, skip)).map(([k, v]) => setSlot(slots, k, v)).some(Boolean);
  const route = L.foundationRoute(slots.programme, slots.qualification);
  if (route) setSlot(slots, "programme", route);    // SPM / O-Level holders reach the degrees through Foundation
  if (filled || progress) s.misses = 0;

  if (!filled && L.outOfScope(msg)) {
    s.intent = s.asking = null;
    return fallback(msg, slots, "out of scope");
  }
  const [intent, conf] = classify(msg);
  if (intent && conf >= CONF_THRESHOLD && intent !== s.intent) {   // a new question, also in the middle of a form
    if (LEVEL < 3 && intent !== "check_requirements")
      return reply(slots, "(Prototype 2) Data is stored but this question is not connected yet.", { buttons: START });
    if (LEVEL < 4 && (intent === "check_requirements" || intent === "document_checklist"))
      return reply(slots, `(Prototype ${LEVEL}) That feature is not built yet. Try: how to apply, or important dates.`, { buttons: START });
    s.intent = intent; s.asking = null; s.misses = 0;
  }

  if (s.intent === null) {
    if (filled || progress) return reply(slots, "Thanks, I will remember that. What would you like to know?", { buttons: START });
    s.misses += 1;
    if (s.misses === 1)
      return reply(slots, "Sorry, I did not understand. Could you ask about entry requirements, how to apply, dates or documents?", { buttons: START });
    s.misses = 0;
    return fallback(msg, slots, "unclear");
  }

  if (asking && !filled && !progress && s.intent === oldIntent) {     // answer not understood
    s.misses += 1;
    if (s.misses >= 2) {
      s.intent = s.asking = null; s.misses = 0;
      return fallback(msg, slots, "unclear");
    }
    const [q, buttons] = await question(asking, slots);
    return reply(slots, HINTS[kind(asking)] + " " + q, { buttons, slot: asking });
  }

  for (const slot of await neededSlots(s.intent, slots, today)) {   // slot filling, one question at a time
    if (!has(slots, slot)) {
      s.asking = slot;
      const [q, buttons] = await question(slot, slots);
      return reply(slots, q, { buttons, slot });
    }
  }

  const done = s.intent;
  s.intent = s.asking = null; s.misses = 0;
  const out = await answer(done, msg, slots, today);
  if (done === "check_requirements") clearAnswers(slots);      // keep the profile, ask the per-check details again next time
  return out;
}

async function answer(intent, msg, slots, today) {
  const p = slots.programme, q = slots.qualification, c = slots.citizenship;
  const show = LEVEL >= 5;
  let r;
  if (intent === "important_dates") {
    const ds = await engine.getDates(p, today);
    if (!ds.length) return fallback(msg, slots, "no rule");
    r = responses.dates(ds, show);
  } else if (intent === "application_steps") {
    const st = await engine.getSteps(p, c);
    if (!st.length) return fallback(msg, slots, "no rule");
    r = responses.steps(st, show);
  } else if (intent === "check_requirements") {
    const res = await engine.checkEligibility(p, q, slots, today);
    if (res.status === engine.NO_RULE) return fallback(msg, slots, "no rule");
    r = responses.eligibility(res, show);
  } else {
    const cl = await engine.buildChecklist(p, q, c);
    if (!cl.length) return fallback(msg, slots, "no rule");
    r = responses.checklist(cl, show);
  }
  const follow = START.filter((_, i) => i !== FOLLOW_UP[intent]);
  return reply(slots, r.text, { card: r.card, buttons: follow, fallback: false });
}

// ---------------------------------------------------------------- HTTP server
export const app = express();

app.use((req, res, next) => {    // CORS: the Rasa action server and a page opened from disk call this API
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Content-Type, X-Admin-Token");
  res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  next();
});
app.options("/api/*splat", (req, res) => res.status(204).end());
// accept JSON whatever the Content-Type; a missing or broken body counts as {}
app.use(express.text({ type: () => true, limit: "1mb" }));
app.use((req, res, next) => {
  let b = {};
  try { b = req.body ? JSON.parse(req.body) : {}; } catch { b = {}; }
  req.body = b && typeof b === "object" && !Array.isArray(b) ? b : {};
  next();
});
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const intParam = name => (req, res, next) => (/^\d+$/.test(req.params[name]) ? next() : next("route"));

app.get("/", (req, res) => res.sendFile(path.join(HERE, "static", "index.html")));
app.get("/admin", (req, res) => res.sendFile(path.join(HERE, "static", "admin.html")));
app.use(express.static(path.join(HERE, "static")));   // /style.css, /chat.js: index.html also works opened from disk

app.post("/api/chat", wrap(async (req, res) => res.json(await chat(req.body))));

// ---------------------------------------------------------------- rule API used by the Rasa custom actions (block 4)
async function ruleFallback(b, reason) {
  await logUnanswered(b.message || `${reason}: ${JSON.stringify(b)}`, b, reason);
  return { fallback: true, text: await responses.fallbackText(b.programme, reason) };
}
const slotsOf = b => (b.slots && typeof b.slots === "object" && !Array.isArray(b.slots) ? { ...b.slots } : {});

app.post("/api/rules/required-slots", wrap(async (req, res) => {
  const b = req.body;
  res.json({ slots: await engine.requiredSlots(b.programme, b.qualification, b.citizenship ?? null, slotsOf(b), parseToday(b)) });
}));
app.post("/api/rules/eligibility", wrap(async (req, res) => {
  const b = req.body;
  const r = await engine.checkEligibility(b.programme, b.qualification, slotsOf(b), parseToday(b), b.citizenship ?? null);
  if (r.status === engine.NO_RULE) return res.json(await ruleFallback(b, "no rule"));
  res.json({ fallback: false, result: r, ...responses.eligibility(r) });
}));
app.post("/api/rules/steps", wrap(async (req, res) => {
  const b = req.body, st = await engine.getSteps(b.programme, b.citizenship);
  if (!st.length) return res.json(await ruleFallback(b, "no rule"));
  res.json({ fallback: false, steps: st, ...responses.steps(st) });
}));
app.post("/api/rules/dates", wrap(async (req, res) => {
  const b = req.body, ds = await engine.getDates(b.programme, parseToday(b));
  if (!ds.length) return res.json(await ruleFallback(b, "no rule"));
  res.json({ fallback: false, dates: ds, ...responses.dates(ds) });
}));
app.post("/api/rules/checklist", wrap(async (req, res) => {
  const b = req.body, cl = await engine.buildChecklist(b.programme, b.qualification, b.citizenship);
  if (!cl.length) return res.json(await ruleFallback(b, "no rule"));
  res.json({ fallback: false, checklist: cl, ...responses.checklist(cl) });
}));
app.post("/api/rules/profile", wrap(async (req, res) => res.json(await profile(req.body))));
app.post("/api/rules/unanswered", wrap(async (req, res) => {
  const b = req.body;
  await logUnanswered(b.message || "", b, b.reason);
  res.json({ text: await responses.fallbackText(b.programme, b.reason) });
}));

// ---------------------------------------------------------------- staff use cases: review questions, maintain rule base
const TABLES = ["programme", "qualification", "requirement", "application_step", "key_date", "document"];
const STALE_DAYS = 180;
const adminOk = req => !ADMIN_TOKEN || req.get("X-Admin-Token") === ADMIN_TOKEN;
const denied = res => res.status(401).json({ error: "admin token required" });

app.get("/api/data", wrap(async (req, res) => {     // Prototype 2 evidence: show what is stored
  const out = {};
  for (const t of [...TABLES, "unanswered"]) out[t] = await db.query(`SELECT * FROM ${t}`);
  res.json(out);
}));
app.get("/api/stats", wrap(async (req, res) => {   // numbers for the home page hero
  const count = async t => Number((await db.query(`SELECT COUNT(*) AS n FROM ${t}`))[0].n);
  res.json({ programmes: await count("programme"), qualifications: await count("qualification"),
             rules: await count("requirement"), dataSource: process.env.DB_HOST ? "MySQL" : "SQLite" });
}));
app.get("/api/unanswered", wrap(async (req, res) => {
  if (!adminOk(req)) return denied(res);
  res.json(await db.query("SELECT * FROM unanswered ORDER BY resolved, id DESC"));
}));
app.post("/api/unanswered/:qid/resolve", intParam("qid"), wrap(async (req, res) => {
  if (!adminOk(req)) return denied(res);
  res.json({ updated: await db.execute("UPDATE unanswered SET resolved=1 WHERE id=?", [Number(req.params.qid)]) });
}));
/** Every rule-base record with flags for staff: "verify" and records not checked for STALE_DAYS days. */
app.get("/api/admin/records", wrap(async (req, res) => {
  if (!adminOk(req)) return denied(res);
  const d = new Date(); d.setDate(d.getDate() - STALE_DAYS);
  const limit = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const out = {};
  for (const t of TABLES.slice(2)) {
    const rows = await db.query(`SELECT * FROM ${t} ORDER BY id`);
    for (const r of rows) r.stale = !r.last_checked || String(r.last_checked) < limit;
    out[t] = rows;
  }
  res.json(out);
}));
/** Staff compared the record with the current official page: clear "verify" and stamp today's date. */
app.post("/api/admin/:table/:rid/checked", intParam("rid"), wrap(async (req, res) => {
  if (!adminOk(req)) return denied(res);
  const table = req.params.table;
  if (!TABLES.slice(2).includes(table)) return res.status(404).json({ error: "unknown table" });
  res.json({ updated: await db.execute(`UPDATE ${table} SET verify=0, last_checked=? WHERE id=?`, [engine.todayIso(), Number(req.params.rid)]) });
}));
/** The record staff change every intake: the opening and closing dates. */
app.post("/api/admin/key_date/:rid", intParam("rid"), wrap(async (req, res) => {
  if (!adminOk(req)) return denied(res);
  const b = req.body, vals = [];
  for (const k of ["open_date", "close_date"]) {
    if (!b[k]) { vals.push(null); continue; }
    const v = engine.parseIsoDate(b[k]);
    if (!v) return res.status(400).json({ error: "dates must be YYYY-MM-DD" });
    vals.push(v);
  }
  res.json({ updated: await db.execute("UPDATE key_date SET open_date=?, close_date=?, last_checked=? WHERE id=?",
                                       [...vals, engine.todayIso(), Number(req.params.rid)]) });
}));

app.use((err, req, res, next) => {   // eslint-disable-line no-unused-vars
  console.error(err);
  res.status(500).json({ error: "server error" });
});

/** Creates and seeds the rule base on first run, and re-seeds a database left by an older prototype schema. */
export async function ensureData() {
  try {
    await db.initSchema();
    if ((await db.query("SELECT id FROM programme WHERE id='D_ACCOUNTING'")).length) {
      await db.query("SELECT citizenship, fail_note FROM requirement LIMIT 1");
      await db.query("SELECT kind FROM key_date LIMIT 1");
      return;
    }
  } catch { /* old or broken schema: re-seed below */ }
  await seed.run();
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  await ensureData();
  const port = Number(process.env.PORT || "5000");
  app.listen(port, () => console.log(`Module 2 (Prototype ${LEVEL}) running: chat at http://localhost:${port}, staff page at http://localhost:${port}/admin`));
}
