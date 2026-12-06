# Module 3 REST API

## Session-only study budget planning

`POST /api/module3/reference/programme-budget` retains the undergraduate/foundation contract. `POST /api/module3/reference/postgraduate-budget` adds qualified postgraduate total-budget scenarios, version `postgraduate-total-budget-v1`. Both require explicit `mode: "academic_reference"`, exact `offeringId`, `studentCategory`, optional supported `studyMode`, integer `planningMonths` (1–240), and decimal-string `monthlyLivingExpenses`, `additionalExpenses`, `personalBudget`, `hypotheticalScholarship`, `hypotheticalLoan`. No fee override, inferred zero, query parameters or extra assumptions are accepted. Invalid input returns 400; missing/held references return structured unavailable with null totals; unexpected internal failures return sanitized 500.

Available responses use `academic_budget_planning`, exact two-decimal monetary strings, one-decimal backend coverage, a capped presentation bar and separate shortfall/surplus. Hypothetical scholarship reduces cost up to the indicative programme fee; loans add funding. Official calculations, eligibility determination and detailed simulation authorization remain disabled. The frontend requires a complete review and explicit confirmation before POST; edits invalidate it. Personal assumptions and budget cards are not saved in passive history.

Postgraduate `financialStructure` distinguishes `coursework`, `mixed_mode`, `research_masters`, `doctoral` and labels `programme_total_budget` versus `research_total_budget`. Published duration is source-linked reference text. Annual/semester/milestone schedules, extension, thesis/examination, additional international charges, deposits and tax amounts are null, never zero. Planning months apply only to assumed living expenses. No total is apportioned into purported university instalments.

`GET /api/module3/reference/planning-capabilities?mode=academic_reference[&offeringId=...]` returns 138 unique offering assessments or the selected offering, category/mode-specific qualified total-budget availability, held-scope reasons, route structures and the existing registry's detailed-simulation flag. It is separate from immutable research metadata. Unknown IDs return no offerings; official/simulation mode and unsupported query fields are rejected. All responses are `no-store`. Neither endpoint grants simulation consent or activates models.

## Financial planning response additions

Existing estimate requests and endpoints are unchanged. Simulation estimates add `financialIdentity` (programme, campus, category, scope/period and model version) and `timeline`. A timeline is available only for full-programme scope; its exact period amounts aggregate the same charge lines and scholarship allocations. It is explicitly not an official payment schedule. Unresolved award reductions, net liability and cash remain null in every period.

Integrated results add `scholarships.comparisonScenarios`: the no-award baseline, single fictional awards and explicitly authorized fixture combinations. Amounts reuse the existing allocator; eligibility and benefit calculability are separate statuses. Original `comparisons` and selected award fields remain compatible. Providers add consent-gated comparison/award selection actions; displayed/restored financial cards never grant consent or restore executable controls. No official rules, publication state or model assumptions were changed.

## Current academic reference and conversation contract

Existing endpoints retain their official/simulation semantics. Use the credential-free academic launcher in README.md for the portable demonstration. Database operations require separate authorization.

Run `node scripts/serve-academic.js --port 3122` and open `/module3/fees?reference=academic`. This credential-free loopback runtime does not open MySQL. Six GET reference resources under `/api/module3/reference/` are `programmes`, `programme-fees`, `fee-groups`, `scholarships`, `financial-assistance` and `curriculum-summaries`. They require `mode=academic_reference` and accept the existing information selectors plus the academic offering selectors documented below. Grouped fee references remain unavailable; unsupported exact intakes return unavailable. The official routes never fall back to this projection.

Available responses have `schemaVersion:1`, `classification:academic_reference_information`, typed `records` with public data, reference scope, source URLs/capture dates and limitations, and `independentHumanApproval:false`. No database publication is asserted. Funding records have no established programme/category eligibility filtering. An available response means retrievable information, not an open application or an eligible applicant. Current-opportunity ranking, safe presentation consolidation and claim-specific sources are the reference dialogue/UI layer; the 665-record projection preserves all 162 baseline fee records and 180 funding records.

The provider keeps `start/sendText/act/reset/cancel/snapshot`. Optional additive `recordPresented(response, claimIds)` reports the identities actually displayed; old providers may omit it. Academic messages may include `presentationId`, `selection` and `focus` for presentation, never permission or calculation. Reference quick replies use `referenceTopic`, `referenceScheme` and `referenceProgramme`; they cannot grant simulation consent. Named inquiries preserve source-backed scheme context, and no statistical or entity match grants an award.

Source replies cite displayed claims by default. Show more updates those identities. Sources deduplicate exact/equivalent URL plus captured-content hash; different documents on the same domain remain separate. Capture/check dates never become a factual human review date.

Academic reference retrieval does not approve or publish private observations. Genuine independent review, source approval, applicability and freshness remain required for official publication. No historical correction or deployment permission is granted by these API documents.

## Portable runtime and future integration

The canonical implementation is backend/ (Express and finance), frontend/assets/ (page tools, API adapter and renderers), frontend/chatbot/ (providers and window UI), nlp/ (frozen classifier/corpus/model), and tests/. config/frontend-assets.js maps these files to stable /module3/assets/ URLs. Legacy src/, public/module3/ and test/ trees are not delivered as duplicate implementations.

The academic launcher serves http://127.0.0.1:3122/module3/fees?reference=academic on loopback, without a database or private configuration. Choose another available port if needed. Removing the reference query selects the separate guarded official retrieval path. The general backend/server.js entry supports separately configured runtimes; it is not required for the database-free demo. npm.cmd run api:smoke starts and closes its own temporary listener.

createAdmissionProvider({api}) exposes start(), sendText(text), act(action), cancel(), reset(), snapshot() and optional recordPresented(). It owns each conversation's active scope, personal assumptions, revision-bound confirmation, offer-bound simulation consent and cancellation. The financial API adapter requires academic-reference mode for budgets and explicit client consent for simulation. The stateless HTTP calculators validate mode, scope, registry and inputs; they do not store or attest human consent.

Future Module 1 integration is not implemented. Agree global routing/delegation, one financial-state owner per conversation, multi-turn clarification, typed message rendering, error/cancellation handling, source classification, same-origin/base-URL deployment and privacy/reset lifecycles with its developer. Existing envelope tests exercise a feasibility fixture only and do not establish Module 1's current contract. Do not serialize provider state, restore executable historical actions, infer consent from history, or equate a synthetic award with genuine eligibility.

### Checks that remain local

`admin:db:test`, `db:test`, `db:import:test` and `db:provenance:test` require the
dedicated MySQL environment. `data:check`, `data:test`, batch verification and
`finance:model:check` require the preserved evidence baseline. Run
`finance:model:portable:check` locally to compare the portable model against its
full-provenance source. The portable model keeps the calculations, assumptions,
observation IDs and public source references. Retained documents, original model
paths and private form hashes stay local.

Use `mode=simulation` or `mode=official` in GET queries and `mode` in POST JSON.
`/health` needs no mode. The original simulation routes serve programme `utar-ise-kampar`; the five informational discovery routes support broader controlled identities.
Omitting `programmeId` selects that programme. Use `Malaysian` or `international`
for `studentCategory`. Simulation requires an explicit selection from the caller.

| Method | Route under `/api/module3` | Contract |
|---|---|---|
| GET | `/health` | Express liveness, with the original `status: foundation` response. |
| GET | `/programmes` | Programme identity, student categories and academic source links. |
| GET | `/courses` | Course codes, credits, observed timetable mentions and modelled placements. Optional `term` and `group` filters. |
| GET | `/study-plan` | Representative pathway, elective options and unassigned credits. Optional `term`. Override choices with comma-separated `general`, `option1`, or `option2` query values. |
| GET | `/model` | Version, assumptions, indicative references and modelled pricing. Optional `studentCategory`. |
| POST | `/estimate` | Itemized fees for `courses`, `trimester`, or `programme`. |
| GET | `/scholarships` | Fictional simulation catalogue. Optional `studentCategory`. |
| POST | `/scholarships/match` | Condition and tier evaluation using optional `studentCategory` and `facts`. |
| GET | `/financial-assistance` | Currently unavailable pending publication. Optional `studentCategory`. |
| GET | `/programme-information` | Official indicative information contract. Requires `mode=official` and `studentCategory`. Currently unavailable. |

Catalogue routes expose the simulation assets only in simulation mode. Unknown or
unpublished official information returns HTTP 200 with `status: unavailable`, a
machine-readable `reason` and `information: null`. Clients can explain the gap
and allow the user to make a new explicit simulation request.

## Local administration API

The base path is `/api/module3/admin`. Development login requires a separate
one-time setup approval. After approval, run `npm.cmd run admin:setup` in a
private interactive Windows terminal. The terminal prompts for the passphrase
without echoing it. The command checks the existing Windows-to-curator binding
and stores a salted scrypt verifier under the Git-ignored, restricted
`database/local` directory. Restart the loopback server to enable login.

`POST /login` accepts only `{ "password": "<local passphrase>" }`. Send the
returned token in the `Authorization: Bearer <token>` header. Keep it in memory.
The session expires after 30 minutes. Logout, a new login or a server restart
invalidates the previous session. Roles come from the server-side identity.

| Method | Route | Purpose |
|---|---|---|
| POST | `/login`, `/logout` | Start or invalidate a local session |
| GET | `/me`, `/dashboard` | Authenticated identity and repository totals |
| GET | `/sources`, `/sources/:id` | Source catalogue and separate capture, review and publication timestamps |
| GET | `/sources/:id/history` | Checks, snapshots or reviews through `kind` |
| POST | `/sources/:id/verify` | Curator-only manual check of a registered source. Send an empty JSON object. Development returns a preview without writing rows. |
| GET | `/observations`, `/observations/:id` | Private observation summaries and details |
| GET | `/observations/:id/versions`, `/observations/:id/evidence`, `/observations/:id/readiness` | Version history, evidence summaries and integrity assessment |
| GET | `/audit` | Existing lifecycle, review and administrative event summaries |
| POST | `/governance/versions/:id/:action`, `/governance/snapshots/:id/review` | Role-gated operations for isolated test harnesses. Development keeps these operations disabled. |

Paginated routes accept `limit` (1–50, default 20) and `offset` and return
`nextOffset` when another page exists. Sources accept `q` and `reviewStatus`.
Observations accept `q`, `sourceId`, `sourceStatus` and `category`. Categories
are `academic`, `financial`, `awards` and `financial_assistance`.

Complete evidence establishes integrity. Private observations still require a
governed representation and independent review. The existing student views
cover executable fee schedules, scholarship rules and stacking. Indicative
totals and financing guidance need a versioned informational record, verified
public citations, explicit applicability and a governed student view before
they can appear as published information.

## Estimate request

```json
{
  "mode": "simulation",
  "studentCategory": "Malaysian",
  "scope": "courses",
  "courseCodes": ["UCCA3053"]
}
```

`courses` requires an array of distinct course codes. `trimester` requires `term`
from 1 to 9. `programme` covers all nine periods. `trimester` and `programme`
accept an `electives` object with arrays keyed by `general`, `option1` and
`option2`. Use `/study-plan` to discover the choices and default selections.

Optional estimate inputs are `includePeriodCharges`, `includeDeposit`,
`includeTax`, `transfers`, `exemptions` and `scholarships`. Calendar charges and
deposits require a `term` for a custom course selection. The optional modelled
tax is available for international scenarios. A transfer is
`{"courseCode":"UCCD1004","approved":true,"approvedCredits":2}`.
An exemption is `{"courseCode":"UCCD2303","replacementCode":"UCCD2323","approved":true}`.
Here `approved` describes the hypothetical scenario. Award and fee rules come
from the server. `scholarships` accepts `facts` and optional `awardIds`.

For matching and estimate scenarios, `facts` accepts `programmeId`,
`studentCategory`, `qualification`, `gradeACount`, `cgpa`, `intakeId`, `admitted`
and `applicationDate`. Use an exact decimal string for CGPA and `YYYY-MM-DD` for
dates. Omitted or null facts remain unknown. The fictional fixtures use
`simulation-cohort` as the intake identifier.

Response money uses decimal strings in `MYR`. `totals` shows liability and
cash required before scholarship deductions. `scholarships` contains the
outcome and post-award totals when a benefit is calculable. Display a null
post-award total as unavailable. Use `classification`, `modelVersion`,
`limitations` and `referenceSources` when presenting the result.

## Transport

POST bodies require uncompressed UTF-8 `application/json` and are limited to
16 KiB. Errors use `{"error":{"code":"…","message":"…"}}`. Invalid input
returns 400, unknown resources 404, excess size 413, unsupported media 415, and
unexpected failures 500. A result with missing information is a 200 response.
The local server grants no cross-origin browser access. A browser client can
use a same-origin proxy. Rasa and the team service can call the API server-side
from the same machine during local development.


## Official informational integration (M3-5A-3)

The original ten routes and all simulation contracts remain unchanged. Additive GET resources under `/api/module3/information/` are `programmes`, `programme-fees`, `fee-groups`, `scholarships`, and `financial-assistance`. Every request requires `mode=official`; optional filters are `programmeId`, `studentCategory` (Malaysian/international), `studyVariant`, `intakeId`, and `search` (100 characters maximum). IDs are controlled identifiers, not free-text programme names.

Available responses use `schemaVersion: 1`, `classification: published_official_information`, and `records`. Each record carries its version ID, typed data, exact scope, limitations, publication/review status and public source dates. Unknown intake remains `intakeStatus: unknown` and cannot match a requested genuine intake. Grouped ranges never imply individual prices. Closed awards remain identifiable informational records; unknown benefits remain null. No informational record authorizes fee calculation, eligibility matching, award reduction, or loan discounts. Missing migrations, readers, approvals, scope, freshness or records return `status: unavailable`, `information: null`, and `records: []`.

Migration `006_official_information.sql` is source only. It adds versioned informational records/scopes/evidence with independent review, immutable history, atomic publication and public read views, reusing existing administrators, sources, factual reviews and freshness policy. Database execution, narrowly scoped grants, actual imports, human reviews and publication require separate authorization. Curators must never receive direct state, review, publication-pointer or history DML privileges. Runtime readers need SELECT only on the two new `v_student_information*` views. There is no candidate-file fallback or public preview switch.

Engineering validation: `npm run test:portable`. The optional explicit browser entry `node tests/serve-information-fixtures.js` starts a loopback-only, in-memory, fictional demonstration. It imports neither database runtime nor private evidence. Its API and UI identify `engineering_test_fixture`; production database readers do not enable that classification. No test publication mechanism targets a database. These tests do not establish Assignment 2 P01/P02 expected-success compliance or actual publication. The submitted Rasa commitment remains subject to academic acceptance of the Option E deviation below.

### Standalone native JavaScript NLP prototype (Option E)

The Module 3 admission provider now combines a locally trained classifier with deterministic entities, context and consent. This is a standalone alternative to the Assignment 2 Rasa implementation, requiring academic acceptance; it does not impose the team's shared NLP architecture. Python/Rasa/scikit-learn/Miniforge work is deferred. The original deterministic provider remains available and an external provider can still be injected into `initChatbot`. No package dependency, external inference service or API key was added.

`npm run nlp:train` writes the compact static model; `npm run nlp:check` checks exact reproduction; `npm run nlp:evaluate` prints validation, held-out, per-intent, confusion-matrix, rejection and deterministic/hybrid comparison metrics. The synthetic English corpus contains 360 training, 84 validation and 120 held-out inquiries, plus 10 mixed-goal probes. It contains no personal conversations or financial answers. Question frames are manually separated; exact-duplicate, family and strong trigram-overlap guards supplement this separation. Independent human paraphrase review and user evaluation remain outstanding. Do not tune on the held-out examples; use a new untouched set after model changes.

Training fits only training vocabulary/IDF: `idf=log((N+1)/(df+1))+1`, `tf=1+log(count)`, followed by L2 normalization. Multinomial Naive Bayes sums normalized TF-IDF features by class with additive smoothing `alpha=0.5` and uniform class priors. Inference adds log priors and weighted log likelihoods; max-shifted softmax ranks intents. These scores are not calibrated probabilities of correctness. Validation selects minimum score, margin and known-feature coverage (currently 0.22, 0.02, 0.20). Empty/unseen inputs, domain guards and mixed-goal handling can reject a request; narrow deterministic anchors remain a fallback. A predicted label cannot grant simulation consent, decide an award, publish information or compute a financial amount. Those boundaries remain in the existing provider and Express services.

Frozen 120-example evaluation: model top-choice supported accuracy 95%, overall selective accuracy 85%, macro precision/recall/F1 0.924/0.845/0.871. Hybrid overall accuracy 85%, supported-intent accuracy 82%, macro F1 0.857; it rejected 20/20 out-of-scope examples and 10/10 mixed-goal probes. The deterministic interpreter alone scored 41.7% overall accuracy and 0.376 macro F1 on these same synthetic inquiries. The hybrid misses the preliminary 85% supported-intent target; scholarship discovery and overlapping award/fee wording remain limitations. These are engineering results, not production NLP or Assignment 2 human evaluation. Financial action correctness is tested separately by the portable suite; P01/P02 official expected-success cases remain blocked by missing approved applicable rules.

### Programme-model selection and capabilities (Phase 5 additive contract)

- `GET /api/module3/capabilities` takes no query parameters and returns `classification: programme_capabilities` with public programme/variant capability descriptors and name/code-only course identities. This is not financial mode selection or consent.
- Existing simulation discovery queries and POST estimate/matching bodies additionally accept `variantId` and `modelVersion`. ISE defaults remain compatible when omitted. Explicit disabled programme/variant or incompatible version requests fail; there is no fallback to ISE.
- Simulation discovery responses include `variantId`; `/model` adds `capabilities`, `programme`, `studyPeriods`, `categoriesSupported`, `applicability` and assumption provenance. Estimate financial identity includes `variantId`. Existing monetary fields, routes, algorithms and model version remain unchanged.
- Only `utar-ise-kampar / conventional / ig-hybrid-v1` simulates. CS and both SE variants remain informational references. Reference `studyVariant: full_time` and simulation `variantId: conventional` are distinct namespaces, not an implicit model conversion.
- Unknown model versions cannot reinterpret stored financial cards. History stores only existing allowlisted passive display trees and identity headings, never consent, live configuration or scholarship profile facts.

## University-wide academic offering selectors (Phase 6B.2)

The five reference routes additionally accept `programmeIdentityId`, `offeringId`, `campus` (`Kampar`/`Sungai Long`), `qualificationLevel` (`foundation`/`undergraduate`/`postgraduate`), `deliveryVariant` (`conventional`/`2u2i`/`work_based_learning`) and `studyMode` (`full_time`/`part_time`). All are exact filters combined with existing `programmeId`, `studentCategory`, `studyVariant`, `intakeId` and `search`; unsupported fields or invalid enum values return 400.

Programme discovery can return several choices; each record includes `academicOffering` metadata with its unique offering ID and display label. For fees, an explicit selector matching multiple offerings returns unavailable with `reason:ambiguous_academic_offering` and `offeringChoices`. Multiple study modes require an explicit selection (`reason:ambiguous_study_mode`). A new reference programme ID also uses offering-aware selection. Fee-linked modes do not establish admission availability.

Example: `GET /api/module3/reference/programmes?mode=academic_reference&qualificationLevel=postgraduate&campus=Kampar`. Select one returned offering ID, then query `programme-fees?mode=academic_reference&offeringId=ID&studentCategory=international&studyMode=full_time`.

All 79 legacy programme keys and qualified legacy `studyVariant` queries remain supported. The 2u2i offering reuses its existing SE quote records without assigning them to conventional SE. Four qualified non-WBL records remain available through legacy selectors and have no confirmed core offering link. Unspecified undergraduate fee modes are not inferred from programme descriptions.

Foundation conflicts, Environmental Technology international full-time conflict, and Sungai Long Data Science scope holds remain unavailable. An unavailable full-time quote never falls back to part-time. Exact unverified intake IDs remain unavailable; January 2027 fee applicability is not confirmed admission. `feeApplicability` reports unknown tax, deposit inclusion and decomposition as null. Group fees remain unavailable.

The two approved dataset JSON values are SHA-256 pinned after UTF-8 `JSON.stringify(value)` without a trailing newline; the closed academic metadata schema and foreign keys are validated separately. Updating these datasets requires a new reviewed contract and pins. Raw research bodies, partial course rows and historical structures are not loaded or served. Detailed curriculum rows are not served; the separate curriculum-summaries route below provides bounded evidence summaries. Official routes, synthetic models, capabilities and publication authority are unchanged; ISE remains the sole enabled simulation.

## Academic reference intelligence (Phase 6C)

`GET /api/module3/reference/curriculum-summaries?mode=academic_reference&offeringId=ID` returns a bounded, read-only curriculum evidence summary for an exact offering. Optional `studyMode` selects supported descriptive scope; no student category is needed. Ambiguous offerings, unconfirmed intakes and unsupported modes remain unavailable. Legacy `studyVariant` and search selectors are not curriculum scope mappings: use the exact offering ID. Subjects and course codes remain null because the portable datasets contain summaries, not subject rows. Qualification credit observations do not establish exact mode/cohort applicability. This resource is unavailable in official mode and cannot authorize calculations.

Unavailable academic responses add `unavailability.code/title/message` without changing legacy reason codes. Client comparisons resolve up to four offerings independently and calculate only qualified differences between retained totals using integer cents. Funding relevance is a conservative presentation classification from explicit retained wording; unknown scope, individual eligibility and current application availability are never inferred. General funding browsing remains separate. Reference intelligence does not grant calculation authority. The separate budget routes above provide qualified total-budget planning; no additional detailed simulation programme is enabled. The two accepted datasets and ISE financial implementation are unchanged.
