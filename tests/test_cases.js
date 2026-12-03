/* Black-box tests TC1-TC11 (Assignment 2, Table 4.1, re-targeted to UTAR) plus extra cases X1-X10, F1-F9, D1-D8.
Run: node tests/test_cases.js   (prints a PASS/FAIL table you can paste into the report) */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DB_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "m2-")), "t.db");
process.env.PROTO_LEVEL = "5";
const seed = await import("../seed.js");
const engine = await import("../engine.js");
const db = await import("../db.js");
const A = await import("../app.js");
await seed.run();
const server = A.app.listen(0);
const BASE = `http://127.0.0.1:${server.address().port}`;
const post = async (url, body) => (await fetch(BASE + url, { method: "POST", headers: { "Content-Type": "application/json" },
                                                           body: JSON.stringify(body) })).json();
const TODAY = "2026-11-26";
let n = 0;

/** One conversation. answers maps the slot the bot asks for to what the user replies. */
class Chat {
  constructor(today = TODAY) { n += 1; this.sid = `s${n}`; this.today = today; this.log = []; }
  async say(msg, answers = null, limit = 12) {
    let r = await this.post(msg);
    while (answers && Object.hasOwn(answers, r.slot ?? "") && limit) {
      const a = answers[r.slot]; delete answers[r.slot];
      r = await this.post(a); limit -= 1;
    }
    return r;
  }
  async post(m) {
    const r = await post("/api/chat", { sender: this.sid, message: m, today: this.today });
    this.log.push([m, r]); return r;
  }
}

const RESULTS = [];
function check(name, ok, r) {
  RESULTS.push(Boolean(ok));
  const text = (r && typeof r === "object" ? r.text : String(r)) || "";
  console.log((ok ? "PASS " : "FAIL ") + name + "\n     -> " + text.replaceAll("\n", " | ").slice(0, 190));
}
const starts = (r, s) => (r.text || "").startsWith(s);
const inc = (r, s) => (r.text || "").includes(s);

const CS_STPM_OK = { stpm_c2: "yes", stpm_math_sci: "yes", spm_english_credit: "yes" };

// TC1 valid class
let c = new Chat(), r = await c.say("Can I qualify for Computer Science? I am Malaysian with STPM", { ...CS_STPM_OK });
check("TC1  Malaysian, STPM, Computer Science -> meets, with official source",
      starts(r, "Meets.") && inc(r, "MER-B-InCoTe.pdf"), r);
// TC6 context memory: same conversation, only "What is the deadline?"
const r6 = await c.say("What is the deadline?");
check("TC6  after TC1, 'What is the deadline?' answered for the same programme without asking again",
      !r6.slot && r6.card?.type === "dates" && inc(r6, "January 2027 intake"), r6);
// TC2 invalid class: qualification not in rule base
c = new Chat(); r = await c.say("Can I qualify for computer science? I'm Malaysian", { qualification: "Gaokao" });
check("TC2  qualification not in rule base (Gaokao) -> referral, no guessed answer", r.fallback === true && inc(r, "will not guess"), r);
// TC3 rule exception: SPM Maths + Science credit path needs the Mathematics Enhancement Course
c = new Chat(); r = await c.say("Can I qualify for computer science? malaysian stpm",
  { stpm_c2: "yes", stpm_math_sci: "no", spm_addmath: "no", spm_math_sci: "yes", spm_english_credit: "yes" });
check("TC3  CS via SPM Maths + Science credit -> meets, but must take the MEC", starts(r, "Meets.") && inc(r, "Mathematics Enhancement Course"), r);
// TC4 boundary at minimum
c = new Chat(); r = await c.say("Am I eligible for information technology? international, A-Level",
  { alevel_d2: "yes", spm_math_credit: "yes", english_medium: "no", english_test: "IELTS", english_score: "5.0" });
check("TC4  international, IT, IELTS 5.0 -> meets", starts(r, "Meets."), r);
// TC5 boundary below minimum
c = new Chat(); r = await c.say("Am I eligible for information technology? international, A-Level",
  { alevel_d2: "yes", spm_math_credit: "yes", english_medium: "no", english_test: "IELTS 4.5" });
check("TC5  same, IELTS 4.5 -> does not meet, states minimum 5.0", starts(r, "Does not meet") && inc(r, "5.0") && inc(r, "4.5"), r);
// TC7 boundary date
r = await new Chat("2027-02-01").say("when is the intake for computer science?");
let r2 = await new Chat("2027-01-25").say("when is the intake for computer science?");
check("TC7  intake already started -> 'already started', not a negative number; on the day -> 0 days",
      inc(r, "already started on 2027-01-25") && !String(r.card.dates[1].days).includes("-") && inc(r2, "(0 days from today)"), r);
// TC8 missing data
r = await new Chat().say("what is the closing date for computer science?");
check("TC8  no closing date published -> says so and gives UTAR's advice", inc(r, "no date stored") && inc(r, "no formal closing date"), r);
// TC9 decision table: local vs international checklist
const loc = await new Chat().say("which documents do I need? malaysian computer science stpm");
const intl = await new Chat().say("which documents do I need? international computer science stpm");
const ln = loc.card.items.map(d => d.name), inn = intl.card.items.map(d => d.name);
check("TC9  same programme, local vs international -> MyKad vs passport",
      ln.some(x => x.includes("MyKad")) && !ln.some(x => x.includes("passport")) && inn.some(x => x.includes("passport"))
      && !inn.some(x => x.includes("MyKad")) && inc(intl, "Source:"), intl);
// TC10 input variation
let ok10 = true;
for (const q of ["stpm", "STPM ", "Stpm", "stmp"])
  ok10 = ok10 && (await new Chat().say(`Can I qualify for computer science? malaysian ${q}`)).slot === "stpm_c2";
r = await new Chat().say("can i apply to compsci with a levels? malaysian");
check("TC10 'stpm', 'STPM ', 'stmp', 'compsci', 'a levels' still recognised", ok10 && r.slot === "alevel_d2", r);
// TC11 out of scope
r = await new Chat().say("What is the best pizza near campus?");
check("TC11 'best pizza near campus?' -> polite out-of-scope reply", r.fallback === true && inc(r, "outside admission"), r);

// ---- extra cases
c = new Chat(); r = await c.say("Can I qualify for computer science? malaysian stpm",
  { stpm_c2: "yes", stpm_math_sci: "yes", spm_english_credit: "no", english_test: "none" });
check("X1   Malaysian without SPM English credit or test -> conditional offer (Intensive English Programme)",
      starts(r, "May be accepted with conditions") && inc(r, "Intensive English Programme"), r);
c = new Chat(); r = await c.say("Can I qualify for computer science? malaysian stpm", { stpm_c2: "no", stpm_math_sci: "yes", spm_english_credit: "yes" });
check("X2   fewer than 2 STPM subjects at Grade C -> does not meet", starts(r, "Does not meet") && inc(r, "Grade C"), r);
c = new Chat(); r = await c.say("Can I qualify for computer science? malaysian", { qualification: "Diploma in Computing", diploma_cgpa: "2.4", english_medium: "yes" });
let c2 = new Chat(); r2 = await c2.say("Can I qualify for computer science? malaysian", { qualification: "Diploma in Computing", diploma_cgpa: "1.9", english_medium: "yes" });
check("X3   Diploma CGPA 2.40 -> internal evaluation (conditional); 1.90 -> does not meet",
      starts(r, "May be accepted with conditions") && inc(r, "internal evaluation") && starts(r2, "Does not meet"), r);
c = new Chat(); r = await c.say("can I apply to foundation for computer science with SPM? malaysian", { spm_5credits: "yes", eng_credit_found: "yes" });
check("X4   Foundation for CS with SPM 5 credits incl. Maths + 2 Science -> meets via Stream P (MER-F-PQ)",
      starts(r, "Meets.") && inc(r, "Stream P") && inc(r, "MER-F-PQ.pdf"), r);
c = new Chat(); await c.say("can I qualify for computer science? malaysian stpm"); await c.say("yes"); r = await c.say("actually I have A-Level");
check("X5   user changes qualification mid-dialogue -> old answers cleared, asks the A-Level question",
      r.slot === "alevel_d2" && !Object.hasOwn(A.SESSIONS.get(c.sid).slots, "stpm_c2") && r.profile.qualification === "A-Level", r);
c = new Chat(); await c.say("am I eligible for IT? international, A-Level", { alevel_d2: "yes", spm_math_credit: "yes", english_medium: "no", english_test: "IELTS" });
r = await c.say("60");
check("X6   impossible IELTS score 60 -> re-asked with a hint", r.slot === "english_score" && inc(r, "not possible"), r);
r = await new Chat().say("how do i apply? international computer science");
check("X7   international steps use the international portal and the 12-week advice",
      inc(r, "iadmission") && inc(r, "12 weeks") && r.card.steps[0].channel === "online", r);
c = new Chat(); await c.say("hmm what about it"); r = await c.say("hmm what about it");
const logged = await db.query("SELECT * FROM unanswered WHERE reason='unclear'");
check("X8   unclear twice -> rephrase, then fallback; question logged for staff", r.fallback === true && logged.length >= 1, r);
await db.execute("UPDATE requirement SET effective_to='2026-01-01' WHERE programme_id='UTAR_CS' AND qualification_id='STPM' AND criterion='stpm_c2'");
const gone = await engine.requiredSlots("UTAR_CS", "STPM", "malaysian", {}, "2026-11-26");
const still = await engine.requiredSlots("UTAR_CS", "STPM", "malaysian", {}, "2025-12-31");
await db.execute("UPDATE requirement SET effective_to=NULL WHERE criterion='stpm_c2'");
check("X9   withdrawn rule (effective_to in the past) is not used; still used before that date",
      !gone.includes("stpm_c2") && still.includes("stpm_c2"), { text: `after=${JSON.stringify(gone)} before=${JSON.stringify(still)}` });
r = await post("/api/rules/eligibility", { programme: "UTAR_IS_IT", qualification: "UEC", citizenship: "international",
  slots: { uec_b5: "yes", spm_math_credit: "yes", english_test: "muet", english_score: "3.5" } });
r2 = await post("/api/rules/required-slots", { programme: "UTAR_IS_IT", qualification: "UEC", citizenship: "malaysian", slots: {} });
check("X10  rule API for Rasa: eligibility (MUET 3.5) and required slots", starts(r, "Meets.") && r.card.type === "eligibility"
      && JSON.stringify(r2.slots) === JSON.stringify(["uec_b5", "spm_math_credit", "spm_english_credit"]), r);

// ---- Foundation streams P, S, X, Y (MER-F-PQ, -S, -XVW, -Y)
c = new Chat(); r = await c.say("Can I qualify for computer science? malaysian, SPM", { spm_5credits: "no", spm_5cr_math: "yes", eng_credit_found: "yes" });
check("F1   SPM holder asking for CS is routed to Foundation; only Maths credit -> meets via Foundation in Arts Stream Y",
      starts(r, "Meets.") && inc(r, "Stream Y") && r.profile.programme.includes("Foundation"), r);
c = new Chat(); r = await c.say("can I get into foundation for nursing? malaysian with SPM", { spm_5credits: "yes", eng_credit_found: "yes", spm_bm_credit: "no" });
check("F2   Nursing without SPM Bahasa Melayu credit -> does not meet (Nursing Board rule)",
      starts(r, "Does not meet") && inc(r, "Bahasa Melayu"), r);
c = new Chat(); r = await c.say("am I eligible for medicine? international", { qualification: "O-Level", mbbs_grade_b: "yes" });
c2 = new Chat(); r2 = await c2.say("am I eligible for foundation for medicine? malaysian", { qualification: "UEC" });
check("F3   Foundation for MBBS with O-Level Grade B sciences -> meets with interview note; UEC (not listed for Foundation) -> referral",
      starts(r, "Meets.") && inc(r, "interview") && r2.fallback === true, r);
c = new Chat(); r = await c.say("Can I qualify?", { citizenship: "Malaysian", qualification: "SPM", field: "STREAM_Y", programme: "F_ACCOUNTING",
                                                    spm_5cr_math: "yes", eng_credit_found: "yes" });
let fieldQ = c.log.map(([, x]) => x).find(x => x.slot === "field");
check("F4   SPM -> asked for a Foundation stream (P/S/X/Y) -> Stream Y -> Accounting; English credit also answers 'pass in English'",
      starts(r, "Meets.") && JSON.stringify(fieldQ.buttons.map(b => b.payload)) === JSON.stringify(["STREAM_P", "STREAM_S", "STREAM_X", "STREAM_Y"])
      && inc(r, "Stream Y") && !c.log.some(([, x]) => x.slot === "spm_english_pass"), r);
c = new Chat(); r = await c.say("Can I qualify?", { citizenship: "Malaysian", qualification: "STPM", field: "AREA_BUS" });
fieldQ = c.log.map(([, x]) => x).find(x => x.slot === "field");
check("F9   STPM -> asked for a degree field (no Foundation streams) -> business field lists the degrees",
      r.slot === "programme" && r.buttons.some(b => b.payload === "D_ACCOUNTING")
      && !fieldQ.buttons.some(b => b.payload.startsWith("STREAM_")), r);
c = new Chat(); r = await c.say("I want to do foundation for architecture, malaysian SPM", { spm_5credits: "yes", eng_credit_found: "yes", spm_art_credit: "no" });
check("F5   Architecture without an Art credit -> conditional (portfolio)", starts(r, "May be accepted with conditions") && inc(r, "portfolio"), r);
c = new Chat(); r = await c.say("can I apply foundation for journalism in chinese media? malaysian spm",
  { spm_5cr: "yes", spm_english_credit: "yes", spm_chinese_pass: "no" });
check("F6   Journalism in Chinese Media without SPM Chinese -> conditional (interview + written test)",
      starts(r, "May be accepted with conditions") && inc(r, "written test"), r);
c = new Chat(); r = await c.say("foundation for business, malaysian, UEC", { uec_b3: "yes", eng_credit_found: "yes", spm_math_pass: "no" });
check("F7   Business via UEC without a Maths pass -> does not meet", starts(r, "Does not meet") && inc(r, "Mathematics"), r);
const nProg = (await db.query("SELECT id FROM programme WHERE id LIKE 'F_%'")).length;
let srcs = new Set((await db.query("SELECT DISTINCT source_url FROM requirement")).map(x => x.source_url.split("/").pop()));
check("F8   all 18 Foundation tracks loaded, rules from all four stream PDFs",
      nProg === 18 && ["MER-F-PQ.pdf", "MER-F-S.pdf", "MER-F-XVW.pdf", "MER-F-Y.pdf"].every(f => srcs.has(f)),
      { text: `${nProg} tracks, sources ${JSON.stringify([...srcs].sort())}` });

// ---- direct entry to the other degrees (MER-B-*.pdf)
c = new Chat(); r = await c.say("can I study accounting with STPM? malaysian",
  { stpm_cplus2: "yes", spm_math_credit: "no", acc_english: "yes", spm_english_credit: "yes" });
check("D1   Accounting, STPM, no SPM Maths credit -> conditional (Mathematics Enhancement Course)",
      starts(r, "May be accepted with conditions") && inc(r, "Mathematics Enhancement Course") && inc(r, "MER-B-AcEcFi.pdf"), r);
c = new Chat(); r = await c.say("can I do nursing with STPM? malaysian", { stpm_cgpa: "2.5", spm_bm_credit: "yes", english_test: "IELTS 5.0" });
check("D2   Nursing needs IELTS 5.5 (Nursing Board) for everyone -> IELTS 5.0 does not meet",
      starts(r, "Does not meet") && inc(r, "5.5"), r);
c = new Chat(); r = await c.say("am I eligible for mechanical engineering? international, A-Level",
  { alevel_math_natsci: "yes", english_medium: "no", english_test: "IELTS 5.0" });
check("D3   Engineering, international A-Level, IELTS 5.0 -> meets", starts(r, "Meets.") && inc(r, "MER-B-EnTePh.pdf"), r);
c = new Chat(); r = await c.say("can I study marketing? international, STPM",
  { stpm_c2: "yes", spm_math_pass: "yes", spm_english_pass: "yes", english_medium: "no", english_test: "IELTS 5.0" });
check("D4   Business degrees need CEFR Low B2 for international applicants -> IELTS 5.0 does not meet",
      starts(r, "Does not meet") && inc(r, "5.5"), r);
c = new Chat(); r = await c.say("can I study physics with STPM? malaysian");
check("D5   criterion without a hand-written question is asked using the rule's own wording",
      r.slot === "stpm_c2" && ((await c.say("yes")).text || "").startsWith("Do you have physics among your STPM subjects"), r);
c = new Chat(); r = await c.say("can I study accounting? malaysian, SPM");
check("D6   SPM holder asking for an Accounting degree is routed to Foundation in Arts (accounting track)",
      (r.profile.programme || "").includes("Foundation") && r.slot === "spm_5cr_math", r);
c = new Chat(); r = await c.say("can I study finance with UEC? malaysian",
  { uec_b5_5: "yes", uec_math_b: "no", spm_math_credit: "yes", spm_english_pass: "yes", spm_english_credit: "yes" });
check("D7   Finance via UEC without B in UEC Maths but with SPM Maths credit -> meets (alternative path)", starts(r, "Meets."), r);
const nDeg = (await db.query("SELECT id FROM programme WHERE id LIKE 'D_%'")).length;
srcs = new Set((await db.query("SELECT DISTINCT source_url FROM requirement WHERE source_url LIKE '%MER-B-%'")).map(x => x.source_url.split("/").pop()));
check("D8   rules loaded from all 10 degree MER PDFs", srcs.size === 10, { text: `${nDeg} degree groups, sources ${JSON.stringify([...srcs].sort())}` });

const passed = RESULTS.filter(Boolean).length;
console.log(`\n${passed}/${RESULTS.length} passed`);
server.close(); await db.close();
process.exit(passed === RESULTS.length ? 0 : 1);
