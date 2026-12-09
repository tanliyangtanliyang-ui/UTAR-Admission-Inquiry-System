# Module 5 — Admission Status Tracking & Contact Support (integrated)

Foo Yu Hao (2402722). This folder is the UniChat provider for Module 5 (port 3205, reached only through the gateway on 3200). UniChat is the student-facing chatbot.

## What runs here

| Original feature | Integrated version |
|---|---|
| Innovation 1: status tracking with reference number + registered email | Status check form: original format checks, the same generic failure message, failed-attempt limiter; status card with progress steps, programme, faculty, intake, remarks and history |
| Innovation 2: escalation to an admissions officer | "Talk to an officer" form (reference number, registered email, enquiry) → ticket `C-yymm-hhmm`, officer assignment preferring the applicant's faculty, "Connected with …" live chat with a message box and **Leave chat**. A second escalation while the chat is open becomes a "Follow-up enquiry", as in the original. **Officer replies are simulated**: UniChat has no Socket.io or officer dashboard, so no real person answers |
| Innovation 3: officer status update + email notification | Not in the chatbot: UniChat is for students, and officers update statuses through their own channel. Students see the result as the current status, remarks and status history |
| Innovation 4: faculty contact recommendation | Faculty contact dropdown: after verification the applicant's own faculty is listed first as "★ Recommended" and its contact (plus the campus DACE office) is shown straight away; choosing another faculty from the list shows that faculty's contact; typing a programme uses the original keyword matching with the DACE fallback |

## Data: the .sql file, no XAMPP needed

`source/database/utar_admission_chatbot_m5.sql` is the module's own database file, the same one that can be imported into XAMPP/phpMyAdmin. Module 5 reads its INSERT rows directly when UniChat starts (`source/src/sqlFile.cjs`), so no MySQL server has to run. To change the data, edit the .sql file and restart UniChat. The chatbot only reads the data; support tickets and chat messages stay in the chat session.

Contents: 40 applicants, 42 applications, 95 status-history rows, 11 faculties, 8 officers. Registered emails are the ones in the file (`@utar.my`).

## How to use it in UniChat

Type a question such as "Check my application status", "Track my admission progress" or "Application support". Quick buttons: **Check status**, **Faculty contact**, **Talk to an officer**, **Help**.

Reference numbers and emails go into the forms only; the shared privacy gate still blocks them in the chat box, and support messages that contain them are refused because the officer can already see the application.

## Test records (for presenters — not shown in the chatbot)

Students must type their own reference number and registered email; the chatbot does not list, suggest or pre-fill any record. Use these rows from the .sql file when presenting:

| Reference | Registered email | Status |
|---|---|---|
| ADM-202701-2886 | haziqirfanmazlan@utar.my | Under Review |
| ADM-202701-6334 | nursyahirahkamal@utar.my | Additional Documents Required |
| ADM-202701-3281 | lauboonhin@utar.my | Submitted |
| ADM-202701-5109 | thineshbala@utar.my | Submitted |
| ADM-202606-7348 | tanweijie@utar.my | Approved |
| ADM-202606-8141 | khooyiting@utar.my | Rejected |

Every application in the .sql file can be checked with its applicant's registered email.

## Demo script

1. Type "Check my application status".
2. Enter ADM-202701-3281 with a wrong email, then with `12345` → generic failure / format message.
3. Enter ADM-202701-3281 + lauboonhin@utar.my → status card with progress steps and history.
4. Faculty contact → FICT is recommended and shown; choose FAS from the list → FAS contact; type "MBBS" → MK FMHS.
5. Talk to an officer → the form is pre-filled after verification → write a question → "Connected with Chong Wei Ming" → send a message → Leave chat.

The scripted team checks A23 and B11 in `integration/tests/demo-verify.cjs` clicked the old "Verify fictional applicant A/B" and "Simulate support escalation" buttons, which no longer exist; those two cases need updating to fill in the forms instead.

## Troubleshooting

If correct details are always rejected, "Faculty contact" fails with "This request could not be completed", or "Talk to an officer" never connects, an older Module 5 is still running on port 3205. Stop it (`stop.cmd`, or close the terminal running it; on Windows `netstat -ano | findstr :3205` shows the process ID and `taskkill /PID <id> /F` stops it) and start this version again.

## Files outside this folder changed for Module 5 only

- `module1/backend/public/specialized-providers.mjs`: the Module 5 block (`support` provider) only.
- `module1/backend/public/specialized-view.mjs`: Module 5 messages go to the new `renderSupportStatus` function (status card, the three forms and the live chat, submitted through the same `dispatch` mechanism Module 4 uses); other modules' rendering is unchanged.
- `integration/gateway/demo-policy.cjs`: the Module 5 allowlist line: `verify`, `status`, `faculties`, `faculty`, `escalate` (with `enquiry`), `message`, `leave`, `support`. There is deliberately no status-update route.
