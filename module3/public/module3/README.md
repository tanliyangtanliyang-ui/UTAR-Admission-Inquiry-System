# Admission frontend

From module3 in PowerShell, run:
    $env:MODULE3_RUNTIME='simulation'
    npm.cmd start

Open http://127.0.0.1:3000/module3/fees.
The server runtime is independent of the user's explicit financial mode choice.
The page initially requests official information only. Choose academic simulation
to load the representative ISE catalogue, estimate fees and match fictional awards.
Withdraw consent to cancel active simulation requests and clear their results.

For course estimates, specify a modelled trimester when requesting calendar charges,
deposits or term-based scholarship reductions. Qualification fields preserve unknown
values. The default study plan is labelled separately from elective selections.

All financial arithmetic is handled by the existing API. financial-core.js builds
requests and tracks cancellations, renderers.js formats API responses, financial.js
owns component state, and shell.js initializes the removable admission navigation.
The .m3-site styles and data-m3-financial-tools root support an embedded financial
surface without a website header. Use one instance of the current form IDs per page.
The data-m3-chat-host now mounts the replaceable simulated assistant.

Only the exact pages and browser modules in src/frontend.js are public.
The README, tests, credentials and database assets are excluded from that allowlist.
Run npm.cmd run test:portable for the portable API, finance, admin and frontend tests.

Current official personalized estimates and scholarship matching return unavailable.
The simulation uses an unverified representative pathway with unassigned credits.
A real intake cannot be passed to the existing fee-estimate contract, which has no
intake field. Scholarship matching separately supports a synthetic cohort or unknown.
Broader programme coverage and official data publication require later decisions.
## Simulated admission assistant (M3-4)
The floating assistant is available on /module3/ and /module3/fees. It uses
deterministic JavaScript rules; no trained NLP, Rasa replacement or external LLM
is asserted. No new dependencies are required.

chat-ui.js owns presentation and window modes. chat-provider.js owns isolated
conversation state, consent and API orchestration. chat-interpret.js supplies the
limited grammar. Financial APIs remain the sole calculator. The API client accepts
only the exact same-origin /api/module3 boundary and allowlisted student operations.

Provider contract:
- start() returns {messages}; sendText(text) and act(action) return a Promise of
  {messages, clearSynthetic?, stale?, reset?}.
- reset() clears facts, study context, results and consent. cancel() aborts the
  active operation and invalidates any pending offer. snapshot() returns a copy
  for state inspection; revision increments when dependent results are invalidated.
- Semantic actions include inquiry, set, accept (with current offerId), reject,
  withdraw, facts, showFacts, retry and cancel. They never specify endpoint paths.
- Structured message types are text (with optional semantic actions), official,
  estimate, matches, catalogue, facts, sources and fixed local handoff.
- Replace the provider passed to initChatbot(host,{provider}) with an adapter
  implementing that contract. Keep its outputs compatible with the structured
  renderers and preserve explicit consent and cancellation. Each widget needs its
  own provider; do not use a shared mutable singleton.

Each provider starts official, independently of the separate financial forms.
A bare yes authorizes simulation only while a matching inquiry offer is pending.
Material study or award-selection corrections invalidate results and require a
fresh offer. Qualification corrections clear incompatible grade facts. Related
matching and net-cost follow-ups can reuse valid study context and consent.
Withdraw cancels requests and removes synthetic cards and offers from the log.
Reset clears the entire log and memory state. No browser storage is used. Full
page navigation/reload resets the conversation; minimize/maximize do not.

Both window sizes are nonmodal dialogs: no focus trap or background suppression.
Opening focuses the composer; minimizing restores launcher focus. Escape restores
a maximized window, then minimizes an expanded window. Enter sends; Shift+Enter
adds a line. Requests disable the composer while cancel, withdrawal and reset stay
available. Input is limited to 600 characters.

Example: "Full programme fees for IG" -> "Malaysian" -> explicit simulation choice.
Then ask "Check scholarship eligibility" or "Calculate integrated net cost".
Provide optional fictional facts through the chat control or supported phrases
such as "STPM 4 As", "Foundation CGPA 3.6500", "synthetic cohort",
"admitted", and "application date 2026-11-28". Unknown facts remain omitted.
For course estimates use a supported code, e.g. UCCA3053; term-based benefits
require a modelled trimester. All term/programme estimates use representative
default electives, period charges and deposits; optional synthetic tax is excluded.
Complex transfers, exemptions, electives and tax go to the existing financial tools
with independent consent. Official assistance remains unavailable; no synthetic
funding recommendations are invented.

Run npm.cmd run test:portable for existing and chatbot tests plus five migration
static checks. These engineering checks do not replace the final Assignment 2
evaluation or tutor/team decisions about the externally developed NLP layer.

## Chatbot window sizing (M3-4H)
chat-window.js owns geometry, pointer capture and keyboard resizing; it has no
conversation provider, financial API or storage dependency. initChatbot accepts
optional windowOptions (WINDOW_DEFAULTS) for embedding. Defaults are 440 x 700 px,
minimum 360 x 420, maximum width 1120; available viewport height limits height.
Desktop margins are top/left 16, right 22, bottom 20 px. Viewport limits take
precedence over minimums. At widths <=600 px the window fits the visible viewport
with 8 px margins and freeform grips are hidden. Larger tablets support pointer
resizing, including touch. visualViewport resize/scroll events handle keyboard
and orientation changes; exact mobile keyboard behaviour depends on the browser.

Drag left/top/corner grips to resize. Focus a grip for arrow-key resizing:
Left/Up enlarges the corresponding dimension, Right/Down shrinks it; Shift uses
64 px steps instead of 16. Window size > Reset window size restores the default.
Minimize/reopen and maximize/restore preserve custom dimensions. Viewport fitting
does not overwrite the preferred desktop size. Dimensions remain in memory only.

Pointer release/cancel, lost capture, browser blur, hidden document, viewport
change and window controls terminate resizing. Escape first ends an active drag,
otherwise retains the existing restore/minimize behaviour. Normal message text
selection is restored after dragging. The same conversation DOM and provider are
retained throughout, including an active request. Only conversation content and
wide tables scroll; compact window layouts keep controls and the composer visible.
