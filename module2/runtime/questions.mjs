/* The questions the guided dialogue can ask (one per slot). Shared by the stand-in dialogue (app.js), the Rasa
domain generator (rasa/make_domain.js) and the Rasa custom actions, so all ask exactly the same questions with the
same buttons.  kind: profile | yes_no | number | english_test | english_score | choice */
import { allCriteria } from "./seed.mjs";

export const B = (...pairs) => pairs.map(([title, payload]) => ({ title, payload }));

export const YES_NO = B(["Yes", "yes"], ["No", "no"]);

export const QUESTIONS = {
  // ---- profile (remembered across questions)
  citizenship: ["profile", "Are you a Malaysian citizen or an international student?",
    B(["Malaysian", "Malaysian"], ["International", "International"])],
  programme: ["profile", "Which programme? (You can also type a name, e.g. \"accounting\" or \"foundation for marketing\".)",
    B(["Computer Science / Software Engineering (degree)", "Computer Science"],
      ["Information Systems / IT (degree)", "Information Technology"],
      ["Foundation → Computing / IT / Maths", "Foundation for Computer Science"],
      ["Foundation → Engineering / Physics", "Foundation for Engineering"],
      ["Foundation → Accounting / Finance", "Foundation for Accounting"],
      ["Foundation → Business / Economics", "Foundation for Business"],
      ["Foundation → Communication / Media", "Foundation for Communication"],
      ["Foundation → Design / Early Childhood", "Foundation for Design"],
      ["Foundation → Psychology", "Foundation for Psychology"],
      ["Foundation → Life Sciences", "Foundation for Life Science"],
      ["Foundation → Medicine (MBBS)", "Foundation for Medicine"],
      ["Foundation → Nursing", "Foundation for Nursing"],
      ["Foundation → Architecture", "Foundation for Architecture"],
      ["Foundation → Quantity Surveying", "Foundation for Quantity Surveying"])],
  qualification: ["profile", "Which qualification do you have (or are taking)?",
    B(["STPM", "STPM"], ["A-Level", "A-Level"], ["UEC", "UEC"],
      ["Foundation / Matriculation", "Foundation"], ["Diploma in Computing", "Diploma in Computing"],
      ["Diploma (other field)", "Diploma other field"], ["SPM", "SPM"], ["O-Level / IGCSE", "O-Level"])],
  // ---- academic results
  stpm_c2: ["yes_no", "Do you have at least Grade C (GP 2.00) in 2 or more STPM subjects?", YES_NO],
  stpm_math_sci: ["yes_no", "Are you in the STPM Science stream with at least Grade C in 1 Mathematics subject AND 1 Science/ICT subject?", YES_NO],
  alevel_d2: ["yes_no", "Do you have at least Grade D in 2 or more A-Level subjects?", YES_NO],
  alevel_math_sci: ["yes_no", "Do you have at least Grade D in 1 Mathematics subject AND 1 Science/ICT subject at A-Level?", YES_NO],
  uec_b5: ["yes_no", "Do you have Grade B or better in 5 UEC subjects?", YES_NO],
  uec_math_sci: ["yes_no", "Do those 5 UEC subjects include 1 Mathematics subject AND 1 Science/ICT subject?", YES_NO],
  found_addmath_equiv: ["yes_no", "Did your Foundation/Matriculation include a Mathematics subject equivalent to SPM Additional Mathematics, and did you pass it?", YES_NO],
  foundation_cgpa: ["number", "What is your Foundation/Matriculation CGPA? (for example 3.20)", []],
  diploma_cgpa: ["number", "What is your Diploma CGPA? (for example 3.10)", []],
  stpm_cgpa: ["number", "What is your STPM CGPA? (for example 2.67)", []],
  spm_addmath: ["yes_no", "Do you have a credit in Additional Mathematics at SPM level (or equivalent)?", YES_NO],
  spm_math_sci: ["yes_no", "Do you have a credit in SPM Mathematics AND in one Science, Technology or Engineering subject?", YES_NO],
  spm_math_credit: ["yes_no", "Do you have a credit in Mathematics at SPM level (or equivalent)?", YES_NO],
  spm_math_pass: ["yes_no", "Do you have at least a pass in SPM Mathematics (or equivalent)?", YES_NO],
  // ---- Foundation entry (SPM / UEC / O-Level)
  spm_5credits: ["yes_no", "Do you have SPM with 5 credits, including Mathematics and 2 Science subjects?", YES_NO],
  spm_5cr_math: ["yes_no", "Do you have SPM with 5 credits, including Mathematics?", YES_NO],
  spm_5cr_sci: ["yes_no", "Do you have SPM with 5 credits, including 1 Science subject?", YES_NO],
  spm_5cr: ["yes_no", "Do you have at least 5 credits in SPM?", YES_NO],
  uec_b_math_2sci: ["yes_no", "Do you have UEC Grade B in 1 Mathematics subject and 2 Science subjects?", YES_NO],
  uec_b3_math: ["yes_no", "Do you have UEC Grade B in 3 subjects, including Mathematics?", YES_NO],
  uec_b3_sci: ["yes_no", "Do you have UEC Grade B in 3 subjects including 1 Science subject (or a credit in 1 SPM Science subject)?", YES_NO],
  uec_b3: ["yes_no", "Do you have UEC Grade B in at least 3 subjects?", YES_NO],
  olevel_c5: ["yes_no", "Do you have O-Level Grade C in 5 subjects, including Mathematics and 2 Science subjects?", YES_NO],
  olevel_c5_math: ["yes_no", "Do you have O-Level Grade C in 5 subjects, including Mathematics?", YES_NO],
  olevel_c5_sci: ["yes_no", "Do you have O-Level Grade C in 5 subjects including 1 Science subject (or a credit in 1 SPM Science subject)?", YES_NO],
  olevel_c5_any: ["yes_no", "Do you have O-Level Grade C in at least 5 subjects?", YES_NO],
  mbbs_grade_b: ["yes_no", "Do you have Grade B in Biology, Chemistry, Physics, Mathematics (or Additional Mathematics) and English?", YES_NO],
  spm_science_credit: ["yes_no", "Do you have a credit in at least 1 Science subject (SPM, or Grade B in UEC / Grade C in O-Level)?", YES_NO],
  spm_bm_credit: ["yes_no", "Do you have a credit in SPM Bahasa Melayu (or Grade C in O-Level Malay First Language)?", YES_NO],
  spm_bm_or_bi_credit: ["yes_no", "Do you have a credit in Bahasa Melayu or English (SPM / O-Level, or Grade B in UEC Bahasa Malaysia or English)?", YES_NO],
  spm_art_credit: ["yes_no", "Do you have a credit in SPM Pendidikan Seni (or Art in O-Level / UEC)?", YES_NO],
  spm_chinese_credit: ["yes_no", "Do you have a credit in Chinese (SPM / O-Level / UEC), a pass in STPM Chinese, New HSK Level 5 (180+) or TOCFL Level 3?", YES_NO],
  spm_chinese_pass: ["yes_no", "Do you have at least a pass in SPM Chinese (or New HSK Level 4 / TOCFL Level 4)?", YES_NO],
  // ---- English
  english_medium: ["yes_no", "Was your qualification taught fully in English, or are you from a country where English is an official language?", YES_NO],
  spm_english_credit: ["yes_no", "Do you have a credit in SPM English (or Grade C in O-Level English / Grade B in UEC English)?", YES_NO],
  spm_english_pass: ["yes_no", "Do you have at least a pass in SPM English (or equivalent)?", YES_NO],
  eng_credit_found: ["yes_no", "Do you have a credit in SPM English (or equivalent, or a recognised English test result)?", YES_NO],
  english_test: ["english_test", "Which English test have you taken?",
    B(["IELTS", "IELTS"], ["MUET", "MUET"], ["TOEFL iBT", "TOEFL"], ["PTE Academic", "PTE"], ["None yet", "none"])],
  english_score: ["english_score", "What is your {test} score?", []],
};

// ---- choosing a programme in two steps: first a Foundation stream (SPM / O-Level / UEC) or a degree field
// (STPM, A-Level, UEC, Foundation, Diploma), then a programme inside it. The button payload is the programme code.
export const PROGRAMME_TITLES = {
  // degrees
  UTAR_CS: "Computer Science / Software Engineering", UTAR_IS_IT: "Information Systems / Information Technology",
  D_IT_CE: "IT (Computer Engineering)", D_GAMEDEV: "Game Development",
  D_ENG: "Engineering (Civil, Mechanical, Electrical, Chemical, ...)", D_ENGTECH: "Technology: Electronic Systems / Industrial Management",
  D_PHYSICS: "Physics", D_ACTUARIAL: "Actuarial Science / Applied or Financial Maths", D_STATS: "Statistical Computing & Decision Analytics",
  D_ACCOUNTING: "Accounting / Commerce (Accounting)", D_FINANCE: "Finance / FinTech", D_BANKING: "Banking & Finance / Risk Mgmt / Financial Economics",
  D_ECONOMICS: "Global Economics", D_BUSINESS: "Business Administration / Marketing / International Business", D_LOGISTICS_SHIP: "Logistics & International Shipping",
  D_MBBS: "Medicine (MBBS)", D_NURSING: "Nursing", D_BIOMED: "Biomedical Science", D_DIETETICS: "Dietetics", D_PHYSIO: "Physiotherapy",
  D_CHINESE_MED: "Chinese Medicine", D_OSH: "Occupational Safety & Health", D_LIFESCI: "Biochemistry / Chemistry / Agricultural / Food Science",
  D_BIOTECH: "Biotechnology", D_PLANTATION: "Plantation Technology", D_ARCH: "Architecture", D_QS: "Quantity Surveying",
  D_CONSTRUCTION: "Construction Management", D_BPM: "Building & Property Management", D_COMM: "Communication / Journalism / PR / Creative Media",
  D_JCM: "Journalism in Chinese Media", D_DESIGN: "Digital Animation / Game Design / Graphic Design", D_ECE: "Early Childhood Education",
  D_COUNSELLING: "Guidance & Counselling", D_PSYCH: "Psychology", D_TESL_ENG: "TESL / English Language", D_CHINESE: "Chinese Studies / Applied Chinese",
  // Foundation tracks (the degree reached after Foundation)
  F_MATH_ICT: "→ Computing, IT & Mathematics degrees", F_ENG_SCI: "→ Engineering & Physical Science degrees",
  F_LOGISTICS_SHIP: "→ Logistics & International Shipping", F_OSH: "→ Occupational Safety & Health", F_ARCH: "→ Architecture",
  F_QS: "→ Quantity Surveying", F_LIFE_SCI: "→ Life & Health Science degrees", F_COUNSELLING: "→ Guidance & Counselling",
  F_MBBS: "→ Medicine (MBBS)", F_NURSING: "→ Nursing", F_COMM: "→ Communication degrees", F_ARTS_DESIGN: "→ Design / Early Childhood Education",
  F_CHINESE: "→ Chinese Studies", F_ENGLISH: "→ English Language / TESL", F_JCM: "→ Journalism in Chinese Media",
  F_PSYCH: "→ Psychology", F_ACCOUNTING: "→ Accounting / Finance", F_BUSINESS: "→ Business / Economics / Marketing",
};
export const FIELDS = {   // code -> [button title, programmes]
  STREAM_P: ["Foundation in Science · Stream P (Physical Science)", ["F_MATH_ICT", "F_ENG_SCI", "F_ARCH", "F_QS", "F_OSH", "F_LOGISTICS_SHIP"]],
  STREAM_S: ["Foundation in Science · Stream S (Biological Science)", ["F_LIFE_SCI", "F_MBBS", "F_NURSING", "F_COUNSELLING"]],
  STREAM_X: ["Foundation in Arts · Stream X (Arts & Social Science)", ["F_COMM", "F_ARTS_DESIGN", "F_PSYCH", "F_ENGLISH", "F_CHINESE", "F_JCM", "F_ARCH", "F_COUNSELLING"]],
  STREAM_Y: ["Foundation in Arts · Stream Y (Management & Accountancy)", ["F_ACCOUNTING", "F_BUSINESS", "F_MATH_ICT", "F_QS", "F_NURSING", "F_OSH", "F_LOGISTICS_SHIP"]],
  AREA_ICT: ["Computing & IT", ["UTAR_CS", "UTAR_IS_IT", "D_IT_CE", "D_GAMEDEV"]],
  AREA_ENG: ["Engineering, Physics & Maths", ["D_ENG", "D_ENGTECH", "D_PHYSICS", "D_ACTUARIAL", "D_STATS"]],
  AREA_BUS: ["Accounting, Finance & Business", ["D_ACCOUNTING", "D_FINANCE", "D_BANKING", "D_ECONOMICS", "D_BUSINESS", "D_LOGISTICS_SHIP"]],
  AREA_HEALTH: ["Medicine & Health Sciences", ["D_MBBS", "D_NURSING", "D_BIOMED", "D_DIETETICS", "D_PHYSIO", "D_CHINESE_MED", "D_OSH"]],
  AREA_SCI: ["Life Sciences", ["D_LIFESCI", "D_BIOTECH", "D_PLANTATION"]],
  AREA_BUILT: ["Architecture & Built Environment", ["D_ARCH", "D_QS", "D_CONSTRUCTION", "D_BPM"]],
  AREA_ARTS: ["Communication, Design & Media", ["D_COMM", "D_JCM", "D_DESIGN"]],
  AREA_EDU: ["Education, Psychology & Languages", ["D_ECE", "D_COUNSELLING", "D_PSYCH", "D_TESL_ENG", "D_CHINESE"]],
};
export const STREAMS = Object.keys(FIELDS).filter(k => k.startsWith("STREAM_"));
export const AREAS = Object.keys(FIELDS).filter(k => k.startsWith("AREA_"));
QUESTIONS.field = ["choice", "What would you like to apply for?", []];   // buttons are built from the qualification

export const PROFILE = Object.keys(QUESTIONS).filter(k => QUESTIONS[k][0] === "profile");
export const ANSWERS = Object.keys(QUESTIONS).filter(k => QUESTIONS[k][0] !== "profile");

/** Rule criteria without a hand-written question are yes/no questions built from the rule label. */
export const kind = slot => (Object.hasOwn(QUESTIONS, slot) ? QUESTIONS[slot][0] : "yes_no");

export const askFromLabel = label => `Do you have ${label[0].toLowerCase() + label.slice(1)}?`;

/** Every non-profile slot: the hand-written questions plus every criterion in the rule base (seed.js). */
export const allAnswerSlots = () => [...new Set([...ANSWERS, ...Object.keys(allCriteria())])];

export const HINTS = { profile: "Please choose one of the options.", choice: "Please choose one of the options.", yes_no: "Please answer yes or no.",
  number: "Please type a CGPA between 0.00 and 4.00.", english_test: "Please pick IELTS, MUET, TOEFL or PTE, or 'None yet'.",
  english_score: "That score is not possible for this test." };
