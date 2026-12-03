<<<<<<< HEAD
# Module 2: Admission Requirements & Application Procedure (UTAR)

## How the parts follow the planned tools (Assignment 1, section 6.0) and blocks (Assignment 2, Figure 2.1)
| Block | Tool | Files |
|---|---|---|
| 1 Chat interface | HTML, CSS, JavaScript, Bootstrap | `static/index.html`, `static/chat.js`, `static/style.css`; staff page `static/admin.html` |
| 2 Language understanding | Rasa NLU (DIET) + shared helpers | `rasa/data/nlu.yml`, `rasa/config.yml`, `language.js` (synonyms, spelling slips) |
| 3 Dialogue manager | Rasa forms (Node.js stand-in when Rasa is off) | `questions.js`, `rasa/domain.yml` (generated), `rasa/data/rules.yml`, `rasa/actions/actions.js`, `chat()` in `app.js` |
| 4 Rule engine | Node.js (Express) | `engine.js`, REST API `/api/rules/...` in `app.js` |
| 5 Rule base | MySQL (SQLite for quick tests) | `schema.sql`, `seed.js`, `db.js` |
| 6 Response builder | Node.js | `responses.js` |

## Data: official UTAR sources (all read on 26 Nov 2026)
| Records | Source |
|---|---|
| Entry requirements, ICT degrees (Computer Science, Software Engineering, Information Systems, Information Technology) | [MER-B-InCoTe.pdf](https://admission.utar.edu.my/documents/MER-B-InCoTe.pdf) (DACE/MER&LR-Jan2027) |
| Entry requirements, Foundation in Science (Streams P, S) and Foundation in Arts (Streams X, Y) | [MER-F-PQ.pdf](https://admission.utar.edu.my/documents/MER-F-PQ.pdf), [MER-F-S.pdf](https://admission.utar.edu.my/documents/MER-F-S.pdf), [MER-F-XVW.pdf](https://admission.utar.edu.my/documents/MER-F-XVW.pdf), [MER-F-Y.pdf](https://admission.utar.edu.my/documents/MER-F-Y.pdf) (DACE/MER&LR-Jan2027) |
| English requirements | footnotes of the MER PDFs, [Entry Requirements page](https://admission.utar.edu.my/Entry-Qualifications-and-English-Language-Requirements.php) |
| Application steps | [Apply Now](https://admission.utar.edu.my/Apply_Now.php), [FAQ](https://admission.utar.edu.my/FAQs.php), [Acceptance & Registration](https://admission.utar.edu.my/Acceptance-and-Registration.php) |
| Documents | [Application Checklist](https://admission.utar.edu.my/documents/Application-Checklist.pdf), Acceptance & Registration |
| Intake dates | [Intake & Academic Calendar](https://admission.utar.edu.my/intake-and-Academic-Calendar.php) |

Note: the MER links on the UTAR pages point to `admission.utar.edu.my/<file>.pdf`, which returns 404; the files are
served from `admission.utar.edu.my/documents/<file>.pdf`.

Covered:
- Direct entry to every undergraduate degree in the 10 MER PDFs (`MER-B-*.pdf`: ICT, Engineering/Technology/Physics,
  Architecture/Surveying/Construction, Actuarial/Maths, Medicine & Health, Agriculture/Food/Bio Science,
  Education/Psychology/Humanities, Communication/Creative Technology, Business, Accounting/Economics/Finance) for
  Malaysian and international applicants with STPM, A-Level, UEC, Foundation/Matriculation and Diploma, grouped into
  programmes with identical rules (`D_*` in `seed.js`, plus `UTAR_CS`, `UTAR_IS_IT`). Each programme carries its own
  English rule (CEFR High B1 / Low B2 / C1, MBBS and Nursing Board levels).
- Entry to Foundation (SPM, UEC, O-Level) for every degree listed in the four stream PDFs, as 18 tracks
  (`F_*` in `seed.js`, e.g. `F_ACCOUNTING`, `F_NURSING`, `F_MBBS`). A degree reachable through two streams (e.g.
  Computer Science via Science P or Arts Y) is one track whose rules are alternatives; the answer names the route.
- An SPM / O-Level holder asking about an ICT degree is moved to its Foundation track automatically.

Not covered (safe fallback, refer to the office): STAM, SAM, CPU, IB, TVET diplomas (DKM/DVM/DLKM), Gaokao, other
foreign pre-university qualifications listed for MBBS, and the "other equivalent qualifications" lines of the PDFs.

Rule criteria that have no hand-written question in `questions.js` are asked using the rule's own wording
("Do you have …?"); `rasa/make_domain.js` generates the same questions for Rasa from `seed.js`.

## What each innovation looks like in the build
| Innovation (Assignment 2, 1.2) | Where to see it |
|---|---|
| 1 Qualification-based eligibility guide | Rules per programme × qualification × citizenship. The dialogue asks only the questions the rules need, and stops asking about alternatives once one is met. Citizenship, programme and qualification are **remembered** for follow-up questions (bar above the chat). Changing programme or qualification clears the old answers. |
| 2 Step-by-step application guide | Steps card shows one step at a time ("Next step"), separate for Malaysian and international applicants. |
| 3 Important dates with countdown | Intake start dates with days to go (computed in the browser), and UTAR's "no formal closing date" advice. |
| 4 Personalised document checklist | Checklist card with tick boxes (kept in the browser), progress bar, **Print** and **Save as text**. |
| 5 Source-backed answers with a safe fallback | Every card has a source footer with "last checked" and a *verify* badge. No rule → referral to the UTAR admissions office, and the question is logged for staff (`/admin`). |

Rule features used for UTAR (conclusion point 2): alternatives ("Science stream maths+science OR SPM Add Maths OR
SPM Maths+Science"), notes on the path taken (must take the Mathematics Enhancement Course), conditional offers
(Intensive English Programme, English Enhancement Programme, Diploma CGPA in the internal-evaluation band), and
`effective_from`/`effective_to` (point 4).

## Run (Node.js 22.13 or newer; SQLite is built into Node, nothing else to install)
    npm install                          # Express (web server) and mysql2 (only used when DB_HOST is set)
    npm run seed                         # loads the UTAR rule base (drops and recreates the tables)
    npm start                            # chat at http://localhost:5000, staff page at http://localhost:5000/admin
    npm test                             # black-box tests TC1-TC11 (Assignment 2, Table 4.1) + X1-X10 + F1-F9 + D1-D8
    npm run eval                         # intent accuracy of the stand-in classifier on the Rasa training sentences

`npm start` also creates and seeds the database on first run, so `npm run seed` is only needed to reset it.

Environment variables: `PROTO_LEVEL` (1-5, default 5), `DB_HOST`/`DB_USER`/`DB_PASSWORD`/`DB_NAME` (use MySQL),
`DB_FILE` (SQLite file, default `module2.db`), `ADMIN_TOKEN` (if set, the staff page asks for it), `PORT`.
On Windows PowerShell set them like `$env:PROTO_LEVEL = "3"; npm start`.

With Rasa (only for the combined main chatbot; Rasa itself is a separate install and Rasa 2.8 needs Python 3.8):
    npm run domain                       # regenerate rasa/domain.yml after editing questions.js or seed.js
    npm run actions                      # Node.js action server on :5055 (replaces rasa-sdk); calls the rule API on :5000
    cd rasa; rasa train
    rasa run --enable-api --cors "*"     # the chat page then shows "Rasa" in the corner (set USE_RASA in static/chat.js)
    rasa test nlu --nlu data/nlu.yml --percentage 20     # intent accuracy for Table 4.2 (target >= 90%)

If Rasa is not running, the chat page uses the Node.js stand-in dialogue and shows "Online".
The `rasa/` files have NOT been trained or run yet. Train and test them before the demo.

## Prototype stages (PROTO_LEVEL)
| Level | Participation demo | What you show |
|---|---|---|
| 1 | Prototype 1: interface design and basic interaction | Chat page, buttons, messages; canned replies |
| 2 | Prototype 2: data entry, file handling, basic functionality | `/api/data` lists the stored records loaded by `seed.js` |
| 3 | Prototype 3: partial functionality | How to apply (steps) and important dates (countdown) |
| 4 | Prototype 4: full functionality | Eligibility check with slot filling, document checklist |
| 5 | Prototype 5: evidence of innovation | Sources on every answer, context memory, conditional offers, fallback that logs questions, staff page |

## Demo script (about 5 minutes)
1. "Can I qualify for Computer Science? I am Malaysian with STPM" → Yes → Yes → Yes → **Meets** card with the MER PDF as source.
2. "What is the deadline?" → answered without asking again (context memory, TC6): no formal closing date + intake start countdown.
3. Start over → "Can I qualify for computer science? malaysian stpm" → Yes → No → No → Yes (SPM Maths + Science) → Yes → **Meets, but must take the MEC** (TC3).
4. "how do I apply?" → steps one at a time.
5. "Which documents do I need?" → tick two items, Print.
6. "What is the best pizza near campus?" → polite referral; open `/admin` to show it was logged, press Resolved.

## Data notes
- `LAST_CHECKED` in `seed.js` is the date the records were compared with the UTAR pages. Update it (or use
  **Checked** on the staff page) whenever you re-check a page.
- Step 2 (which portal link is for Malaysian vs international students) is marked *verify*: the Apply Now page shows
  the portals as icons, and the mapping was taken from their order and URLs (`admission` vs `iadmission`).
- UTAR states no application closing date; the dates answer says so and shows the intake start dates instead.
=======
# UTAR-Admission-Inquiry-System
UCCA2513 Mini Project — Integrated web-based admission inquiry system with five functional modules and a unified conversational web page.
>>>>>>> 7bd28a91c5c53103ac31f518dc55a2210170b146
