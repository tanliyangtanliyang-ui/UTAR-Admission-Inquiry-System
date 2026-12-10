'use strict';
// Innovation 2: escalation to an admissions officer, with a simulated live chat.
// Follows the original src/services/support.js steps: ticket id C-yymm-hhmm, enquiry and bot
// hand-over messages, officer assignment preferring the applicant's faculty, one open ticket per
// application (a second escalation becomes a "Follow-up enquiry"), and the applicant can leave.
// UniChat has no Socket.io or officer dashboard, so the officer side is SIMULATED: officers marked
// "Online" in the database count as available and their replies are automatic acknowledgements.
const crypto = require('node:crypto');
const store = require('../store.cjs');

const BOT_NAME = 'UTAR Admission Bot';

function klParts(date = new Date()) {
  const d = new Date(date.getTime() + 8 * 3600 * 1000), p = (n) => String(n).padStart(2, '0');
  return { yyyy: String(d.getUTCFullYear()), yy: p(d.getUTCFullYear() % 100), mm: p(d.getUTCMonth() + 1), dd: p(d.getUTCDate()), hh: p(d.getUTCHours()), mi: p(d.getUTCMinutes()), ss: p(d.getUTCSeconds()) };
}
function klDateTime(date = new Date()) { const p = klParts(date); return `${p.yyyy}-${p.mm}-${p.dd} ${p.hh}:${p.mi}:${p.ss}`; }

// Online officer, applicant's faculty first (the original also weighs open-ticket workload).
function pickOfficer(facultyId) {
  return store.officers()
    .filter((o) => o.availability_status === 'Online')
    .sort((x, y) => Number(y.faculty_id === facultyId) - Number(x.faculty_id === facultyId) || x.officer_id.localeCompare(y.officer_id))[0] || null;
}

const message = (role, sender, text, simulated = false) => ({ role, sender, text, at: klDateTime(), simulated });
const firstName = (app) => app.full_name.split(' ')[0];

function officerGreeting(ticket, app) {
  return message('officer', ticket.officer.name,
    `Hello ${firstName(app)}, this is ${ticket.officer.name} from the ${ticket.officer.faculty_code} admissions office` +
    (ticket.officer.same_faculty ? '. ' : `, covering for ${app.faculty_code} because no ${app.faculty_code} officer is online. `) +
    `I can see application ${app.reference_number} (${app.application_status}) and your enquiry: "${ticket.enquiry}". I will look into it for you.`, true);
}

function officerAcknowledgement(ticket, app) {
  return message('officer', ticket.officer.name,
    `Thank you, I have added your message to ticket ${ticket.session_id}. I will follow up on application ${app.reference_number} through the official admissions channel.`, true);
}

function createSupportRequest(app, enquiry, owner) {
  const now = new Date(), p = klParts(now), sessionId = `C-${p.yy}${p.mm}-${p.hh}${p.mi}`;
  const officer = pickOfficer(app.faculty_id);
  const ticket = {
    state: 'Simulated queue',
    live: true,
    request_id: 'S' + crypto.randomInt(1000, 10000),
    session_id: sessionId,
    request_status: officer ? 'In Progress' : 'Pending',
    officer: officer ? { name: officer.full_name, faculty_code: store.faculty(officer.faculty_id)?.faculty_code || null, same_faculty: officer.faculty_id === app.faculty_id } : null,
    enquiry,
    owner,
    created_at: klDateTime(now),
    messages: [
      message('applicant', app.full_name, `Hi, I need assistance regarding: ${enquiry}`),
      message('bot', BOT_NAME, 'Thank you for your enquiry. I am escalating this to an Admissions Officer and sharing your enquiry so you will not need to repeat yourself.'),
      message('system', 'System', `Support request ${sessionId} created (Status: Pending). Waiting for an available Admissions Officer.`),
    ],
  };
  if (officer) {
    ticket.messages.push(message('system', 'System', `Ticket ${sessionId} assigned to ${officer.full_name} (${officer.officer_id}).`), message('system', 'System', `${officer.full_name} has joined the chat.`));
    ticket.messages.push(officerGreeting(ticket, app));
  }
  return ticket;
}

// Second escalation while the ticket is open: the original adds a "Follow-up enquiry" to the same ticket.
function followUp(ticket, app, enquiry) {
  ticket.messages.push(message('applicant', app.full_name, `Follow-up enquiry: ${enquiry}`));
  if (ticket.officer) ticket.messages.push(officerAcknowledgement(ticket, app));
}

function applicantMessage(ticket, app, text) {
  ticket.messages.push(message('applicant', app.full_name, text));
  if (ticket.officer) ticket.messages.push(officerAcknowledgement(ticket, app));
  else ticket.messages.push(message('system', 'System', 'Your message is saved on the ticket. An officer will see it when they join.'));
}

function leave(ticket) {
  ticket.live = false;
  ticket.messages.push(message('system', 'System', `You left the chat. Ticket ${ticket.session_id} stays with the admissions office; you can talk to an officer again at any time.`));
}

module.exports = { createSupportRequest, followUp, applicantMessage, leave, klDateTime, BOT_NAME };
