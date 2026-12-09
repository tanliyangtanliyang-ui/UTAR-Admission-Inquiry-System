/* Language helpers for block 2 (understanding the user).

Synonym lists plus a small spelling-slip matcher (one typo or one swapped pair of letters), so that
"STPM ", "stmp", "A-Levels" or "compsci" are still recognised (Assignment 2, conclusion point 5; test TC10).
Used by the stand-in dialogue (app.js) and by the Rasa custom actions, so both read user input the same way. */

export const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

// ---- vocabularies -------------------------------------------------------------------------------
// "strong" words are trusted anywhere in a sentence; "answer" words only when we just asked for that detail.
export const CITIZENSHIP = { malaysian: "malaysian", warganegara: "malaysian",
  international: "international", internasional: "international", antarabangsa: "international",
  foreign: "international", foreigner: "international", overseas: "international" };
export const CITIZENSHIP_ANSWER = { local: "malaysian", citizen: "malaysian", malaysia: "malaysian",
  asing: "international", intl: "international" };
// ICT degrees with direct-entry rules (checked as phrases)
const PROGRAMME_PHRASES = [
  [/computer science|comp ?sci|\bcompsci\b|software engineering|sains komputer|kejuruteraan perisian/, "UTAR_CS"],
  [/information technology|information systems?|teknologi maklumat|sistem maklumat|communications? and networking|industrial intelligent|business information|digital economy/, "UTAR_IS_IT"],
];
const PROGRAMME_ANSWER = { cs: "UTAR_CS", se: "UTAR_CS", software: "UTAR_CS", computer: "UTAR_CS",
  it: "UTAR_IS_IT", is: "UTAR_IS_IT", bit: "UTAR_IS_IT", bis: "UTAR_IS_IT" };
// other degrees: [pattern, direct-entry programme, Foundation track]. Order matters: specific names first.
export const DEGREE_PATTERNS = [
  [/journalism in chinese|chinese media/, "D_JCM", "F_JCM"],
  [/chinese medicine/, "D_CHINESE_MED", "F_LIFE_SCI"],
  [/applied chinese|chinese studies/, "D_CHINESE", "F_CHINESE"],
  [/\bm\.?b\.?b\.?s\b|medicine|medical school|\bdoctor\b/, "D_MBBS", "F_MBBS"],
  [/nursing|\bnurse\b/, "D_NURSING", "F_NURSING"],
  [/quantity survey|\bqs\b/, "D_QS", "F_QS"],
  [/architect/, "D_ARCH", "F_ARCH"],
  [/building and property|property management/, "D_BPM", "F_BUSINESS"],
  [/construction management/, "D_CONSTRUCTION", "F_MATH_ICT"],
  [/occupational safety|\bosh\b/, "D_OSH", "F_OSH"],
  [/shipping/, "D_LOGISTICS_SHIP", "F_LOGISTICS_SHIP"],
  [/computer engineering/, "D_IT_CE", "F_ENG_SCI"],
  [/electronic systems/, "D_ENGTECH", "F_ENG_SCI"],
  [/industrial management/, "D_ENGTECH", "F_MATH_ICT"],
  [/statistical computing|decision analytics/, "D_STATS", "F_ENG_SCI"],
  [/actuarial|applied math|financial math/, "D_ACTUARIAL", "F_MATH_ICT"],
  [/game development/, "D_GAMEDEV", null],
  [/physics/, "D_PHYSICS", "F_ENG_SCI"],
  [/engineering|mechatronic|telecommunication|kejuruteraan/, "D_ENG", "F_ENG_SCI"],
  [/biomedical science/, "D_BIOMED", "F_LIFE_SCI"],
  [/dietetic/, "D_DIETETICS", "F_LIFE_SCI"],
  [/physiotherap/, "D_PHYSIO", "F_LIFE_SCI"],
  [/plantation/, "D_PLANTATION", "F_LIFE_SCI"],
  [/biotech/, "D_BIOTECH", "F_LIFE_SCI"],
  [/agricultur|food science|biochem|chemistry|life science|biolog/, "D_LIFESCI", "F_LIFE_SCI"],
  [/guidance|counsell?ing/, "D_COUNSELLING", "F_COUNSELLING"],
  [/psycholog/, "D_PSYCH", "F_PSYCH"],
  [/\btesl\b|teaching english|english studies|english (language )?(degree|programme|program|course)|degree in english/,
   "D_TESL_ENG", "F_ENGLISH"],
  [/early childhood/, "D_ECE", "F_ARTS_DESIGN"],
  [/animation|game design|graphic design|multimedia|\bdesign\b/, "D_DESIGN", "F_ARTS_DESIGN"],
  [/advertising|journalism|public relations|corporate communication|broadcasting|creative media|communication|\bmedia\b/,
   "D_COMM", "F_COMM"],
  [/banking|risk management|financial economics/, "D_BANKING", "F_BUSINESS"],
  [/economics/, "D_ECONOMICS", "F_BUSINESS"],
  [/fintech|financial technology|\bfinance\b/, "D_FINANCE", "F_ACCOUNTING"],
  [/accounting|accountancy|commerce|perakaunan/, "D_ACCOUNTING", "F_ACCOUNTING"],
  [/business|\bbba\b|entrepreneur|healthcare management|supply chain|logistics|retail|tourism|marketing/,
   "D_BUSINESS", "F_BUSINESS"],
];
export const DEGREE_VIA_FOUNDATION = { UTAR_CS: "F_MATH_ICT", UTAR_IS_IT: "F_MATH_ICT",
  ...Object.fromEntries(DEGREE_PATTERNS.filter(([, , f]) => f).map(([, d, f]) => [d, f])) };
export const FOUNDATION_TRACKS = new Set([...DEGREE_PATTERNS.filter(([, , f]) => f).map(([, , f]) => f), "F_MATH_ICT"]);
const FOUNDATION_CONTEXT = new RegExp(
  String.raw`foundation in (science|arts)|\basasi\b|after spm|\bfoundation (programme|program|course|for|to|leading|route|stream)\b|` +
  String.raw`\b(apply|applying|study|studying|enter|entering|join|joining|take|taking|do|doing|register|go|via|through)\b[\w\s]{0,20}\bfoundation\b`);
const HAS_FOUNDATION = /\b(have|had|did|done|completed|complete|finished|finish|graduated|from)\b[\w\s]{0,12}\b(foundation|matric)/;
const QUALIFICATION = { stpm: "STPM", "a-level": "ALEVEL", uec: "UEC", spm: "SPM", "o-level": "OLEVEL", igcse: "OLEVEL",
  matriculation: "FOUNDATION", matrikulasi: "FOUNDATION", foundation: "FOUNDATION", asasi: "FOUNDATION",
  // named, but not in the rule base: kept as their own value so the engine finds no rule and refers
  // the user to the admissions office instead of guessing (test TC2)
  gaokao: "GAOKAO", stam: "STAM", sam: "SAM", cpu: "CPU", ib: "IB", hkdse: "HKDSE",
  dkm: "TVET", dvm: "TVET", dlkm: "TVET" };
const QUALIFICATION_ANSWER = { other: "OTHER", others: "OTHER", china: "GAOKAO" };
const COMPUTING = /comput|\bit\b|information tech|software|\bict\b|\bcs\b/;
export const ENGLISH = ["ielts", "toefl", "muet", "pte"];
export const ENGLISH_NAMES = { ielts: "IELTS", toefl: "TOEFL iBT", muet: "MUET", pte: "PTE Academic", none: "no English test",
  ielts_ukvi: "IELTS UKVI", ielts_indicator: "IELTS Indicator", toefl_home: "TOEFL Home Edition", toefl_itp: "TOEFL ITP" };
const SCORE_RANGE = { ielts: [0, 9], toefl: [0, 120], muet: [1, 6], pte: [10, 90] };
const NO_FUZZY = new Set(["malaysia", "malay", "malays", "stop", "step", "steps", "there", "other", "mother", "about", "apply",
  "same", "camp", "stamp", "found"]);
export const OUT_OF_SCOPE = ["hostel", "accommodation", "food", "pizza", "restaurant", "canteen", "bus", "park", "parking", "tuition",
  "fee structure", "scholarship", "biasiswa", "library", "wifi", "weather", "sport", "sports", "club", "clubs",
  "football", "homework", "joke", "ranking", "vice-chancellor", "airport", "part-time"];
const OOS = new RegExp(String.raw`\b(` + OUT_OF_SCOPE.map(escapeRe).join("|") + String.raw`)\b`);
const RESET = new Set(["reset", "start over", "restart", "start again", "mula semula"]);

const has = (o, k) => Object.hasOwn(o, k);

// ---- spelling slips -----------------------------------------------------------------------------
/** Optimal string alignment distance: edits, plus swapping two neighbouring letters counts as one. */
function osa(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i * j === 0 ? i + j : 0)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

export function clean(text) {
  let t = String(text ?? "").toLowerCase();
  t = t.replace(/\ba[\s-]?levels?\b/g, "a-level");          // "A level", "A-Levels", "alevels" -> a-level
  t = t.replace(/\bo[\s-]?levels?\b/g, "o-level");
  t = t.replace(/\bmalaysian? citizen\b/g, "malaysian");
  return t;
}

const words = text => clean(text).match(/[a-z][a-z-]*/g) || [];

function match(word, table) {
  if (has(table, word)) return table[word];
  if (word.length < 4 || NO_FUZZY.has(word)) return null;
  const hits = new Set(Object.entries(table).filter(([k]) => k.length >= 4 && osa(word, k) <= (k.length <= 8 ? 1 : 2)).map(([, v]) => v));
  return hits.size === 1 ? [...hits][0] : null;
}

function find(text, ...tables) {
  for (const w of words(text))
    for (const table of tables) {
      const v = match(w, table);
      if (v) return v;
    }
  return null;
}

// ---- public helpers -----------------------------------------------------------------------------
export function citizenship(text, answer = false) {
  return find(text, CITIZENSHIP, ...(answer ? [CITIZENSHIP_ANSWER] : []));
}

/** True when the user is applying TO Foundation ("foundation for accounting"), not when they already have one. */
export function wantsFoundation(text) {
  const t = clean(text);
  return FOUNDATION_CONTEXT.test(t) && !HAS_FOUNDATION.test(t);
}

/** UTAR_CS / UTAR_IS_IT for the ICT degrees, a D_* degree, or an F_* Foundation track for the degree the user wants to reach. */
export function programme(text, answer = false) {
  let t = clean(text);
  const found = wantsFoundation(text);
  let code = PROGRAMME_PHRASES.find(([p]) => p.test(t))?.[1] ?? null;
  if (!code) {
    const m = String(text ?? "").match(/\b(CS|SE|IT|IS|BCS|BIT|BIS)\b/);   // upper-case abbreviations only: "it"/"is" are words
    if (m) code = { CS: "UTAR_CS", SE: "UTAR_CS", BCS: "UTAR_CS" }[m[1]] || "UTAR_IS_IT";
  }
  if (!code && answer) code = find(text, PROGRAMME_ANSWER);
  if (code) return found ? DEGREE_VIA_FOUNDATION[code] : code;
  t = t.replace(/\bdiploma (in|of)( [a-z&-]+){1,3}/g, " ");   // "diploma in engineering" is a result, not the target
  for (const [p, degree, track] of DEGREE_PATTERNS)
    if (p.test(t)) return found && track ? track : degree;
  return null;
}

/** An SPM / O-Level holder cannot enter a degree directly: they go through Foundation. */
export function foundationRoute(programmeCode, qualificationCode) {
  if (qualificationCode === "SPM" || qualificationCode === "OLEVEL") return DEGREE_VIA_FOUNDATION[programmeCode] ?? null;
  return null;
}

export function qualification(text, answer = false) {
  let t = clean(text);
  t = t.replace(/foundation in (science|arts)/g, " ");                 // programmes, not results
  if (wantsFoundation(text)) t = t.replace(/\bfoundation\b|\basasi\b/g, " ");   // applying TO Foundation
  if (t.includes("diploma")) {
    if (COMPUTING.test(t)) return "DIPLOMA_COMP";
    if (/other|non-?comput|science|engineering|business|account|technology/.test(t)) return "DIPLOMA_OTHER";
    return null;                                                       // ask which kind: the rules differ
  }
  const v = find(t, QUALIFICATION, ...(answer ? [QUALIFICATION_ANSWER] : []));
  if (v || !answer) return v;
  const ws = t.match(/[a-z0-9]+/g) || [];                              // a one-word answer we do not know, e.g. "HSC"
  if (ws.length === 1 && ws[0].length >= 2 && !["no", "yes", "idk", "dunno", "none", "nothing"].includes(ws[0])) return ws[0].toUpperCase();
  return null;
}

export function englishTest(text) {
  const t = clean(text);
  if (/\bnone\b|\bno test\b|don'?t have|dont have|not yet|haven'?t|tiada|\bno\b/.test(t)) return "none";
  const base = ENGLISH.find(e => t.includes(e)) || find(text, Object.fromEntries(ENGLISH.map(e => [e, e])));
  if (base === "ielts") {
    if (/uk\s*vi/.test(t)) return "ielts_ukvi";
    if (t.includes("indicator")) return "ielts_indicator";
  }
  if (base === "toefl") {
    if (t.includes("home")) return "toefl_home";
    if (t.includes("itp")) return "toefl_itp";
  }
  return base || null;
}

export const testBase = code => String(code || "").split("_")[0];

/** Strict number parse: null, "" and other non-numbers give NaN. */
export const toNum = v => (v === null || v === undefined || String(v).trim() === "" ? NaN : Number(v));

export function validScore(test, value) {
  const [lo, hi] = SCORE_RANGE[testBase(test)] || [0, 1000];
  const n = toNum(value);
  return !Number.isNaN(n) && lo <= n && n <= hi;
}

export function yesNo(text) {
  const t = clean(text);
  if (/not sure|don'?t know|dont know|unsure|tak pasti|tidak pasti|no idea/.test(t)) return null;
  const w = new Set(t.match(/[a-z']+/g) || []);
  const any = list => list.some(x => w.has(x));
  if (any(["yes", "y", "yeah", "yep", "yup", "ya", "ok", "okay", "sure", "betul", "ada", "correct", "true"])) return "yes";
  if (any(["no", "n", "nope", "not", "tidak", "tak", "takde", "tiada", "false", "nah"])) return "no";
  return null;
}

export function number(text) {
  const m = String(text ?? "").match(/\d+(?:\.\d+)?/);
  return m ? m[0] : null;
}

/** Details the user mentioned anywhere in a sentence (strong words only). */
export function extractProfile(text, skip = []) {
  const out = {};
  for (const [key, fn] of [["citizenship", citizenship], ["programme", programme], ["qualification", qualification]]) {
    if (!skip.includes(key)) {
      const v = fn(text);
      if (v) out[key] = v;
    }
  }
  return out;
}

export const outOfScope = text => OOS.test(clean(text));      // whole words: "passport" is not "sport", "business" is not "bus"

export const isReset = text => RESET.has(clean(text).trim().replace(/^[ .!]+|[ .!]+$/g, ""));
