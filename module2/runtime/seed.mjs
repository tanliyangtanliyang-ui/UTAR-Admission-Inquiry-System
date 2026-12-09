/* Loads the UTAR rule base. Run once: node seed.js  (drops and recreates the tables)

Every record was copied by hand from an official UTAR page or PDF and carries that link:
  MER_ICT   Minimum Entry Requirements, ICT programmes (DACE/MER&LR-Jan2027)
  MER_F*    Minimum Entry Requirements, Foundation in Science (Streams P, S) and Arts (Streams X, Y) (DACE/MER&LR-Jan2027)
  MER(...)  Minimum Entry Requirements of the other degree groups (MER-B-*.pdf)
  ENTRY     Entry Qualifications and English Language Requirements
  APPLY     Apply Now;  CHECKLIST  Application Checklist;  FAQ;  INTAKE  Intake & Academic Calendar;
  ACCEPT    Acceptance & Registration
Qualifications not stored here (STAM, SAM, CPU, IB, TVET diplomas, ...) get the safe fallback. */
import path from "node:path";
import { fileURLToPath } from "node:url";
const db=new Proxy({}, {get(){throw Error("Database operations disabled")}});

const BASE = "https://admission.utar.edu.my/";
const MER_ICT = BASE + "documents/MER-B-InCoTe.pdf";
const MER_FP = BASE + "documents/MER-F-PQ.pdf";     // Foundation in Science, Stream P
const MER_FS = BASE + "documents/MER-F-S.pdf";      // Foundation in Science, Stream S
const MER_FX = BASE + "documents/MER-F-XVW.pdf";    // Foundation in Arts, Stream X
const MER_FY = BASE + "documents/MER-F-Y.pdf";      // Foundation in Arts, Stream Y
const ENTRY = BASE + "Entry-Qualifications-and-English-Language-Requirements.php";
const APPLY = BASE + "Apply_Now.php";
const CHECKLIST = BASE + "documents/Application-Checklist.pdf";
const FAQ = BASE + "FAQs.php";
const INTAKE = BASE + "intake-and-Academic-Calendar.php";
const ACCEPT = BASE + "Acceptance-and-Registration.php";
const CONTACT = BASE + "Contact-Us.php";
export const LAST_CHECKED = "2026-11-26";      // the day the pages above were read; update when you re-check them

const f2 = x => x.toFixed(2);                                  // 2.0 -> "2.00"
const f1 = x => (Number.isInteger(x) ? x.toFixed(1) : String(x));   // 5.0 -> "5.0", 6.5 -> "6.5"

const UNI = "Universiti Tunku Abdul Rahman (UTAR)";
export const PROGRAMMES = [
  ["UTAR_CS", "Bachelor of Computer Science (Honours) / Bachelor of Software Engineering (Honours)", UNI, CONTACT],
  ["UTAR_IS_IT", "Bachelor of Information Systems (Honours) / Bachelor of Information Technology (Honours) " +
                 "(Communications and Networking, Industrial Intelligent Systems)", UNI, CONTACT],
];
// Foundation tracks, one per group of degrees with the same entry rules (MER-F-PQ / -S / -XVW / -Y)
const FOUNDATIONS = {
  F_MATH_ICT: "Foundation in Science (Stream P) or Foundation in Arts (Stream Y) → Computing, IT & Mathematics degrees (Computer Science, Software Engineering, Information Systems, " +
              "Information Technology, Actuarial Science, Applied / Financial Mathematics, Construction / Industrial Management)",
  F_ENG_SCI: "Foundation in Science (Stream P) → Engineering & Physical Science degrees (all Engineering degrees, IT (Computer Engineering), " +
             "Electronic Systems, Physics, Statistical Computing and Decision Analytics)",
  F_LOGISTICS_SHIP: "Foundation in Science (Stream P) or Foundation in Arts (Stream Y) → BSc (Hons) Logistics and International Shipping",
  F_OSH: "Foundation in Science (Stream P) or Foundation in Arts (Stream Y) → BSc (Hons) Occupational Safety and Health with Environmental Health",
  F_ARCH: "Foundation in Science (Stream P) or Foundation in Arts (Stream X) → BSc (Hons) Architecture (Foundation at Sungai Long campus only)",
  F_QS: "Foundation in Science (Stream P) or Foundation in Arts (Stream Y) → Bachelor in Quantity Surveying",
  F_LIFE_SCI: "Foundation in Science (Stream S) → Life & Health Science degrees (Agricultural Science, Food Science, Biochemistry, " +
              "Biotechnology, Chemistry, Dietetics, Plantation Technology, Chinese Medicine, Physiotherapy*, Biomedical Science). " +
              "*Physiotherapy applicants must pass a suitability interview",
  F_COUNSELLING: "Foundation in Science (Stream S) or Foundation in Arts (Stream X) → Guidance and Counselling (applicants must pass a suitability interview)",
  F_MBBS: "Foundation in Science (Stream S) → Medicine (MBBS)",
  F_NURSING: "Foundation in Science (Stream S) or Foundation in Arts (Stream Y) → Nursing",
  F_COMM: "Foundation in Arts (Stream X) → Communication degrees (Advertising, Journalism, Public Relations, Corporate Communication, " +
          "Broadcasting, Creative Media)",
  F_ARTS_DESIGN: "Foundation in Arts (Stream X) → Early Childhood Education, Digital Animation, Game Design, Graphic Design and Multimedia " +
                 "(design degrees ask for a portfolio)",
  F_CHINESE: "Foundation in Arts (Stream X) → Applied Chinese Language / Chinese Studies",
  F_ENGLISH: "Foundation in Arts (Stream X) → English Language / TESL",
  F_JCM: "Foundation in Arts (Stream X) → Journalism in Chinese Media",
  F_PSYCH: "Foundation in Arts (Stream X) → Psychology",
  F_ACCOUNTING: "Foundation in Arts (Stream Y) → Accounting, Commerce (Accounting), Finance, Finance (Financial Technology)",
  F_BUSINESS: "Foundation in Arts (Stream Y) → Business, Economics, Marketing, International Business, Logistics and Supply Chain, " +
              "Building and Property Management",
};
PROGRAMMES.push(...Object.entries(FOUNDATIONS).map(([k, v]) => [k, v, UNI, CONTACT]));
const QUALIFICATIONS = [["STPM", "STPM"], ["ALEVEL", "A-Level"], ["UEC", "UEC"], ["FOUNDATION", "Foundation / Matriculation"],
  ["DIPLOMA_COMP", "Diploma in Computing (Level 4, MQF)"], ["DIPLOMA_OTHER", "Diploma in another field (Level 4, MQF)"],
  ["SPM", "SPM"], ["OLEVEL", "O-Level / IGCSE"]];

const MEC_CS = "You must take and pass the Mathematics Enhancement Course (MEC) before taking the related core courses.";
const MEC_IT = "Without a credit (but with a pass) in SPM Mathematics you must take and pass the Mathematics Enhancement " +
  "Course (MEC) before joining. Foundation/Matriculation students may be exempted if their qualification has " +
  "Mathematics higher than SPM Mathematics.";
const OTHER_TESTS = "Other accepted tests at the same level: Cambridge English 154, TOEFL Essentials 7.5, OET 100, ELS CIEP Level 107";
const IEP = "If you have at least a pass in SPM English, you may still be admitted, but you must take the Intensive English " +
  "Programme (IEP) and pass CEFR B2 before joining the degree. " + OTHER_TESTS + ", HEET 6.";

/** One requirement row, in the column order of the INSERT in run(). */
function R(p, q, crit, label, kind = "bool", minValue = null, grp = null,
           { note = null, failNote = null, conditional = 0, cit = null, src = MER_ICT, valueList = null,
             effectiveFrom = null, effectiveTo = null, verify = 0 } = {}) {
  return [p, q, cit, crit, label, kind, minValue, valueList, grp, note, failNote, conditional,
          effectiveFrom, effectiveTo, verify, src, LAST_CHECKED];
}

// minimum (IELTS, MUET, TOEFL iBT, PTE) per English level used in the MER footnotes
const ENG_LEVELS = { B1: [5.0, 3.5, 40, 47],        // CEFR High B1 (most programmes)
                     B2: [5.5, 4.0, 46, 51],        // CEFR Low B2
                     C1: [6.0, 4.0, 60, 59],        // Finance, English Language / TESL, MBBS (Malaysian)
                     MBBS_INTL: [6.5, 4.5, 79, 63],
                     NURSING: [5.5, 3.0, 46, 51] }; // Malaysian Nursing Board
const ENG_OTHER = { B1: "Cambridge English 154, TOEFL Essentials 7.5, OET 100, ELS CIEP Level 107",
                    B2: "Cambridge English 160, TOEFL Essentials 8, OET 200, ELS CIEP Level 108",
                    C1: "Cambridge English 169, TOEFL Essentials 8.5, OET 250, ELS CIEP Level 109",
                    MBBS_INTL: "Cambridge English 176, TOEFL Essentials 9.5, OET 300, ELS CIEP Level 109",
                    NURSING: "Cambridge English 160, TOEFL Essentials 8, OET 200, ELS CIEP Level 108" };

function englishTests(p, q, cit, grp, failNote, conditional, level = "B1", src = MER_ICT) {
  const [ielts, muet, toefl, pte] = ENG_LEVELS[level];
  return [["ielts", `IELTS Band ${f1(ielts)}`, ielts], ["muet", `MUET Band ${f1(muet)}`, muet],
          ["toefl", `TOEFL iBT ${toefl}`, toefl], ["pte", `PTE Academic ${pte}`, pte]]
    .map(([t, label, m]) => R(p, q, t, label, "min", m, grp, { failNote, conditional, cit, src }));
}

/** English rules from the MER footnotes.
    std      Malaysian: credit / B1 test, else Intensive English Programme (conditional); A-Level: pass in SPM English.
             International: test at `level`, unless taught fully in English.
    chinese  Malaysian: pass in SPM English only (already in the academic rows); international as std.
    tesl     everyone: test at C1 (Foundation / Diploma taught fully in English are exempt).
    mbbs     Malaysian: Grade A English or C1 test; international: MBBS_INTL test.
    nursing  everyone: Malaysian Nursing Board test level. */
function degreeEnglish(p, q, level = "B1", mode = "std", src = MER_ICT) {
  const rows = [], other = ENG_OTHER[level] + ".";
  const medium = (cit, grp, kw = {}) => R(p, q, "english_medium", "Qualification conducted fully in English" +
      (cit === "international" ? ", or from a country with English as an official language" : ""), "bool", null, grp,
    { cit, src, note: "You must still have at least a pass in English at SPM level / equivalent.", ...kw });
  if (mode === "nursing")
    return englishTests(p, q, null, "ENG", ENG_OTHER.NURSING + " are also accepted.", 0, "NURSING", src);
  if (mode === "mbbs")
    return [R(p, q, "eng_grade_a", "Grade A in O-Level / 1119 / UEC English", "bool", null, "ENG", { cit: "malaysian", src }),
      ...englishTests(p, q, "malaysian", "ENG", ENG_OTHER.C1 + " are also accepted.", 0, "C1", src),
      ...englishTests(p, q, "international", "ENG", ENG_OTHER.MBBS_INTL + " are also accepted.", 0, "MBBS_INTL", src)];
  if (mode === "tesl") {
    if (["FOUNDATION", "DIPLOMA_COMP", "DIPLOMA_OTHER"].includes(q)) rows.push(medium(null, "ENG"));
    else rows.push(medium("international", "ENG"));
    return [...rows, ...englishTests(p, q, null, "ENG", ENG_OTHER.C1 + " are also accepted.", 0, "C1", src)];
  }
  if (mode === "std") {
    if (q === "ALEVEL") {
      rows.push(R(p, q, "spm_english_pass", "At least a pass in English at SPM level / equivalent " +
                  "(A-Level applicants do not need an English test)", "bool", null, null, { cit: "malaysian", src }));
    } else {
      if (["FOUNDATION", "DIPLOMA_COMP", "DIPLOMA_OTHER"].includes(q))
        rows.push(medium("malaysian", "ENG", { failNote: IEP, conditional: 1 }));
      rows.push(R(p, q, "spm_english_credit", "Credit in SPM English / Grade C in O-Level English / Grade B in UEC English",
                  "bool", null, "ENG", { cit: "malaysian", failNote: IEP, conditional: 1, src }));
      rows.push(...englishTests(p, q, "malaysian", "ENG", IEP, 1, "B1", src));
    }
  }
  rows.push(medium("international", "ENG", { failNote: other }));
  rows.push(...englishTests(p, q, "international", "ENG", other, 0, level, src));
  return rows;
}

/** CGPA >= full meets; floor <= CGPA < full may be admitted after a thorough internal evaluation (conditional). */
function diploma(p, q, label, full, floor) {
  return [R(p, q, "diploma_cgpa", `Diploma CGPA above ${f2(floor)} (lowest CGPA UTAR will evaluate)`, "min", floor),
          R(p, q, "diploma_cgpa", `${label} with CGPA at least ${f2(full)}`, "min", full, null, { conditional: 1,
            failNote: `Candidates with CGPA below ${f2(full)} but above ${f2(floor)} may be admitted subject to a thorough internal evaluation.` })];
}

export function ictRules() {
  const rows = [];
  // ---- Bachelor of Computer Science / Software Engineering (MER page 3-4)
  let p = "UTAR_CS";
  const mathCs = (q, first) => [first,
    R(p, q, "spm_addmath", "Credit in Additional Mathematics at SPM level / equivalent", "bool", null, "MATH"),
    R(p, q, "spm_math_sci", "Credit in SPM Mathematics and 1 Science, Technology or Engineering subject", "bool", null, "MATH", { note: MEC_CS })];
  rows.push(R(p, "STPM", "stpm_c2", "At least Grade C (GP 2.00) in any 2 STPM subjects"));
  rows.push(...mathCs("STPM", R(p, "STPM", "stpm_math_sci", "STPM Science stream with at least Grade C in 1 Mathematics and 1 Science/ICT subject", "bool", null, "MATH")));
  rows.push(R(p, "ALEVEL", "alevel_d2", "At least Grade D in any 2 A-Level subjects"));
  rows.push(...mathCs("ALEVEL", R(p, "ALEVEL", "alevel_math_sci", "At least Grade D in 1 Mathematics and 1 Science/ICT subject", "bool", null, "MATH")));
  rows.push(R(p, "UEC", "uec_b5", "Grade B in 5 UEC subjects"));
  rows.push(...mathCs("UEC", R(p, "UEC", "uec_math_sci", "The 5 subjects include 1 Mathematics and 1 Science/ICT subject", "bool", null, "MATH")));
  rows.push(R(p, "FOUNDATION", "foundation_cgpa", "Foundation / Matriculation CGPA at least 2.00", "min", 2.00));
  rows.push(...mathCs("FOUNDATION", R(p, "FOUNDATION", "found_addmath_equiv", "Pass in a Mathematics subject equivalent to SPM Additional Mathematics", "bool", null, "MATH")));
  rows.push(...diploma(p, "DIPLOMA_COMP", "Diploma in Computing (Level 4, MQF)", 2.50, 2.00));
  rows.push(...diploma(p, "DIPLOMA_OTHER", "Diploma in Science and Technology (Level 4, MQF)", 2.75, 2.50));
  rows.push(R(p, "DIPLOMA_OTHER", "spm_addmath", "Credit in Additional Mathematics at SPM level / equivalent", "bool", null, "MATH"),
            R(p, "DIPLOMA_OTHER", "spm_math_sci", "Credit in SPM Mathematics and 1 Science, Technology or Engineering subject", "bool", null, "MATH", { note: MEC_CS }));
  // ---- Bachelor of Information Systems / Information Technology (MER page 1)
  p = "UTAR_IS_IT";
  const mathIt = q => [R(p, q, "spm_math_credit", "Credit in Mathematics at SPM level / equivalent", "bool", null, "MATH"),
                       R(p, q, "spm_math_pass", "Pass in Mathematics at SPM level / equivalent", "bool", null, "MATH", { note: MEC_IT })];
  rows.push(R(p, "STPM", "stpm_c2", "At least Grade C (GP 2.00) in any 2 STPM subjects"), ...mathIt("STPM"));
  rows.push(R(p, "ALEVEL", "alevel_d2", "At least Grade D in any 2 A-Level subjects"), ...mathIt("ALEVEL"));
  rows.push(R(p, "UEC", "uec_b5", "Grade B in 5 UEC subjects"), ...mathIt("UEC"));
  rows.push(R(p, "FOUNDATION", "foundation_cgpa", "Foundation / Matriculation CGPA at least 2.00", "min", 2.00), ...mathIt("FOUNDATION"));
  rows.push(...diploma(p, "DIPLOMA_COMP", "Diploma in Computing (Level 4, MQF)", 2.50, 2.00));
  rows.push(...diploma(p, "DIPLOMA_OTHER", "Diploma in a non-computing field (Level 4, MQF)", 2.75, 2.50), ...mathIt("DIPLOMA_OTHER"));
  // ---- Bachelor of Information Technology (Computer Engineering) (MER page 2)
  p = "D_IT_CE";
  rows.push(R(p, "STPM", "stpm_c2", "At least Grade C (GP 2.00) in any 2 STPM subjects"), ...mathIt("STPM"));
  rows.push(R(p, "ALEVEL", "alevel_d2", "At least Grade D in any 2 A-Level subjects"), ...mathIt("ALEVEL"));
  rows.push(R(p, "UEC", "uec_b5", "Grade B in 5 UEC subjects"), ...mathIt("UEC"));
  rows.push(R(p, "FOUNDATION", "found_relevant", "A Foundation / Matriculation in a field relevant to this programme"),
            R(p, "FOUNDATION", "foundation_cgpa", "Foundation / Matriculation CGPA at least 2.00", "min", 2.00), ...mathIt("FOUNDATION"));
  rows.push(...diploma(p, "DIPLOMA_COMP", "Diploma in Computing (Level 4, MQF)", 2.50, 2.00));
  rows.push(...diploma(p, "DIPLOMA_OTHER", "Diploma in Science and Technology (Level 4, MQF)", 2.75, 2.00));
  // English for every ICT degree x qualification
  for (const pp of ["UTAR_CS", "UTAR_IS_IT", "D_IT_CE"])
    for (const q of ["STPM", "ALEVEL", "UEC", "FOUNDATION", "DIPLOMA_COMP", "DIPLOMA_OTHER"])
      rows.push(...degreeEnglish(pp, q));
  return [...rows, ...foundationRules(), ...degreeRules()];
}

// ---------------------------------------------------------------- Foundation (MER-F-PQ, -S, -XVW, -Y)
const STREAMS = { P: ["Foundation in Science, Physical Science stream (Stream P)", MER_FP],
                  S: ["Foundation in Science, Biological Science stream (Stream S)", MER_FS],
                  X: ["Foundation in Arts, Arts & Social Science stream (Stream X)", MER_FX],
                  Y: ["Foundation in Arts, Management & Accountancy stream (Stream Y)", MER_FY] };
// the academic requirement at each level, per school qualification
const LEVELS = {
  SPM: { sci2: ["spm_5credits", "SPM with 5 credits including Mathematics and 2 Science subjects"],
         math: ["spm_5cr_math", "SPM with 5 credits including Mathematics"],
         sci1: ["spm_5cr_sci", "SPM with 5 credits including 1 Science subject"],
         any: ["spm_5cr", "SPM with 5 credits"] },
  UEC: { sci2: ["uec_b_math_2sci", "UEC Grade B in 1 Mathematics subject and 2 Science subjects"],
         math: ["uec_b3_math", "UEC Grade B in 3 subjects including Mathematics"],
         sci1: ["uec_b3_sci", "UEC Grade B in 3 subjects including 1 Science subject (or a credit in 1 SPM Science subject)"],
         any: ["uec_b3", "UEC Grade B in 3 subjects"] },
  OLEVEL: { sci2: ["olevel_c5", "O-Level Grade C in 5 subjects including Mathematics and 2 Science subjects"],
            math: ["olevel_c5_math", "O-Level Grade C in 5 subjects including Mathematics"],
            sci1: ["olevel_c5_sci", "O-Level Grade C in 5 subjects including 1 Science subject (or a credit in 1 SPM Science subject)"],
            any: ["olevel_c5_any", "O-Level Grade C in 5 subjects"] },
};
const EEP7 = "You may still be admitted, but you must take the English Enhancement Programme and pass English Level 7 " +
  "before, or within the first two trimesters of, the Foundation programme.";
const EEP6 = EEP7.replace("Level 7", "Level 6");
const ENG_CREDIT = "Credit in English at SPM level / equivalent, or a recognised English examination";
const SCI_WAIVER = " (can be waived if a higher qualification has Biology / Physics / Chemistry / General Science with an equivalent or higher result)";

// [programme, [[stream, level]], extras, english]
//   extras: list of X(criterion, label, quals or null, citizenship or null, {failNote, conditional})
//   english: "eep7" (credit or EEP Level 7, conditional), "hard" (credit required), "eep7_olevel" (only O-Level), null
const X = (crit, label, quals = null, cit = null, kw = {}) => [crit, label, quals, cit, kw];
const FOUNDATION_RULES = [
  ["F_MATH_ICT", [["P", "sci2"], ["Y", "math"]], [], "eep7"],
  ["F_ENG_SCI", [["P", "sci2"]], [], "eep7"],
  ["F_LOGISTICS_SHIP", [["P", "sci2"], ["Y", "any"]], [], "eep7"],
  ["F_OSH", [["P", "sci2"], ["Y", "sci1"]], [], "eep7"],
  ["F_ARCH", [["P", "sci2"], ["X", "math"]],
   [X("spm_art_credit", "Credit in SPM Pendidikan Seni / O-Level or UEC Art", null, null, { conditional: 1,
      failNote: "Applicants without an Art credit must submit a portfolio for review." })], "eep7"],
  ["F_QS", [["P", "sci2"], ["Y", "math"]],
   [X("spm_bm_or_bi_credit", "Credit in Bahasa Melayu or English at SPM / O-Level (Grade B in UEC Bahasa Malaysia / English) as required by BQSM")],
   "eep7"],
  ["F_LIFE_SCI", [["S", "sci2"]], [], "eep7"],
  ["F_COUNSELLING", [["S", "sci2"], ["X", "any"]], [], "eep7"],
  ["F_NURSING", [["S", "sci2"], ["Y", "math"]],
   [X("spm_bm_credit", "Credit in SPM Bahasa Melayu (Malaysian Nursing Board requirement)", ["SPM", "UEC"]),
    X("spm_bm_credit", "Credit in O-Level Malay First Language (local candidates, Malaysian Nursing Board requirement)", ["OLEVEL"], "malaysian")],
   "hard"],
  ["F_COMM", [["X", "any"]],
   [X("spm_english_credit", "Credit in English (SPM) / Grade B in UEC English", ["SPM", "UEC"]),
    X("spm_english_pass", "Pass in English language / equivalent", ["OLEVEL"])], "eep7_olevel"],
  ["F_ARTS_DESIGN", [["X", "any"]], [], "eep7"],
  ["F_CHINESE", [["X", "any"]],
   [X("spm_chinese_credit", "Credit in Chinese (SPM / O-Level / UEC), STPM Chinese pass, New HSK Level 5 (180+) or TOCFL Level 3"),
    X("spm_english_pass", "Pass in English language at SPM level / equivalent", null, null, { conditional: 1, failNote: EEP6 })], null],
  ["F_ENGLISH", [["X", "any"]],
   [X("spm_english_credit", "Credit in English (SPM) / Grade C in O-Level English / Grade B in UEC English")], null],
  ["F_JCM", [["X", "any"]],
   [X("spm_english_credit", "Credit in English (SPM) / Grade B in UEC English", ["SPM", "UEC"]),
    X("spm_english_pass", "Pass in English language / equivalent", ["OLEVEL"]),
    X("spm_chinese_pass", "Pass in SPM Chinese (or New HSK Level 4 / TOCFL Level 4)", null, null, { conditional: 1,
      failNote: "You may still apply, but must pass a Chinese language proficiency interview and a written test (a 300-500 word essay)." })],
   "eep7_olevel"],
  ["F_PSYCH", [["X", "any"]],
   [X("spm_science_credit", "Credit in 1 Science subject" + SCI_WAIVER),
    X("spm_math_pass", "Pass in 1 Mathematics subject at SPM level / equivalent"),
    X("spm_english_pass", "Pass in English language at SPM level / equivalent")], "eep7"],
  ["F_ACCOUNTING", [["Y", "math"]], [X("spm_english_pass", "Pass in English language at SPM level / equivalent")], "eep7"],
  ["F_BUSINESS", [["Y", "any"]],
   [X("spm_math_pass", "Pass in Mathematics at SPM level / equivalent"),
    X("spm_english_pass", "Pass in English language at SPM level / equivalent")], "eep7"],
];

function foundationRules() {
  const rows = [];
  for (const [p, routes, extras, english] of FOUNDATION_RULES) {
    const mainSrc = STREAMS[routes[0][0]][1];
    for (const q of ["SPM", "UEC", "OLEVEL"]) {
      if (routes.length === 1) {
        const [crit, label] = LEVELS[q][routes[0][1]];
        rows.push(R(p, q, crit, label, "bool", null, null, { src: mainSrc, note: `Route: ${STREAMS[routes[0][0]][0]}.` }));
      } else {   // either stream leads to the degree: the first one met is reported
        routes.forEach(([stream, level], k) => {
          const [crit, label] = LEVELS[q][level];
          const other = routes.length === 2 ? STREAMS[routes[1 - k][0]][0] : null;
          const note = `Route: ${STREAMS[stream][0]}.` + (k === 0 && other ? ` You may also choose ${other}.` : "");
          rows.push(R(p, q, crit, `${label} (for ${STREAMS[stream][0].split(",")[0]})`, "bool", null, "ROUTE",
                      { src: STREAMS[stream][1], note }));
        });
      }
      // English credit first: a "yes" also answers the "pass in English" extras (engine IMPLIED_BY)
      if (english === "eep7" || (english === "eep7_olevel" && q === "OLEVEL"))
        rows.push(R(p, q, "eng_credit_found", ENG_CREDIT, "bool", null, null, { src: mainSrc, failNote: EEP7, conditional: 1 }));
      else if (english === "hard")
        rows.push(R(p, q, "eng_credit_found", ENG_CREDIT + " (required, no conditional entry)", "bool", null, null, { src: mainSrc }));
      for (const [crit, label, quals, cit, kw] of extras)
        if (quals === null || quals.includes(q))
          rows.push(R(p, q, crit, label, "bool", null, null, { cit, src: mainSrc, ...kw }));
    }
  }
  // Medicine (MBBS): SPM or O-Level only, Grade B in the science subjects and English
  const mbbsNote = "Shortlisted candidates must pass the admissions interview, and every MBBS student must obtain a credit in " +
    "SPM Bahasa Melayu within the first 2 years of the degree.";
  rows.push(R("F_MBBS", "SPM", "mbbs_grade_b", "SPM with 5 credits with Grade B in Biology, Chemistry, Physics, " +
              "Mathematics / Additional Mathematics and English", "bool", null, null, { src: MER_FS, note: mbbsNote }),
            R("F_MBBS", "OLEVEL", "mbbs_grade_b", "O-Level Grade B in Biology, Chemistry, Physics, " +
              "Mathematics / Additional Mathematics and English", "bool", null, null, { src: MER_FS, note: mbbsNote }));
  return rows;
}

// ---------------------------------------------------------------- direct entry to the other degrees (MER-B-*.pdf)
const MER = f => BASE + `documents/MER-B-${f}.pdf`;
const Q = (crit, label, kind = "bool", minValue = null, { grp = null, note = null, failNote = null, cond = 0 } = {}) =>
  ({ crit, label, kind, minValue, grp, note, failNote, conditional: cond });
const MIN = (crit, label, m, kw = {}) => Q(crit, label, "min", m, kw);
const GROUP = (g, ...rows) => rows.map(r => ({ ...r, grp: g }));

const MEC = "You can still be admitted, but must pass the Mathematics Enhancement Course (MEC) before the related core courses.";
const ENG_TEST = "You can still be admitted, but must take a recognised English test and meet UTAR's English requirement before joining the degree.";
const STPM_C2 = Q("stpm_c2", "At least Grade C (GP 2.00) in any 2 STPM subjects");
const ALEVEL_D2 = Q("alevel_d2", "At least Grade D in any 2 A-Level subjects");
const UEC_B5 = Q("uec_b5", "Grade B in 5 UEC subjects");
const UEC_B5_5 = Q("uec_b5_5", "Grade B5 or better in 5 UEC subjects");
const STPM_C2_REL = Q("stpm_c2_relevant", "At least Grade C (GP 2.00) in 2 relevant STPM subjects");
const ALEVEL_D2_REL = Q("alevel_d2_relevant", "At least Grade D in 2 relevant A-Level subjects");
const UEC_B5_REL = Q("uec_b5_relevant", "Grade B in 5 relevant UEC subjects");
const STPM_CPLUS2 = Q("stpm_cplus2", "At least Grade C+ (GP 2.33) in 2 STPM subjects");
const FOUND_REL = Q("found_relevant", "A Foundation / Matriculation in a field relevant to this programme");
const FOUND_SCI = Q("found_science", "A Foundation in Science or Matriculation (Science stream)");
const DIP_REL = Q("diploma_relevant", "A Diploma (Level 4, MQF) in a field relevant to this programme");
const F = (m = 2.0, kw = {}) => MIN("foundation_cgpa", `Foundation / Matriculation CGPA of at least ${f2(m)}`, m, kw);
const D = (m = 2.0, kw = {}) => MIN("diploma_cgpa", `Diploma CGPA of at least ${f2(m)}`, m, kw);
const D_BAND = (full, floor, why) => [MIN("diploma_cgpa", `Diploma CGPA of at least ${f2(floor)}`, floor),
                                      MIN("diploma_cgpa", `Diploma CGPA of at least ${f2(full)}`, full, { cond: 1, failNote: why })];
const PASS_ME = [Q("spm_math_pass", "Pass in Mathematics at SPM level / equivalent", "bool", null, { failNote: MEC, cond: 1 }),
                 Q("spm_english_pass", "Pass in English at SPM level / equivalent", "bool", null, { failNote: ENG_TEST, cond: 1 })];
const EP = Q("spm_english_pass", "Pass in English at SPM level / equivalent");
const EC = Q("spm_english_credit", "Credit in English at SPM level / equivalent");
const F0 = F(), D0 = D();
const SIMPLE = (found = [F0], dip = [D0]) => ({ STPM: [STPM_C2], ALEVEL: [ALEVEL_D2], UEC: [UEC_B5], FOUNDATION: [...found], DIPLOMA: [...dip] });
const ALL_QUALS = ["STPM", "ALEVEL", "UEC", "FOUNDATION", "DIPLOMA"];
/** Adds rows to the qualifications in `quals`. */
const ADD = (spec, rows, quals = ALL_QUALS) =>
  Object.fromEntries(Object.entries(spec).map(([q, v]) => [q, [...v, ...(quals.includes(q) ? rows : [])]]));

const ART = Q("spm_art_credit", "Credit in SPM Pendidikan Seni / equivalent", "bool", null, { cond: 1,
  failNote: "Without it you must submit a portfolio: 3 A3 drawings plus an 8-10 minute video of you drawing one of them." });
const BQSM = Q("spm_math_bmbi_credit", "Credits in SPM / O-Level Mathematics AND Bahasa Melayu or English (BQSM requirement)");
const BM_NURSE = Q("spm_bm_credit", "Credit in SPM Bahasa Melayu (O-Level: Grade C in 5 subjects and, for local candidates, Malay First Language)");
const CHINESE_DEG = Q("deg_chinese_credit", "Credit in Chinese at SPM / equivalent (or O-Level / UEC Chinese credit, STPM Chinese pass, " +
  "New HSK Level 5 with 195+, or TOCFL Level 4)");
const CHINESE_PASS = Q("spm_chinese_pass", "Pass in SPM Bahasa Cina / equivalent (or New HSK Level 4 / TOCFL Level 4)", "bool", null, { cond: 1,
  failNote: "You may still apply, but must pass a Chinese language interview and a written test." });
const SPM_2SCI_MATH = Q("spm_2sci_math_credit", "Credits in 2 SPM Science subjects and 1 Mathematics subject");
const NO_PHYSICS = "Applicants without Physics may be admitted subject to the Faculty's recommendation.";

// [programme id, name, source PDF, English level for international applicants, English mode, rules per qualification]
const DEGREES = [
  ["D_ENG", "Engineering degrees: Biomedical, Chemical, Chemical (Process), Civil, Civil (Environmental), Electrical and Electronic, " +
   "Electronics, Industrial, Materials (January and June 2027 intakes only), Mechanical, Mechatronics, Telecommunications",
   MER("EnTePh"), "B1", "std",
   { STPM: [Q("stpm_math_natsci", "At least Grade C in STPM Mathematics and 1 relevant Natural Science subject")],
     ALEVEL: [Q("alevel_math_natsci", "At least Grade D in A-Level Mathematics and 1 relevant Natural Science subject")],
     UEC: [Q("uec_b5_math_natsci", "Grade B in 5 UEC subjects including 1 Mathematics subject and 1 relevant Natural Science subject")],
     FOUNDATION: [FOUND_REL, F0], DIPLOMA: [DIP_REL, D0] }],
  ["D_ENGTECH", "Bachelor of Technology (Honours) in Electronic Systems / in Industrial Management", MER("EnTePh"), "B1", "std",
   SIMPLE([FOUND_REL, F0], [DIP_REL, D0])],
  ["D_PHYSICS", "Bachelor of Science (Honours) Physics", MER("EnTePh"), "B1", "std",
   { STPM: [STPM_C2, Q("stpm_physics", "Physics among your STPM subjects with at least Grade C", "bool", null, { cond: 1, failNote: NO_PHYSICS })],
     ALEVEL: [ALEVEL_D2, Q("alevel_physics", "Physics among your A-Level subjects with at least Grade D", "bool", null, { cond: 1, failNote: NO_PHYSICS })],
     UEC: [UEC_B5, Q("uec_physics", "Physics among your 5 UEC subjects with Grade B", "bool", null, { cond: 1, failNote: NO_PHYSICS })],
     FOUNDATION: [FOUND_REL, F0], DIPLOMA: [DIP_REL, D0] }],
  ["D_ARCH", "Bachelor of Science (Honours) Architecture", MER("ArSuCo"), "B1", "std",
   ADD(ADD({ STPM: [STPM_C2], ALEVEL: [ALEVEL_D2], UEC: [UEC_B5_REL], FOUNDATION: [FOUND_REL, F0], DIPLOMA: [DIP_REL, D0] }, [ART]),
       [Q("spm_math_credit", "Credit in SPM Mathematics / equivalent (waived if your qualification has Mathematics at an equal or higher level)")],
       ["STPM", "ALEVEL", "UEC"])],
  ["D_BPM", "Bachelor of Building and Property Management (Honours)", MER("ArSuCo"), "B2", "std",
   { STPM: [Q("stpm_c3", "At least Grade C (GP 2.00) in 3 STPM subjects"), ...PASS_ME],
     ALEVEL: [Q("alevel_d3", "At least Grade D in 3 A-Level subjects"), ...PASS_ME],
     UEC: [UEC_B5, ...PASS_ME], FOUNDATION: [F0], DIPLOMA: [D0] }],
  ["D_CONSTRUCTION", "Bachelor of Technology (Honours) Construction Management (full-time, or part-time Open and Distance Learning)",
   MER("ArSuCo"), "B1", "std",
   ADD(SIMPLE([F0], [DIP_REL, ...D_BAND(2.50, 2.00, "Candidates with CGPA below 2.50 but above 2.00 must have at least one year of relevant working experience.")]),
       [Q("spm_math_eng_scitech", "Passes in SPM Mathematics, English and 1 science / technical / vocational subject")],
       ["STPM", "ALEVEL", "UEC"])],
  ["D_QS", "Bachelor in Quantity Surveying with Honours", MER("ArSuCo"), "B1", "std",
   { STPM: [Q("stpm_c3_math", "At least Grade C (2.00) in 3 STPM subjects including Mathematics"), BQSM],
     ALEVEL: [Q("alevel_d3_math", "At least Grade D in 3 A-Level subjects including Mathematics / Applied Mathematics"), BQSM],
     UEC: [Q("uec_b5_math_bmbi", "Grade B in 5 UEC subjects including Mathematics and Bahasa Malaysia or English " +
             "(or else a credit in SPM / O-Level Bahasa Melayu or English)")],
     FOUNDATION: [F(2.50), BQSM],
     DIPLOMA: [DIP_REL, ...D_BAND(2.67, 2.00, "For a BQSM-accredited QS diploma, CGPA 2.33-2.66 needs 2 years and 2.00-2.32 needs 3 years " +
                                  "of Quantity Surveying work experience."), BQSM] }],
  ["D_ACTUARIAL", "Bachelor of Science (Honours) Actuarial Science / Applied Mathematics with Computing / Financial Mathematics",
   MER("AcScApMa"), "B1", "std",
   SIMPLE([FOUND_REL, F0], [DIP_REL, D(2.50, { cond: 1, failNote: "Candidates with CGPA below 2.50 may be admitted subject to an interview." })])],
  ["D_STATS", "Bachelor of Science (Honours) Statistical Computing and Decision Analytics", MER("AcScApMa"), "B1", "std",
   { STPM: [STPM_C2], ALEVEL: [ALEVEL_D2_REL], UEC: [UEC_B5_REL], FOUNDATION: [FOUND_SCI, F0], DIPLOMA: [DIP_REL, D0] }],
  ["D_BIOMED", "Bachelor of Science (Honours) Biomedical Science", MER("MeHeSc"), "B1", "std",
   { STPM: [Q("stpm_biomed", "At least GPA 2.33 in any 2 of STPM Biology, Chemistry, Physics/Mathematics")],
     ALEVEL: [Q("alevel_biomed", "At least Grade D in any 2 of A-Level Biology, Chemistry, Physics/Mathematics")],
     UEC: [Q("uec_biomed", "Grade B in 5 UEC subjects including any 2 of Biology, Chemistry, Physics/Mathematics")],
     FOUNDATION: [F0, Q("found_biomed", "At least GPA 2.33 in any 2 of Biology, Chemistry, Physics/Mathematics in your Foundation / Matriculation")],
     DIPLOMA: [DIP_REL, D(2.50, { cond: 1, failNote: "Below 2.50 you need at least 3 years of working experience in a related field." })] }],
  ["D_DIETETICS", "Bachelor of Science (Honours) Dietetics", MER("MeHeSc"), "B1", "std",
   { STPM: [Q("stpm_dietetics", "At least GPA 2.33 in STPM Chemistry and 1 of Biology / Physics / Mathematics")],
     ALEVEL: [Q("alevel_dietetics", "At least Grade D in A-Level Chemistry and 1 of Biology / Physics / Mathematics")],
     UEC: [Q("uec_dietetics", "Grade B in 5 UEC subjects including Chemistry and 1 of Biology / Physics / Mathematics")],
     FOUNDATION: [F0, Q("found_dietetics", "At least GPA 2.33 in Chemistry and 1 of Biology / Physics / Mathematics in your Foundation / Matriculation")],
     DIPLOMA: [DIP_REL, D(2.50)] }],
  ["D_PHYSIO", "Bachelor of Physiotherapy (Honours) (applicants must pass a personal suitability and readiness interview)",
   MER("MeHeSc"), "B1", "std",
   { STPM: [Q("stpm_physio", "At least Grade C (GPA 2.00) in any 2 of STPM Biology, Mathematics, Physics/Chemistry")],
     ALEVEL: [Q("alevel_physio", "At least Grade D in any 2 of A-Level Biology, Mathematics, Physics/Chemistry")],
     UEC: [Q("uec_physio", "Grade B in 5 UEC subjects including any 2 of Biology, Mathematics, Physics/Chemistry")],
     FOUNDATION: [F0, Q("found_physio", "At least Grade C in any 2 of Biology, Mathematics, Physics/Chemistry in your Foundation / Matriculation")],
     DIPLOMA: [DIP_REL, D0] }],
  ["D_OSH", "Bachelor of Science (Honours) Occupational Safety and Health with Environmental Health", MER("MeHeSc"), "B2", "std",
   ADD(SIMPLE([FOUND_REL, F0], [D0]),
       [Q("spm_science_credit", "Credit in 1 Science subject at SPM level / equivalent", "bool", null, { cond: 1,
          failNote: "You can still be admitted, but must pass a special Enhancement Course before the related courses." })])],
  ["D_CHINESE_MED", "Bachelor of Chinese Medicine (Honours)", MER("MeHeSc"), "B1", "std",
   { STPM: [MIN("stpm_cgpa", "STPM CGPA of at least 2.50", 2.5), STPM_C2,
            ...GROUP("SCI", Q("stpm_c2_sci", "At least Grade C in 2 STPM Science subjects (Science stream)"), SPM_2SCI_MATH)],
     ALEVEL: [Q("alevel_c2", "At least Grade C in any 2 A-Level subjects"),
              ...GROUP("SCI", Q("alevel_c2_sci", "At least Grade C in 2 A-Level Science subjects"), SPM_2SCI_MATH)],
     UEC: [UEC_B5_5, ...GROUP("SCI", Q("uec_2sci", "Those 5 UEC subjects include 2 Science subjects"), SPM_2SCI_MATH)],
     FOUNDATION: [F(2.50), ...GROUP("SCI", FOUND_SCI, SPM_2SCI_MATH)],
     DIPLOMA: [Q("diploma_tcm", "A Diploma (Level 4) in Traditional & Complementary Medicine or a Science-related field"),
               ...D_BAND(2.50, 2.00, "With CGPA between 2.00 and 2.50 you need at least 2 years of relevant T&CM or Science work experience.")] }],
  ["D_MBBS", "Bachelor of Medicine and Bachelor of Surgery (M.B.B.S.) (one intake per year; at least 18 years old; shortlisted " +
   "applicants must pass an admissions interview; a credit in SPM Bahasa Melayu is needed within the first 2 years)",
   MER("MeHeSc"), "MBBS_INTL", "mbbs",
   { STPM: [Q("stpm_mbbs", "Grades BBB / ABC / AAC or CGPA 3.0 in STPM Biology, Chemistry and Physics/Mathematics")],
     ALEVEL: [Q("alevel_mbbs", "Grades BBB / ABC / AAC in A-Level Biology, Chemistry and Physics/Mathematics")],
     UEC: [Q("uec_mbbs", "Grade B4 or better in UEC Biology, Chemistry, Physics, Advanced Mathematics I and II")],
     FOUNDATION: [F(3.50), Q("found_mbbs", "GPA 3.00 in Biology, Chemistry and Physics/Mathematics (each at least Grade C) in a " +
                              "Foundation in Science / Matriculation / Pre-Medical of at least 1 year"),
                  Q("spm_mbbs_5b", "Grade B in SPM Biology, Chemistry, Physics, Mathematics/Additional Mathematics and English")],
     DIPLOMA: [Q("diploma_health", "A Diploma in Health Sciences or equivalent (5 semesters / 2.5 years)"), D(3.50),
               Q("spm_mbbs_dip", "At SPM: Grade B in 2 of Biology, Chemistry, Physics/Mathematics AND credits in English, " +
                                 "Mathematics/Additional Mathematics and 1 other subject")] }],
  ["D_NURSING", "Bachelor of Nursing (Honours) (June and October intakes only; at least 18 years old)", MER("MeHeSc"), "NURSING", "nursing",
   { STPM: [MIN("stpm_cgpa", "STPM CGPA of at least 2.00", 2.0), BM_NURSE],
     ALEVEL: [Q("alevel_nursing", "A-Level CGPA of at least 2.5 and Grade C in 3 subjects"), BM_NURSE],
     UEC: [Q("uec_b6_5", "Grade B6 or better in 5 UEC subjects"),
           Q("spm_bm_math_sci_credit", "Credits in SPM Bahasa Melayu, Mathematics and 1 Science subject")],
     FOUNDATION: [F(2.50), BM_NURSE], DIPLOMA: [D(2.50), BM_NURSE] }],
  ["D_PLANTATION", "Bachelor of Plantation Technology (Management) with Honours", MER("AgFoScBiSc"), "B1", "std",
   { STPM: [Q("stpm_c2_sci", "At least Grade C in 2 STPM Science subjects (Science stream)")],
     ALEVEL: [Q("alevel_d2_sci", "At least Grade D in 2 A-Level Science subjects")],
     UEC: [Q("uec_b5_2sci", "Grade B in 5 UEC subjects including 2 Science subjects")],
     FOUNDATION: [FOUND_REL, F0], DIPLOMA: [DIP_REL, D0] }],
  ["D_LIFESCI", "Bachelor of Science (Honours) Biochemistry / Chemistry / Agricultural Science / Food Science",
   MER("AgFoScBiSc"), "B1", "std", SIMPLE([FOUND_REL, F0], [DIP_REL, D0])],
  ["D_BIOTECH", "Bachelor of Science (Honours) Biotechnology", MER("AgFoScBiSc"), "B1", "std",
   ADD(SIMPLE([F0], [DIP_REL, D0]),
       [Q("spm_math_sci_other_credit", "Credits in SPM Mathematics, 1 Science subject and 1 other subject " +
          "(waived if your higher qualification results are equivalent or better)")], ["STPM", "ALEVEL", "UEC", "FOUNDATION"])],
  ["D_CHINESE", "Bachelor of Arts (Honours) Applied Chinese Language / Chinese Studies", MER("EdPsHu"), "B1", "chinese",
   ADD(SIMPLE(), [CHINESE_DEG, EP])],
  ["D_TESL_ENG", "Bachelor of Education (TESL) with Honours / Bachelor of Arts (Honours) English Language", MER("EdPsHu"), "C1", "tesl",
   ADD(SIMPLE(), [EC])],
  ["D_ECE", "Bachelor of Early Childhood Education (Honours)", MER("EdPsHu"), "B2", "std", SIMPLE()],
  ["D_COUNSELLING", "Bachelor of Social Science (Honours) Guidance and Counselling (applicants must pass a personal suitability " +
   "and readiness interview)", MER("EdPsHu"), "B1", "std", SIMPLE([F0], [DIP_REL, D0])],
  ["D_PSYCH", "Bachelor of Social Science (Honours) Psychology", MER("EdPsHu"), "B1", "std",
   ADD(SIMPLE(), [Q("spm_math_sci_credit", "Credits in 1 Mathematics and 1 Science subject at SPM / equivalent", "bool", null, { cond: 1,
                    failNote: "Without a credit in SPM Mathematics you can be admitted but must pass the Mathematics Enhancement Course " +
                              "(MEC); the Science credit can be waived if a higher qualification has a Science subject." }),
                  Q("spm_english_pass", "Pass in English at SPM level / equivalent", "bool", null, { cond: 1, failNote: ENG_TEST })])],
  ["D_DESIGN", "Bachelor of Arts (Honours) Digital Animation / Game Design / Graphic Design and Multimedia (portfolio required; " +
   "relevant Foundation / Diploma holders may be exempted)", MER("CoStCrTe"), "B2", "std", SIMPLE()],
  ["D_COMM", "Bachelor of Communication (Honours) Advertising / Broadcasting / Journalism / Public Relations, Bachelor in " +
   "Corporate Communication (Honours), Bachelor in Creative Media (Honours)", MER("CoStCrTe"), "B1", "std",
   { STPM: [STPM_C2, EC], ALEVEL: [ALEVEL_D2, EP], UEC: [UEC_B5, EC], FOUNDATION: [F0, EC], DIPLOMA: [D0, EC] }],
  ["D_JCM", "Bachelor of Arts (Honours) Journalism in Chinese Media", MER("CoStCrTe"), "B1", "std",
   { STPM: [STPM_C2, EC, CHINESE_PASS], ALEVEL: [ALEVEL_D2, EP, CHINESE_PASS], UEC: [UEC_B5, EC, CHINESE_PASS],
     FOUNDATION: [F0, EC, CHINESE_PASS], DIPLOMA: [D0, EC, CHINESE_PASS] }],
  ["D_GAMEDEV", "Bachelor of Science (Honours) Game Development (January and June 2027 intakes only; logical thinking test " +
   "required, relevant Foundation / Diploma holders may be exempted)", MER("CoStCrTe"), "B2", "std", SIMPLE()],
  ["D_BUSINESS", "Business Administration and Process Management degrees: Business Administration, Entrepreneurship, Healthcare " +
   "Management, Logistics and Supply Chain Management, Retail Management, Tourism Destination Marketing, International " +
   "Business, Marketing", MER("BuAdPrMa"), "B2", "std", ADD(SIMPLE(), PASS_ME, ["STPM", "ALEVEL", "UEC"])],
  ["D_LOGISTICS_SHIP", "Bachelor of Science (Honours) Logistics and International Shipping", MER("BuAdPrMa"), "B1", "std",
   SIMPLE([F0], [DIP_REL, D0])],
  ["D_ACCOUNTING", "Bachelor of Accounting (Honours) / Bachelor of Commerce (Honours) Accounting", MER("AcEcFi"), "B1", "std",
   ADD({ STPM: [STPM_CPLUS2], ALEVEL: [Q("alevel_d2b", "At least Grade D in 2 A-Level subjects")], UEC: [UEC_B5_5],
         FOUNDATION: [F(2.50)],
         DIPLOMA: D_BAND(2.50, 2.00, "Below 2.50 (but above 2.00) only for a Diploma in an Accounting field, subject to a thorough assessment.") },
       [Q("spm_math_credit", "Credit in Mathematics at SPM level / equivalent", "bool", null, { cond: 1, failNote: MEC }),
        Q("acc_english", "Credit in English at SPM level / MUET Band 3.0 / equivalent")])],
  ["D_BANKING", "BBA (Honours) Banking and Finance / BBA (Honours) Risk Management / Bachelor in Financial Economics Analytics (Honours)",
   MER("AcEcFi"), "B2", "std", ADD(SIMPLE(), PASS_ME, ["STPM", "ALEVEL", "UEC"])],
  ["D_ECONOMICS", "Bachelor of Economics (Honours) Global Economics", MER("AcEcFi"), "B2", "std",
   ADD({ STPM: [STPM_C2_REL], ALEVEL: [ALEVEL_D2_REL], UEC: [UEC_B5_REL], FOUNDATION: [F0], DIPLOMA: [D0] }, PASS_ME)],
  ["D_FINANCE", "Bachelor of Finance (Honours) / Bachelor of Finance (Financial Technology) with Honours", MER("AcEcFi"), "C1", "std",
   { STPM: [STPM_CPLUS2, ...GROUP("MATH", Q("stpm_math_principal", "A principal pass in STPM Mathematics"),
                                  Q("spm_math_credit", "Credit in Mathematics at SPM level / equivalent")), EP],
     ALEVEL: [ALEVEL_D2, ...GROUP("MATH", Q("alevel_math_d", "At least Grade D in A-Level Mathematics"),
                                  Q("spm_math_credit", "Credit in Mathematics at SPM level / equivalent")), EP],
     UEC: [UEC_B5_5, ...GROUP("MATH", Q("uec_math_b", "Grade B in UEC Mathematics"),
                              Q("spm_math_credit", "Credit in Mathematics at SPM level / equivalent")), EP],
     FOUNDATION: [F(2.50), Q("spm_math_credit", "Credit in Mathematics at SPM level / equivalent"), EP],
     DIPLOMA: [Q("diploma_finance", "A Diploma in Finance, Banking or Insurance (Level 4, MQF)"), D(2.50)] }],
];
PROGRAMMES.push(...DEGREES.map(([pid, name]) => [pid, name, UNI, CONTACT]));
PROGRAMMES.push(["D_IT_CE", "Bachelor of Information Technology (Honours) (Computer Engineering)", UNI, CONTACT]);

function degreeRules() {
  const rows = [];
  for (const [pid, , src, level, mode, spec] of DEGREES)
    for (const [qual, items] of Object.entries(spec))
      for (const q of qual === "DIPLOMA" ? ["DIPLOMA_COMP", "DIPLOMA_OTHER"] : [qual]) {
        for (const it of items)
          rows.push(R(pid, q, it.crit, it.label, it.kind, it.minValue, it.grp,
                      { note: it.note, failNote: it.failNote, conditional: it.conditional, src }));
        rows.push(...degreeEnglish(pid, q, level, mode, src));
      }
  return rows;
}

/** Every yes/no or number the rules can ask about, with the first label stored for it (used for questions). */
export function allCriteria() {
  const out = {};
  for (const r of ictRules()) {
    const [crit, label, kind] = [r[3], r[4], r[5]];
    if (kind !== "unpublished" && !["ielts", "muet", "toefl", "pte"].includes(crit) && !Object.hasOwn(out, crit)) out[crit] = label;
  }
  return out;
}

function steps(p) {
  const out = [];
  for (const [path, portal, timing, idcard] of [
    ["malaysian", "http://my2.utar.my/admission/login.jsp",
     "There is no application fee (waived until further notice) and no formal closing date, but apply at least 2 to 3 months before the intake starts.",
     "MyKad"],
    ["international", "http://my2.utar.my/iadmission/login.jsp",
     "There is no application fee (waived until further notice). Apply at least 12 weeks before the intake starts so there is time for your student pass; applications sent less than 4 weeks before may be deferred to the next intake.",
     "passport"]]) {
    const who = path === "malaysian" ? "Malaysian" : "International";
    out.push(
      [path, "online", p, 1, "Check that you meet the minimum entry requirements for your programme (ask me: \"Can I qualify?\").", 0, ENTRY],
      [path, "online", p, 2, `Register an account and fill in the online application form for Foundation & Undergraduate (${who} students): ${portal}`, 1, APPLY],
      [path, "online", p, 3, "Upload the supporting documents listed in the Application Checklist (maximum 5 MB each; DOC, JPEG or PDF). If uploading fails, email them to admission@utar.edu.my.", 0, CHECKLIST],
      [path, "online", p, 4, timing, 0, path === "malaysian" ? FAQ : APPLY],
      [path, "online", p, 5, "Check the outcome within 7 working days on the Admission Status Enquiry page (http://www2.utar.edu.my/admStatus/login.jsp). You are also told by email and SMS/WhatsApp.", 0, APPLY],
      [path, "online", p, 6, "If you get an offer, accept it by paying the fees on your Student Bill on or before the due date. Your student ID is generated after payment (3 working days by JomPay or Public Bank).", 0, ACCEPT],
      [path, "online", p, 7, `Attend the freshmen orientation and bring your Health Examination Report and the originals and photocopies of your educational certificates and ${idcard}.`, 0, ACCEPT]);
  }
  return out;
}

export async function run() {
  await db.dropAll();
  await db.initSchema();
  for (const p of PROGRAMMES) await db.execute("INSERT INTO programme VALUES (?,?,?,?)", p);
  for (const q of QUALIFICATIONS) await db.execute("INSERT INTO qualification VALUES (?,?)", q);

  await db.executeMany("INSERT INTO requirement (programme_id,qualification_id,citizenship,criterion,label,kind,min_value,value_list,grp," +
    "note,fail_note,conditional,effective_from,effective_to,verify,source_url,last_checked) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", ictRules());

  // step 2: which portal is for Malaysian / international students was inferred from icon order -> verify
  await db.executeMany("INSERT INTO application_step (pathway,channel,programme_id,step_no,description,verify,source_url,last_checked) VALUES (?,?,?,?,?,?,?,?)",
    PROGRAMMES.flatMap(([p]) => steps(p).map(s => [...s, LAST_CHECKED])));

  const noDeadline = "UTAR has no formal closing date. Apply at least 2 to 3 months before the intake starts " +
    "(international students: at least 12 weeks; less than 4 weeks before may be deferred to the next intake).";
  const jan = ["January 2027 intake", "2027-01-25"], jun = ["June 2027 intake", "2027-06-09"];
  const dates = [];
  for (const [p] of PROGRAMMES) {
    if (p === "D_MBBS") {
      dates.push([p, "Application closing date", "deadline", null, null,
                  "Application deadline: to be confirmed (Intake & Academic Calendar).", 0, INTAKE, LAST_CHECKED]);
      dates.push([p, "MBBS 2027 intake (tentative)", "commencement", null, "2027-11-08",
                  "The MBBS entry requirements call this the October intake; confirm the date with the admissions office.",
                  1, INTAKE, LAST_CHECKED]);
      continue;
    }
    dates.push([p, "Application closing date", "deadline", null, null, noDeadline, 0, FAQ, LAST_CHECKED]);
    const october = ["October 2027 intake", p.startsWith("F_") ? "2027-10-11" : "2027-10-18"];   // Foundation starts a week earlier
    const intakes = { D_NURSING: [jun, october], D_GAMEDEV: [jan, jun] }[p] || [jan, jun, october];
    for (const [label, d] of intakes) dates.push([p, label, "commencement", null, d, null, 0, INTAKE, LAST_CHECKED]);
  }
  await db.executeMany("INSERT INTO key_date (programme_id,label,kind,open_date,close_date,note,verify,source_url,last_checked) VALUES (?,?,?,?,?,?,?,?,?)", dates);

  const docs = [["Copy of MyKad (front and back)", "citizenship", "malaysian", CHECKLIST],
                ["Copy of passport (all pages, including the cover)", "citizenship", "international", CHECKLIST],
                ["Copy of SPM / IGCSE / O-Level / Grade 10 / equivalent results", "base", null, CHECKLIST]];
  for (const q of ["STPM", "ALEVEL", "UEC"])
    docs.push(["Copy of STPM / A-Level / UEC / SAM / CPU / Grade 12 / equivalent results", "qualification", q, CHECKLIST]);
  docs.push(["Copy of MUET / IELTS / TOEFL / Cambridge English / equivalent results (if you have one)", "base", null, CHECKLIST]);
  for (const q of ["FOUNDATION", "DIPLOMA_COMP", "DIPLOMA_OTHER"])
    docs.push(["Copy of official academic transcript", "qualification", q, CHECKLIST],
              ["Copy of certificate of award / completion letter", "qualification", q, CHECKLIST]);
  for (const q of ["DIPLOMA_COMP", "DIPLOMA_OTHER"]) docs.push(["Programme syllabi (Diploma level and above)", "qualification", q, CHECKLIST]);
  docs.push(["At registration: Health Examination Report (form FM-DACE-014; MBBS and Nursing: FM-DACE-016)", "base", null, ACCEPT],
            ["At registration: originals and photocopies of your educational certificates", "base", null, ACCEPT],
            ["At registration: original MyKad and a photocopy", "citizenship", "malaysian", ACCEPT],
            ["At registration: original passport and a photocopy", "citizenship", "international", ACCEPT]);
  await db.executeMany("INSERT INTO document (name,programme_id,scope_type,scope_value,verify,source_url,last_checked) VALUES (?,?,?,?,?,?,?)",
    docs.map(([name, scope, value, src]) => [name, null, scope, value, 0, src, LAST_CHECKED]));
}


export {steps,QUALIFICATIONS};
export function demoDocuments(){
  const docs = [["Copy of MyKad (front and back)", "citizenship", "malaysian", CHECKLIST],
                ["Copy of passport (all pages, including the cover)", "citizenship", "international", CHECKLIST],
                ["Copy of SPM / IGCSE / O-Level / Grade 10 / equivalent results", "base", null, CHECKLIST]];
  for (const q of ["STPM", "ALEVEL", "UEC"])
    docs.push(["Copy of STPM / A-Level / UEC / SAM / CPU / Grade 12 / equivalent results", "qualification", q, CHECKLIST]);
  docs.push(["Copy of MUET / IELTS / TOEFL / Cambridge English / equivalent results (if you have one)", "base", null, CHECKLIST]);
  for (const q of ["FOUNDATION", "DIPLOMA_COMP", "DIPLOMA_OTHER"])
    docs.push(["Copy of official academic transcript", "qualification", q, CHECKLIST],
              ["Copy of certificate of award / completion letter", "qualification", q, CHECKLIST]);
  for (const q of ["DIPLOMA_COMP", "DIPLOMA_OTHER"]) docs.push(["Programme syllabi (Diploma level and above)", "qualification", q, CHECKLIST]);
  docs.push(["At registration: Health Examination Report (form FM-DACE-014; MBBS and Nursing: FM-DACE-016)", "base", null, ACCEPT],
            ["At registration: originals and photocopies of your educational certificates", "base", null, ACCEPT],
            ["At registration: original MyKad and a photocopy", "citizenship", "malaysian", ACCEPT],
            ["At registration: original passport and a photocopy", "citizenship", "international", ACCEPT]);

return docs; }
