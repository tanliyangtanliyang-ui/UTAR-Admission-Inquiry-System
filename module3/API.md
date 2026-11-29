# Module 3 REST API

Run `npm.cmd start` from the Module 3 directory. The default base URL is
`http://127.0.0.1:3000/api/module3`. Stop the development server with Ctrl+C.
`npm.cmd run api:smoke` starts and closes its own temporary loopback listener.

## Proposed five-member integration

Start inside `module3/` with Node 26 (see `.node-version`), `npm.cmd ci`, then
`npm.cmd run test:portable`. On Unix or GitHub Actions use `npm ci` and
`npm run test:portable` from the same directory. The command needs no database,
private documents or credentials. It runs financial, HTTP, mocked administration
and portability tests plus static checks of the five SQL migrations. The portable
finance runner supplies one fictional unpublished-record fixture to the original
finance tests. `finance:evidence:test` uses the locally retained negative input.

The standalone default loads the local adapter when provisioned. `MODULE3_RUNTIME=simulation`
disables database services. `MODULE3_RUNTIME=team` can use the separately provisioned
loopback student-reader account in `.env.example`. Incomplete reader settings leave
official information unavailable. The local Windows identity and verifier remain
under `database/local` and belong to the standalone adapter.

- **Shared Express.** Import `createModule3Router` from `module3/src/app` and mount it at `/api/module3` before any host-wide JSON parser or catch-all. The router provides request limits, `/admin` and its own error responses. A Node host can also use `createFinancialService` from `module3/src/finance/service` with the same request fields and its own trusted published reader.
- **Gateway.** Keep `npm start` as a loopback service and proxy `/api/module3` through the shared backend, retaining the original path and response. Prefer direct mounting if the team already shares Express. Prefer a gateway if runtimes or release schedules differ.
- **Shared administrator identity.** After the host verifies its session or token, compose `createSharedAdministrator` from `module3/src/admin/auth` with `readVerifiedIdentity`, an exact issuer, a team namespace key and the repository's server-side actor lookup. Pass it as `admin.resolveAdministrator` with the restricted repository. The stable lookup key is `shared:<issuerKey>:<base64url(subject)>`. Module 3 roles come from its own active actor mapping. The host owns login and logout, and actor provisioning requires separate approval.

### Shared context proposal

| Context | Module 3 mapping |
|---|---|
| Programme, faculty and campus | Module 1 supplies stable `programmeKey`, `facultyKey` and `campusKey`. A server mapping for the selected programme and campus resolves to `programmeId: "utar-ise-kampar"` for the current Module 3 scope. The team's IDs remain to be agreed. |
| Intake and category | Carry `intakeKey` and `studentCategory` with the selected offering. Map `malaysian` and `international` to Module 3's `Malaysian` and `international`. Keep unknown intake unknown. `simulation-cohort` is a synthetic identifier. |
| Admission and qualifications | Module 2 can hand over admission state, qualification type and only the result fields relevant to preliminary matching. Map approved qualification keys to supported values such as STPM, A-Level or UEC. Forward only the API's accepted `facts` fields and preserve unknown values. |
| Session and authentication | Use an opaque conversation ID for context. The backend validates authenticated identity separately. Keep administrator subjects, roles and credentials out of chatbot slots and student payloads. |
| HTTP, money and mode | Use JSON, decimal strings for MYR and the documented HTTP error envelope with `error.code` and `error.message`. Handle `status: unavailable`, `reason` and `information: null` as an official outcome. Send `simulation` only after an explicit choice and keep outputs labelled. |

### Proposed monorepo and database ownership

Keep `module1/` programme and faculty, `module2/` admissions and applications,
`module3/` tuition and scholarships, `module4/` facilities and student life,
and `module5/` application status and contact information. Proposed shared areas
are `frontend/`, `chatbot/`, `shared/`, `database/`, `tests/`, `.github/` and a
root README and ignore file. The initial proposal is a private repository with
`main` stable, `develop` for integration, and `feature/module1` through
`feature/module5` reviewed through pull requests and the relevant checks.

Start with separate schemas to keep migration names, tables, procedures,
authorities and grants isolated. If the team agrees on common academic masters,
map programme, faculty, campus, offering/intake and category keys through
`shared/`; retain local foreign-key targets and separate administrator IDs.
A common physical schema needs a reviewed migration order, collision inventory,
foreign-key ownership, roles and independent-governance design before combining
anything. Initialize from reviewed migrations and separately authorized seed data.

Request each teammate's current repository, layout, languages and versions,
schema, API examples, identifiers, chatbot state, frontend ownership and
authentication approach before choosing the final integration and branch model.
At the GitHub handoff, review the proposed staging list and share the selected
application files only. The workstation `.git` directory and tool snapshots stay local.

### Proposed shared Rasa wiring

Use `module3_ask_tuition`, `module3_find_scholarship`, `module3_ask_funding` and
`module3_confirm_simulation`. Reuse the team's programme, campus, intake,
student category and qualification entities and slots. Keep financial mode,
fee scope and course codes in `m3_mode`, `m3_fee_scope` and `m3_course_codes`.
Route after programme or admission selection to `action_module3_estimate_fees`,
`action_module3_match_scholarships` or `action_module3_read_financial_information`,
calling the student API. Ask for a missing selection once and reuse known context.
If official information is unavailable, explain the gap. Offer simulation as a
separate choice, and fall back to the team router for unrelated requests.

### Checks that remain local

`admin:db:test`, `db:test`, `db:import:test` and `db:provenance:test` require the
dedicated MySQL environment. `data:check`, `data:test`, batch verification and
`finance:model:check` require the preserved evidence baseline. Run
`finance:model:portable:check` locally to compare the portable model against its
full-provenance source. The portable model keeps the calculations, assumptions,
observation IDs and public source references. Retained documents, original model
paths and private form hashes stay local.

Use `mode=simulation` or `mode=official` in GET queries and `mode` in POST JSON.
`/health` needs no mode. Module 3 currently serves programme `utar-ise-kampar`.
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
