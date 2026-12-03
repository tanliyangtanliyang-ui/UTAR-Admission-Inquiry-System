<<<<<<< HEAD
# Module 5: Admission Status Tracking & Contact Support

UCCA2513 Mini Project · AI Chatbot for University Admission Inquiry System
Team UTAR Our Choices · Foo Yu Hao (2402722)

Stack (as specified in Assignment 1 §7 and Assignment 2 §2.1): HTML/CSS/JavaScript + Bootstrap 5,
Node.js (Express), MySQL (XAMPP), Socket.io, Nodemailer.

---

## 1. Setup (Windows + XAMPP)

1. **Install Node.js 18 or newer** (LTS) from https://nodejs.org and reopen VS Code.
2. **Start MySQL** in the XAMPP Control Panel.
3. **Import the database**: open http://localhost/phpmyadmin → *Import* → choose
   `utar_admission_chatbot_m5.sql` → *Go*. (It creates the `utar_admission_chatbot_m5` database.)
4. In this folder, open a terminal and run:
   ```
   npm install
   copy .env.example .env
   npm start
   ```
5. Open:
   - Applicant chatbot: http://localhost:3000
   - Officer dashboard: http://localhost:3000/officer.html

If your XAMPP MySQL root user has a password, put it in `DB_PASSWORD` in `.env`.

## 2. Test data

| Purpose | Reference number | Registered email | Current status |
|---|---|---|---|
| Approved | ADM-202606-7348 | tanweijie@utar.my | Approved |
| Documents needed | ADM-202701-6334 | nursyahirahkamal@utar.my | Additional Documents Required |
| Under review | ADM-202701-2886 | haziqirfanmazlan@utar.my | Under Review |
| Just submitted (FICT, no open ticket, best for the demo) | ADM-202701-3281 | lauboonhin@utar.my | Submitted |
| Just submitted | ADM-202701-5109 | thineshbala@utar.my | Submitted |
| Rejected | ADM-202606-8141 | khooyiting@utar.my | Rejected |

Officer login (passcode = `OFFICER_PASSCODE` in `.env`, default `officer123`):

| Officer | Email | Faculty |
|---|---|---|
| Chong Wei Ming | chongweiming@utar.my | FICT |
| Nurul Aina binti Razak | nurulaina@utar.my | DACE Kampar |
| Priya Nair a/p Subramaniam | priyanair@utar.my | LKC FES |

## 3. Demo script (all four innovations)

1. **Officer**: open `/officer.html` in one browser window and sign in as `chongweiming@utar.my`.
2. **Applicant**: open http://localhost:3000 in another window (or incognito), click the chat bubble.
3. *Check status* → enter `ADM-202701-3281` / `lauboonhin@utar.my` → status card with progress
   stepper, remarks and history. Wrong email or unknown reference → the same generic error.
4. Click *Contact FICT office*, or type "phone number for psychology" → faculty contact card.
   In the *Faculty contact* form, type "astrology" → falls back to the general DACE admissions office.
5. Type something the bot can't answer (e.g. "Can I defer my intake?") → *Talk to an admissions officer*
   → verify → the ticket is created with the chat history and auto-assigned to Chong Wei Ming (same faculty,
   on the dashboard, Online). If no officer is on the dashboard, it stays *Pending* in the queue.
6. **Officer**: select the request → *Accept* → chat in real time. Refresh either window: the conversation
   reloads from MySQL and continues.
7. **Officer**: *Update application status* → e.g. Submitted → Under Review with remarks → the change is
   saved with a history row, an email is sent (Ethereal preview link shown), and the applicant sees a
   system message in the live chat.
8. **Officer**: *Resolve* → the applicant's live chat closes. *Email notifications* tab shows the delivery
   log; Failed/Queued emails can be retried.

Emails: with `SMTP_HOST` empty, the server creates a free **Ethereal** test inbox, so emails are really sent
over SMTP but never reach anyone (the preview link shows the exact email). This needs internet access.
For a real inbox (e.g. Gmail with an app password) fill in the SMTP settings **and** set `MAIL_REDIRECT_TO`
to your own address, because the applicant emails in the database are synthetic.

## 4. Automated functional tests

With the server running: `npm run smoke`. It runs the read-only cases from Assignment 2 Table 4.1
(valid status, invalid verification, missing record, malformed input, faculty match, invalid faculty
fallback, intent routing). Escalation, live chat and email are tested through the demo script above.

## 5. How the code maps to the design

| Assignment 2 component | Code |
|---|---|
| 2.1.1 Applicant interface | `public/index.html`, `public/js/chat.js` (chat widget, bottom-right) |
| 2.1.2 Request processing & validation | `src/services/intent.js`, input checks in `src/util.js` |
| 2.1.3 Status tracking (parameterised SQL) | `src/services/verify.js`, `POST /api/status/check` |
| 2.1.4 Human-agent escalation (Socket.io) | `src/services/support.js`, `src/socket.js`, `public/js/officer.js` |
| 2.1.5 Email notification (Nodemailer) | `src/services/status.js`, `src/services/mailer.js` |
| 2.1.6 Faculty contact recommendation | `src/services/facultyMatch.js`, `GET /api/faculties/contact` |
| 2.1.7 Backend & database | `server.js`, `src/db.js`, `utar_admission_chatbot_m5.sql` |

How it addresses the challenges in Assignment 2 §5:

- **5.1 Verification & security**: every query is parameterised; reference + email must both match;
  wrong email and unknown reference give the same message; reference/email formats are validated;
  repeated failures from one client are blocked for 15 minutes; live-chat sessions and officer logins
  use HMAC-signed tokens, so a guessable session id (C-yymm-hhmm) cannot be joined without its token.
- **5.2 Database sync & emails**: the status update, history row and *Queued* email record are written
  in one transaction with the application row locked (`FOR UPDATE`). The email is sent only after
  commit, then marked *Sent* or *Failed* with the SMTP error. A failed email never undoes the status
  change and can be retried from the dashboard.
- **5.3 Chat with human agent**: every message is saved to MySQL before it is broadcast; on reconnect
  or page refresh both sides reload the saved conversation. Tickets stay in the queue until an officer
  accepts them, acceptance is atomic (two officers cannot take the same ticket), and auto-assignment
  only picks officers who are Online and actually connected to the dashboard.

## 6. API summary

Applicant: `POST /api/chat`, `POST /api/status/check`, `GET /api/faculties`,
`GET /api/faculties/contact?q=|faculty_id=`, `POST /api/support/escalate`, `GET /api/support/:sessionId?token=`

Officer (headers `x-officer-id`, `x-officer-token`): `POST /api/officer/login`, `POST /api/officer/availability`,
`GET /api/officer/queue`, `GET /api/officer/requests/:id/messages`, `POST /api/officer/requests/:id/accept`,
`POST /api/officer/requests/:id/resolve`, `GET /api/officer/applications`, `GET /api/officer/applications/:id/history`,
`POST /api/officer/applications/:id/status`, `GET /api/officer/notifications`, `POST /api/officer/notifications/:id/retry`

Socket.io events: `applicant:join`, `officer:join`, `officer:watch`, `chat:message`, `session:state`,
`queue:changed`, `queue:activity`, `presence`.

## 7. Prototype limitations

- Officer login is an email + shared passcode, not real staff accounts.
- "Delivered" email status needs delivery receipts from a mail provider; the prototype records *Sent*
  (accepted by the SMTP server) or *Failed*.
- The failed-attempt limiter and email preview links are kept in memory and reset when the server restarts.
- All applicant data is synthetic (PDPA-safe); results don't represent real UTAR admission decisions.
=======
# UTAR-Admission-Inquiry-System
UCCA2513 Mini Project — Integrated web-based admission inquiry system with five functional modules and a unified conversational web page.
>>>>>>> 7bd28a91c5c53103ac31f518dc55a2210170b146
