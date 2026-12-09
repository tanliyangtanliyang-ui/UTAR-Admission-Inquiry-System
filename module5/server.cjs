'use strict';
// Module 5 — Admission Status Tracking & Contact Support (Foo Yu Hao), integrated provider.
// Uses the module's own records, read directly from source/database/utar_admission_chatbot_m5.sql (no MySQL server needed),
// and the original verification, faculty-matching and escalation rules.
// Student-facing only: officers update statuses through their own channel, so there is no update action here.
// Demonstration limits: no MySQL, no Socket.io, no officer dashboard, no email transport.
const H = require('../integration/lib/http.cjs'), { start, envelope } = require('../integration/lib/demo-http.cjs'), { createSessions } = require('../integration/lib/sessions.cjs');
const security = require('../module1/backend/public/security');
const { classify } = require('./source/src/services/intent');
const store = require('./source/src/store.cjs');
const { verifyApplicant } = require('./source/src/services/verify.cjs');
const { findContacts, publicContact } = require('./source/src/services/facultyMatch.cjs');
const { createSupportRequest, followUp, applicantMessage, leave } = require('./source/src/services/supportSim.cjs');

const CONTACT_URL = 'https://admission.utar.edu.my/Contact-Us.php';
const NOTICE = 'Synthetic Module 5 records read from the Module 5 .sql database file. Students can check status and contacts only; status changes are made by officers through their own channel. No email is sent, and officer replies in the support chat are simulated: no real admissions officer is connected.';
const KEYS = { session: [], chat: ['token', 'message'], verify: ['token', 'reference', 'email'], status: ['token'], faculties: ['token'], faculty: ['token', 'query'], escalate: ['token', 'enquiry'], message: ['token', 'text'], leave: ['token'], support: ['token'], dispose: ['token'] };

// The session keeps its own copy of the verified application; the .sql data is read-only.
function attach(row, app) {
  row.principal = app.reference_number;
  row.app = { ...app };
  row.history = store.historyFor(app.application_id);
  row.support = null;
}

function statusView(row) {
  const a = row.app;
  return {
    verified: true,
    applicant: { name: a.full_name, reference: a.reference_number, status: a.application_status },
    application: {
      reference_number: a.reference_number, applicant_name: a.full_name, programme_name: a.programme_name,
      intake_session: a.intake_session, application_status: a.application_status, remarks: a.remarks, last_updated: a.last_updated,
      faculty: { faculty_code: a.faculty_code, faculty_name: a.faculty_name, campus: a.campus },
    },
    history: row.history,
  };
}

function chatReply(row, message) {
  const intent = classify(message);
  if (intent.intent === 'faq') {
    const note = /email/i.test(intent.answer) ? ' (This demonstration does not send emails.)' : '';
    return { intent: 'faq', text: intent.answer + note, offerEscalation: !!intent.offerEscalation };
  }
  if (intent.intent === 'contact') {
    const found = findContacts({ query: message });
    return {
      intent: 'contact', matched: found.matched, contacts: found.contacts.map(publicContact), contactUrl: CONTACT_URL,
      text: (found.matched ? 'Recommended admissions contact for your enquiry.' : 'No specific faculty matched your enquiry, so here is the general admissions office (DACE).') +
        ' Contact details come from the module database and have not been independently rechecked.',
    };
  }
  if (intent.intent === 'status') {
    if (row.app) return { intent: 'status', ...statusView(row), text: 'Here is the current status of the verified demo application.' };
    return { intent: 'status', text: 'Enter your reference number and registered email in the status check form. For privacy, do not type them into the chat box.' };
  }
  if (intent.intent === 'live') return { intent: 'live', text: row.app ? 'Use "Talk to an officer" to create a support ticket for this application.' : 'Please verify your application first: support tickets are linked to an application.' };
  if (intent.intent === 'greeting' || intent.intent === 'thanks') return { intent: intent.intent, text: 'I can check an application status, explain what a status means, or find the right faculty contact.' };
  return { intent: intent.intent, text: 'You can check your status (reference number + registered email), find a faculty contact, ask "What does Additional Documents Required mean?", or talk to an officer.' };
}

// Faculty contact dropdown: the verified applicant's own faculty is recommended and listed first.
function facultyView(row, { selected = null, contacts = null, matched = true } = {}) {
  const all = store.listFaculties();
  const own = row.app ? all.find((f) => f.faculty_id === row.app.faculty_id) : null;
  const ordered = own ? [own, ...all.filter((f) => f !== own)] : all;
  const pick = contacts ? null : selected || own;
  const shown = contacts || (pick ? [pick, ...all.filter((f) => f.is_general_fallback && f.campus === pick.campus && f !== pick)] : []);
  const note = ' Contact details come from the module database and have not been independently rechecked.';
  let text = 'Find an admissions contact: choose a faculty, or type a programme or faculty name.';
  if (contacts && !matched) text = 'No specific faculty matched, so here is the general admissions office (DACE).' + note;
  else if (pick && own && pick === own) text = `Recommended for your application: ${own.faculty_code}. Choose another faculty from the list to see its contact.` + note;
  else if (pick || contacts) text = 'Admissions contact for your selection.' + note;
  return {
    facultyForm: true,
    faculties: ordered.map((f) => ({ faculty_code: f.faculty_code, faculty_name: f.faculty_name, campus: f.campus })),
    recommended: own ? own.faculty_name : null,
    selected: pick ? pick.faculty_name : matched && contacts && contacts.length === 1 ? contacts[0].faculty_name : null,
    contacts: shown.map(publicContact),
    ...(shown.length ? { contactUrl: CONTACT_URL } : {}),
    verified: !!row.app,
    text,
  };
}

// Reference numbers, emails and IC numbers are not needed in support messages: the officer already sees the application.
const identifierProblem = (text) => security.privacyGate(text)?.reason === 'private_identifier'
  ? 'Please do not type reference numbers, email addresses or IC numbers here. The officer can already see your application.' : null;
const supportText = (v) => String(v).replace(/\s+/g, ' ').trim().slice(0, 255);

function createHandler({ sessions = createSessions() } = {}) {
  return async (req, res, t) => {
    const action = t.path.replace('/api/module5/', ''), keys = KEYS[action];
    if (!keys) H.fail(404, 'NOT_FOUND');
    if (req.method !== 'POST') H.fail(405, 'METHOD_NOT_ALLOWED');
    if (Object.keys(t.query).length) H.fail(400, 'INVALID_QUERY');
    const { data } = await H.body(req);
    H.keys(data, keys, keys);
    let result;
    if (action === 'session') result = { token: sessions.open().token };
    else {
      const row = sessions.get(data.token);
      if (action === 'dispose') { sessions.dispose(data.token); result = { disposed: true }; }
      else if (action === 'chat') {
        H.text(data.message, 500);
        if (security.privacyGate(data.message)) H.fail(400, 'DOMAIN_PRIVACY');
        result = chatReply(row, data.message);
      } else if (action === 'faculties') {
        // Original GET /api/faculties: the faculty picker in the contact form.
        result = facultyView(row);
      } else if (action === 'faculty') {
        // Original GET /api/faculties/contact: a faculty chosen from the list, or keyword matching with the DACE fallback.
        H.text(data.query, 120);
        const chosen = store.listFaculties().find((f) => f.faculty_name === data.query);
        if (chosen) result = facultyView(row, { selected: chosen });
        else { const found = findContacts({ query: data.query }); result = facultyView(row, { contacts: found.contacts, matched: found.matched }); }
      } else if (action === 'verify') {
        H.text(data.reference, 40); H.text(data.email, 100);
        const check = verifyApplicant(data.reference, data.email, row.id);
        if (!check.ok) result = { verified: false, text: check.message };
        else {
          // One applicant per chat session; the frontend starts a fresh session before each verification.
          if (row.principal && row.principal !== check.app.reference_number) H.fail(403, 'APPLICANT_DENIED');
          if (!row.principal) attach(row, check.app);
          result = { ...statusView(row), text: 'Verified. Hi ' + row.app.full_name.split(' ')[0] + ', here is your application.' };
        }
      } else {
        if (!row.principal) H.fail(403, 'APPLICANT_REQUIRED');
        if (action === 'status') result = statusView(row);
        else if (action === 'escalate') {
          H.text(data.enquiry, 600);
          const enquiry = supportText(data.enquiry), problem = enquiry.length < 5 ? 'Please describe your enquiry in a few words.' : identifierProblem(enquiry);
          if (problem) result = { verified: true, escalateError: problem };
          else {
            if (row.support && row.support.live) followUp(row.support, row.app, enquiry);
            else row.support = createSupportRequest(row.app, enquiry, row.principal);
            result = { verified: true, support: row.support };
          }
        } else if (action === 'message') {
          H.text(data.text, 600);
          if (!row.support || !row.support.live) result = { verified: true, support: row.support, liveError: 'This chat has ended. Use "Talk to an officer" to start a new one.' };
          else {
            const text = supportText(data.text), problem = identifierProblem(text);
            if (problem) result = { verified: true, support: row.support, liveError: problem };
            else { applicantMessage(row.support, row.app, text); result = { verified: true, support: row.support }; }
          }
        } else if (action === 'leave') {
          if (!row.support) H.fail(404, 'SUPPORT_NOT_FOUND');
          if (row.support.live) leave(row.support);
          result = { verified: true, support: row.support };
        } else if (action === 'support') {
          if (!row.support) H.fail(404, 'SUPPORT_NOT_FOUND');
          if (row.support.owner !== row.principal) H.fail(403, 'SUPPORT_DENIED');
          result = { verified: true, support: row.support };
        }
      }
    }
    H.send(res, 200, envelope('module5', { ...result, notice: NOTICE }));
  };
}

if (require.main === module) start('module5', 3205, createHandler());
module.exports = { createHandler };
