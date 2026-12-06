# Module 3 — Tuition Fees & Scholarships

Standalone academic admission page and conversational financial assistant. HTML/CSS/JavaScript frontend, native JavaScript TF-IDF/Naive Bayes intent model and Express backend. Financial arithmetic remains in the existing backend. No additional framework or dependency is required.

## Start the accepted academic demonstration

Use Node.js 26.x (package engine `>=26 <27`) and the committed lockfile. From the repository root, install only the locked dependencies and start the credential-free demonstration:

```powershell
Set-Location module3
npm.cmd ci --ignore-scripts --no-audit --no-fund
node scripts/serve-academic.js --port 3122
# http://127.0.0.1:3122/module3/fees?reference=academic
```

Keep the process running. If 3122 is occupied by this same demonstration, open its URL; do not launch a second instance. Select another free --port only if needed. The academic launcher is loopback-only and does not open MySQL, load administrator credentials or require the original private Windows workspace. The page visibly selects academic references. Removing ?reference=academic selects the separate official-publication retrieval path, which safely remains unavailable without genuinely published records.

## Current financial decision support

ISE supports inline course/trimester/programme configuration, hypothetical transfers and replacements, and explicit fictional award selection. Compare scholarships includes a no-award baseline, individual awards and only the fixture-authorized combination. Automatic selection remains best single award only. Unknown reductions/net results remain unavailable.

Modelled costs by trimester aggregates one full-programme result and its actual award allocations. It is not an official payment schedule and supplies no invoice dates. A course or single-trimester scenario must be explicitly changed before a full-programme timeline is requested. Financial identity and model version remain visible on passive historical result cards. CS/SE support qualified academic references and programme budgets; their detailed simulation remains disabled.

Run `npm.cmd run test:portable` and `npm.cmd run finance:planning:test` for current regression coverage. The programme-model registry enforces ISE-only detailed simulation.

## Information and financial boundaries

Phase 7 adds session-only conversational study budgets and a purple adjustment dashboard. Start with “Can I afford Computer Science with RM80,000? I am Malaysian.” Supply duration and expenses, explicitly set unused assumptions to zero, then confirm the review. Changes require a fresh confirmation; cancellation and reload clear active assumptions. Budget cards and personal financial values are excluded from passive browser history. Backend exact-decimal results provide all financial totals and coverage.

Postgraduate planning distinguishes coursework, mixed mode, research master's and doctoral routes. Qualified indicative totals support total-budget scenarios with confirmed user expenses and hypothetical funding. Annual/semester/milestone schedules, extension, thesis/examination, deposits and additional international charges remain unknown. Planning duration affects living expenses only and never confirms candidature. Conflicting or insufficient fee scopes remain unavailable, including the retained Foundation conflicts, Sungai Long Data Science applicability and international full-time Environmental Technology conflict.

Detailed simulation remains ISE-only. Current CS evidence lacks an applicable complete coded/credited period plan; historical CS structures do not establish current applicability. Conventional SE has an indicative list, while 2u2i has conflicting structure provenance. The stronger foundation and taught-master's evidence leads also have unresolved course/cohort/period or fee gaps. No additional independently validated model is ready for activation. Pricing allocation, synthetic charges/deposits/tax, transfers and optional fictional awards require explicit modelling decisions; passing the structural validator would not establish factual evidence.

Run `npm.cmd run finance:budget:test` for budget extraction, exact arithmetic, API contracts, conversation isolation, privacy and postgraduate capability regressions. The retained read-only catalogue's historic `operationalPaths` describes its integration snapshot; current implemented planning availability is exposed separately by `/api/module3/reference/planning-capabilities?mode=academic_reference`.

The catalogue groups 138 offerings under 128 shared qualification identities and preserves 79 legacy programme defaults. Eight unconfirmed mentions remain outside runtime discovery. The compact read-only projection contains 138 programme offering records, 347 indicative fee records, 137 scholarship entries and 43 assistance entries (665 underlying records; 316 source references). Counts are entries, not distinct currently open awards. Scholarship and assistance versions 273/278 are held; grouped fee references 241/253 are not projected. Existing source URLs, actual capture/check dates, qualifications and availability categories are retained. Source captures are not live retrievals or independent human factual approval.

Academic reference responses use academic_reference_information. They are not UTAR quotations, endorsement or production publication. Intake applicability remains unconfirmed. The Computer Science fee row has unspecified study mode; its programme variants do not establish a full-time or part-time fee. Closed, expired and historical awards are omitted from default opportunity discovery; named/past queries retain their explicit status. Conflicting and unconfirmed availability is never called an open application. Informational criteria are not individual eligibility or a scholarship reduction.

The separately consented ig-hybrid-v1 simulation supports ISE course, trimester and programme estimates, hypothetical transfers/exemptions, fictional scholarships and integrated net cost. Refundable deposits remain separate from educational liability. Reference retrieval never grants simulation consent. Official personalized financial calculations remain disabled.

The standalone demonstration requires no database provisioning, migration, import, account setup or publication. Official publication remains separately governed by independent review, exact applicability, approved sources and freshness.

## Conversation and user interface

The admission provider combines the frozen classifier with bounded source-derived entity resolution. A valid programme name plus a financial question can recover a low-confidence classification; independent out-of-domain and mixed-goal guards remain. The full catalogue supports names/aliases, category continuity, campus clarification and comparison. A programme change clears incompatible intake, variant and applicant assumptions. Unresolved names do not reuse another programme's fee.

Named scholarships/funding work as the first inquiry and preserve scheme context for benefits, requirements, qualification and source follow-ups. Discovery ranks source-supported availability before pagination and shows four results initially. EPF education-withdrawal aliases share one presentation with their evidence retained; different mechanisms are not merged by provider/domain alone. Source requests follow the claims actually shown, including Show more, and deduplicate URL plus capture identity. Explicit complete-result source requests remain available.

Phase 8 opens the fees page into a purple financial assistant workspace with four primary tasks. All fee, scholarship, assistance and simulation forms remain available in the expandable tools section, with deep links opening the relevant section. Floating view, pending-request controls, keyboard access, minimize/reopen, left/top/corner resizing, custom restoration and full-viewport maximization preserve the same active conversation. Budget dashboards prioritize backend-derived net study cost, funding, duration and balance; secondary breakdowns, assumptions and evidence are expandable. Personal budgets cannot be recovered after reload. Conversation is page memory only; reload/navigation resets it. Never enter real identity-card or banking data.

## Validate

From module3:

```powershell
npm.cmd run test:portable
npm.cmd run check
npm.cmd run finance:budget:test
npm.cmd run finance:planning:test
npm.cmd run finance:registry:test
npm.cmd run nlp:check

# Full portable union, including suites outside test:portable:
$portableTests = (Get-ChildItem tests/*.test.js | Where-Object Name -NotIn @('admin-db.test.js','consolidated-datasets.test.js','finance.test.js')).FullName
node --test $portableTests
```

The accepted standalone baseline is 1,063 unique tests across 26 suites, all passing, with 116 JavaScript syntax checks. The named scripts overlap; do not sum them as unique coverage. The portable script also runs offline checks of all six migrations. No live schema execution, private database access or official publication is needed.

Three suites are excluded from the portable union: admin-db requires the separately authorized private database; consolidated-datasets and finance.test require excluded nonportable evidence/model inputs. Other database/import/provenance scripts and full-model regeneration checks are optional maintenance operations, not portable acceptance commands. Some Windows maintenance utilities have installation-specific MySQL/Python binary prerequisites; they are not loaded by the standalone academic runtime and must not be run without separate authorization. No new dependencies are needed for demonstration.

User-reported manual acceptance covered six budget assumptions, recalculation, empty browser storage during the tested personal-budget scenario/reload/reset, and visual native zoom checks. Complete keyboard/control interaction at every zoom level was not independently established. These checks do not establish production readiness, official fee accuracy, human usability scores or completed integration.

## Source map and team handover

- backend/: Express API, reference projection reader, finance, official publication and administration safeguards.
- frontend/assets/: shared UI/API/renderers, reference-core identity/ranking/provenance helpers and reference-dialogue retrieval control.
- frontend/chatbot/: admission/simulation providers, chat UI and unchanged window controller.
- data/reference/academic-catalogue.json: separately validated academic identities, offerings, qualified fee links, curriculum status summaries and descriptive capabilities. It does not enable calculations.
- data/reference/financial-reference.json: allowlisted portable academic source facts; no private evidence, credentials, reviewers or backups.
- data/simulation/: existing portable model and fictional award fixtures.
- nlp/: unchanged classifier, corpus and model.
- tests/, scripts/, database/migrations/: tests, launchers and six migration sources.

Existing student routes remain under /api/module3. Six academic reference resources plus planning capabilities and two budget POST routes use /api/module3/reference with explicit academic_reference mode. The default official routes never substitute reference records. See API.md. Module-1 envelope compatibility has engineering tests; actual shared-chatbot integration still needs a server-owned session/provider adapter and typed rendering. No live Rasa integration, team agreement or tutor approval is asserted by this standalone prototype.

Delivery uses backend/, frontend/ and tests/ as the canonical source layout. Legacy src/, public/module3/ and test/ paths are obsolete; workstation compatibility junctions and archived directories are excluded. A clean checkout requires no junctions or external research workspace. Keep credentials, private evidence, backups, caches and node_modules outside Git.


### Programme-aware financial engine (Phase 5)

`backend/finance/programme-registry.js` is the simulation capability and model-selection boundary. Only `utar-ise-kampar`, variant `conventional`, model `ig-hybrid-v1` is enabled. CS, conventional SE and SE 2u2i remain unavailable for detailed simulation; qualified reference and budget capabilities are assessed separately. No model or award fixture values changed.

Requests may add `variantId` and `modelVersion`. Omitted programme identity retains the existing ISE compatibility default; explicit unknown, disabled or incompatible identities never fall back. A selected immutable configuration flows through the existing estimator, award allocator and timeline; no mutable global programme selection is used. Yearly charges follow configured study-year boundaries.

`GET /api/module3/capabilities` returns public identity/operation metadata and course name/code pairs without prices, private evidence or personal information. Financial discovery and execution still require explicit simulation consent in the client. Completed cards retain programme, variant and model version as passive historical display; restored cards do not authorize new requests.

Run `npm.cmd run test:portable`, `npm.cmd run finance:planning:test` and `npm.cmd run finance:registry:test`. Registry tests seal 24 pre-refactor structured ISE results, reject invalid inputs and exercise an isolated fictional two-period model that is never registered at runtime. CS/SE require separate authorization, curriculum evidence and explicit financial configuration before any simulation is enabled.

### Phase 6C academic reference intelligence

The academic chatbot adds contextual retrieval, comparisons of up to four offerings, read-only curriculum summaries and conservative funding relevance with separate general browsing. Source details remain expandable and critical limitations remain visible. Completed comparison and curriculum cards restore as passive history; active context and simulation consent do not restore. See API.md for the sixth reference resource, `curriculum-summaries`. Only ISE supports detailed simulation. No accepted datasets, calculation modules, fixtures or registry entries changed.

Use the credential-free startup above. The launcher prints its PID, working directory, entry point and dataset hashes. It never stops another process. Reload the browser after source updates.
