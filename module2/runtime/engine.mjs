/* Rule engine (block 4): eligibility, countdown, checklist, steps (formulas from Assignment 2, section 2.2).

Requirements are stored per programme x qualification x citizenship (citizenship NULL = both).
Requirement kinds (Assignment 2, conclusion point 2):
  min          user's number >= min_value                  e.g. Foundation CGPA >= 2.00, IELTS >= 5.0
  bool         user must answer yes                         e.g. credit in SPM Mathematics
  list         user's value must be one of value_list       e.g. accepted English tests
  exclude      user's value must NOT be in value_list       e.g. a test that is not accepted
  equal        user's value must equal value_list           e.g. a pass/fail item
  unpublished  the university states the rule but not the minimum -> "check with the admissions office"
Rows in the same grp are alternatives (one passing row is enough), which expresses UTAR's "... OR ..." paths.
A row's note is shown when the applicant passes through it (e.g. "must take the Mathematics Enhancement Course");
fail_note is shown when it is not met; conditional=1 means not meeting it leads to a conditional offer instead
of a rejection (e.g. the Intensive English Programme). Only rules in force on the day of the question are used
(effective_from / effective_to, conclusion point 4).

Dates are passed around as "YYYY-MM-DD" strings. */
import * as db from "./db.mjs";
import * as L from "./language.mjs";

export const NO_RULE = "Check with admissions office";
export const [MEETS, MEETS_PUBLISHED, CONDITIONAL, FAILS] = ["Meets", "Meets the published requirements",
                                                             "May be accepted with conditions", "Does not meet"];

const iso = v => (v ? String(v) : null);
const has = (o, k) => Object.hasOwn(o, k);

/** Today's date in local time as YYYY-MM-DD. */
export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A real calendar date in YYYY-MM-DD form, or null. */
export function parseIsoDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? s : null;
}

const dayNo = s => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return Date.UTC(y, m - 1, d) / 86400000; };

/** D = d_close - d_today; "Closed" if negative; null if no date is stored. */
export function daysRemaining(closeDate, today = null) {
  if (!closeDate) return null;
  const d = dayNo(closeDate) - dayNo(today || todayIso());
  return d < 0 ? "Closed" : d;
}

const inForce = (r, t) => (!r.effective_from || String(r.effective_from) <= t) && (!r.effective_to || String(r.effective_to) >= t);

export async function requirements(programme, qualification, citizenship = null, today = null) {
  const rows = await db.query("SELECT * FROM requirement WHERE programme_id=? AND qualification_id=? ORDER BY id", [programme, qualification]);
  const t = today || todayIso();
  return rows.filter(r => inForce(r, t) && (!r.citizenship || !citizenship || r.citizenship === citizenship));
}

function slotsOf(r, slots) {
  if (r.kind === "unpublished") return [];
  if (L.ENGLISH.includes(r.criterion)) return slots.english_test === "none" ? ["english_test"] : ["english_test", "english_score"];
  return [r.criterion];
}

// a "yes" to a stronger statement answers a weaker one, so the weaker question is not asked
const IMPLIED_BY = {
  spm_english_pass: ["spm_english_credit", "eng_credit_found"],
  spm_math_pass: ["spm_math_credit", "spm_5cr_math", "spm_5credits", "uec_b3_math", "uec_b_math_2sci", "olevel_c5_math", "olevel_c5"],
  spm_5cr: ["spm_5credits", "spm_5cr_math", "spm_5cr_sci"],
  uec_b3: ["uec_b3_math", "uec_b3_sci"],
  olevel_c5_any: ["olevel_c5", "olevel_c5_math", "olevel_c5_sci"],
};

function value(r, slots) {
  const c = r.criterion;
  if (L.ENGLISH.includes(c))    // a per-test minimum: only the score of the test the user actually took counts
    return L.testBase(slots.english_test) === c ? (slots.english_score ?? null) : null;
  if (slots[c] == null && (IMPLIED_BY[c] || []).some(s => slots[s] === "yes")) return "yes";
  return has(slots, c) ? slots[c] ?? null : null;
}

/** true = met, false = not met, null = cannot be decided from published rules. */
function judge(r, v) {
  const kind = r.kind;
  if (kind === "unpublished") return null;
  if (v == null) return false;
  const allowed = String(r.value_list || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  const s = String(v).toLowerCase();
  if (kind === "bool") return ["yes", "true", "1"].includes(s);
  if (kind === "min") {
    const a = L.toNum(v), b = L.toNum(r.min_value);
    return !Number.isNaN(a) && !Number.isNaN(b) && a >= b;
  }
  if (kind === "list") return allowed.includes(L.testBase(s)) || allowed.includes(s);
  if (kind === "exclude") return !allowed.includes(s);
  if (kind === "equal") return allowed.includes(s);
  return false;
}

/** Rows in order, with each group collected at the position of its first row: row | {grp, rows}. */
function ordered(rows) {
  const out = [], groups = new Map();
  for (const r of rows) {
    if (r.grp) {
      if (!groups.has(r.grp)) { const g = { grp: r.grp, rows: [] }; groups.set(r.grp, g); out.push(g); }
      groups.get(r.grp).rows.push(r);
    } else out.push(r);
  }
  return out;
}
const isGroup = it => Array.isArray(it.rows);

/** The questions still needed for this applicant. For a group of alternatives, questions stop as soon as one
    alternative is met, and the next alternative is asked only after the previous one was answered "no". */
export async function requiredSlots(programme, qualification, citizenship = null, slots = {}, today = null) {
  slots = slots || {};
  const out = [];
  for (const item of ordered(await requirements(programme, qualification, citizenship, today))) {
    if (isGroup(item)) {
      if (item.rows.some(r => judge(r, value(r, slots)))) continue;
      for (const r of item.rows) {
        const missing = slotsOf(r, slots).filter(k => !has(slots, k));
        if (missing.length) { out.push(...missing.filter(k => !out.includes(k))); break; }
      }
    } else if (!judge(item, value(item, slots))) {
      out.push(...slotsOf(item, slots).filter(k => !out.includes(k) && !has(slots, k)));
    }
  }
  return out;
}

function show(r, v, slots) {
  if (v == null) return null;
  if (L.ENGLISH.includes(r.criterion)) return `${L.ENGLISH_NAMES[slots.english_test] ?? r.criterion.toUpperCase()} ${v}`;
  if (r.criterion === "english_test") return L.ENGLISH_NAMES[v] ?? String(v);
  return String(v);
}

function item(r, slots) {
  const v = value(r, slots), ok = judge(r, v);
  return { label: r.label, ok, value: show(r, v, slots), source: r.source_url,
           verify: Boolean(r.verify), last_checked: iso(r.last_checked),
           note: ok ? r.note ?? null : ok === false ? r.fail_note ?? null : null,
           conditional: Boolean(r.conditional) };
}

/** Meets / Meets the published requirements / May be accepted with conditions / Does not meet /
    Check with admissions office (no rule stored). */
export async function checkEligibility(programme, qualification, slots, today = null, citizenship = null) {
  citizenship = citizenship || slots.citizenship;
  const reqs = await requirements(programme, qualification, citizenship, today);
  if (!reqs.length)
    return { status: NO_RULE, items: [], failed: [], unknown: [], passed: [], notes: [], sources: [], verify: false };
  const final = [];
  for (const it of ordered(reqs)) {
    if (!isGroup(it)) { final.push(item(it, slots)); continue; }
    const g = it.rows.map(r => item(r, slots));
    const hit = g.find(i => i.ok);
    if (hit) { final.push(hit); continue; }
    // if the user took one of the listed English tests, report that test's minimum; otherwise list all alternatives
    const mine = it.rows.findIndex((r, k) => L.ENGLISH.includes(r.criterion) && g[k].value != null);
    const merged = { ...(mine >= 0 ? g[mine] : g[0]) };
    if (mine < 0) merged.label = g.map(i => i.label).join(" OR ");
    merged.ok = false;
    merged.note = g.find(i => i.note)?.note ?? null;
    merged.conditional = g.some(i => i.conditional);
    if (mine < 0 && slots.english_test && it.rows.some(r => L.ENGLISH.includes(r.criterion)))
      merged.value = L.ENGLISH_NAMES[slots.english_test] ?? slots.english_test;
    final.push(merged);
  }
  const failed = final.filter(i => i.ok === false);
  const unknown = final.filter(i => i.ok === null);
  const hard = failed.filter(i => !i.conditional);
  const status = hard.length ? FAILS : failed.length ? CONDITIONAL : unknown.length ? MEETS_PUBLISHED : MEETS;
  return { status, items: final,
           failed: failed.map(i => i.label + (i.value && !["no", "yes"].includes(i.value) ? ` (you gave ${i.value})` : "")),
           unknown: unknown.map(i => i.label), passed: final.filter(i => i.ok).map(i => i.label),
           notes: final.filter(i => i.note).map(i => i.note),
           sources: [...new Set(reqs.map(r => r.source_url))].sort(), verify: reqs.some(r => r.verify) };
}

/** C = D_base U D_programme U D_qualification U D_citizenship, duplicates removed. */
export async function buildChecklist(programme, qualification, citizenship) {
  const rows = await db.query(`SELECT * FROM document WHERE (programme_id IS NULL OR programme_id=?) AND (scope_type='base'
    OR (scope_type='qualification' AND scope_value=?) OR (scope_type='citizenship' AND scope_value=?)) ORDER BY id`,
    [programme, qualification, citizenship]);
  const seen = new Set(), out = [];
  for (const r of rows) {
    if (seen.has(r.name)) continue;
    seen.add(r.name);
    out.push({ name: r.name, source: r.source_url, verify: Boolean(r.verify), last_checked: iso(r.last_checked) });
  }
  return out;
}

export async function getSteps(programme, citizenship) {
  const pathway = citizenship === "malaysian" ? "malaysian" : "international";
  const rows = await db.query("SELECT * FROM application_step WHERE programme_id=? AND pathway=? ORDER BY step_no", [programme, pathway]);
  return rows.map(r => ({ no: r.step_no, text: r.description, channel: r.channel, pathway,
                          source: r.source_url, verify: Boolean(r.verify), last_checked: iso(r.last_checked) }));
}

export async function getDates(programme, today = null) {
  today = today || todayIso();
  const rows = await db.query("SELECT * FROM key_date WHERE programme_id=? ORDER BY id", [programme]);
  return rows.map(r => {
    const opens = daysRemaining(r.open_date, today);
    return { label: r.label, kind: r.kind || "deadline",
             open_date: iso(r.open_date), close_date: iso(r.close_date),
             opens_in: Number.isInteger(opens) && opens > 0 ? opens : null,
             days: daysRemaining(r.close_date, today), note: r.note,
             source: r.source_url, verify: Boolean(r.verify), last_checked: iso(r.last_checked) };
  });
}

/** The wording of a requirement, used to ask about it when no hand-written question exists. */
export async function criterionLabel(criterion, programme = null, qualification = null) {
  let rows = await db.query("SELECT label FROM requirement WHERE criterion=? AND programme_id=? AND qualification_id=? LIMIT 1",
                            [criterion, programme, qualification]);
  if (!rows.length) rows = await db.query("SELECT label FROM requirement WHERE criterion=? LIMIT 1", [criterion]);
  return rows.length ? rows[0].label : criterion.replaceAll("_", " ");
}

export async function programmeInfo(programme) {
  const rows = programme ? await db.query("SELECT * FROM programme WHERE id=?", [String(programme)]) : [];
  return rows[0] || null;
}

export async function qualificationName(qualification) {
  const rows = qualification ? await db.query("SELECT name FROM qualification WHERE id=?", [String(qualification)]) : [];
  return rows.length ? rows[0].name : qualification;
}
