// Request processing & validation: decides which function handles a message
// (block diagram 2.1.2 "Category Routing"; activity diagram "Evaluate Enquiry Intent").

const REF_IN_TEXT = /\bADM-\d{6}-\d{4}\b/i;

const PATTERNS = {
  greeting: /^\s*(hi|hello|hey|good (morning|afternoon|evening)|hai|helo|yo)\b[\s!.]*$/i,
  thanks: /^\s*(thanks?|thank you|tq|ok(ay)?|great|cool|noted)\b[\s!.]*$/i,
  live: /\b(human|officer|agent|staff|real person|someone|somebody|live chat|live support|talk to|speak (to|with)|counsell?or|customer service|escalate)\b/i,
  status: /\b(status|track|tracking|progress|my application|application result|offer letter|been (approved|accepted|rejected)|am i (accepted|approved|rejected))\b/i,
  contact: /\b(contact|email|e-mail|phone|call|hotline|office hours?|reach|faculty|department|dace|whatsapp)\b/i,
};

const FAQ = [
  {
    re: /\b(mean|means|meaning|explain|difference|definition)\b.*\b(status(es)?|submitted|under review|additional documents?|approved|rejected)\b|\b(status(es)?|submitted|under review|additional documents?)\b.*\b(mean|means|meaning)\b/i,
    answer:
      'Application statuses:\n' +
      '- Submitted: your application was received and waits for screening.\n' +
      '- Under Review: the faculty / DACE is evaluating your results.\n' +
      '- Additional Documents Required: something is missing; the remarks say what to upload.\n' +
      '- Approved: an offer letter has been issued.\n' +
      '- Rejected: the application was not successful; the remarks may suggest another pathway.',
  },
  {
    re: /\b(where|find|lost|forgot|forget|don'?t have|what is)\b.*\b(reference|ref)( no| number)?\b/i,
    answer:
      'Your reference number looks like ADM-YYYYMM-XXXX. It is shown in the acknowledgement you received after submitting your application. ' +
      'If you cannot find it, an admissions officer can help: type "talk to an officer".',
  },
  {
    re: /\b(how long|when|duration|take|takes|waiting|wait)\b.*\b(review|decision|result|offer|approve|process)/i,
    answer:
      'Review time depends on the programme and intake. You can check your current status here at any time, ' +
      'and you will get an automatic email as soon as an officer changes your status.',
  },
  {
    re: /\b(document|documents|upload|certified|resubmit|re-upload|missing)\b/i,
    answer:
      'If your status is "Additional Documents Required", the remarks tell you exactly which document is needed. ' +
      'Check your status (reference number + email) to see the remarks, or talk to an officer if anything is unclear.',
  },
  {
    re: /\b(notif\w*|alert|will i (get|receive|be)|be informed|inform me|update me)\b/i,
    answer:
      'Yes. Whenever an admissions officer updates your application status, the system automatically emails ' +
      'your registered email address with the new status and remarks.',
  },
  {
    re: /\b(change|update|wrong|correct|edit)\b.*\b(email|name|phone|ic|details|programme|program)\b/i,
    answer:
      'Changes to your personal details or programme choice must be done by an admissions officer. ' +
      'Type "talk to an officer" and I will connect you.',
    offerEscalation: true,
  },
  {
    re: /\b(appeal|rejected|reject|unsuccessful)\b/i,
    answer:
      'If your application was not successful, the remarks in your status usually suggest an alternative pathway. ' +
      'To discuss an appeal or other programmes, I can connect you to an admissions officer.',
    offerEscalation: true,
  },
];

function classify(message) {
  const text = String(message || '').trim();
  if (!text) return { intent: 'empty' };

  if (PATTERNS.greeting.test(text)) return { intent: 'greeting' };
  if (PATTERNS.thanks.test(text)) return { intent: 'thanks' };

  const ref = text.match(REF_IN_TEXT);
  if (ref) return { intent: 'status', reference_number: ref[0].toUpperCase() };

  if (PATTERNS.live.test(text)) return { intent: 'live' };

  for (const f of FAQ) {
    if (f.re.test(text)) return { intent: 'faq', answer: f.answer, offerEscalation: !!f.offerEscalation };
  }

  if (PATTERNS.status.test(text)) return { intent: 'status' };
  if (PATTERNS.contact.test(text)) return { intent: 'contact' };

  return { intent: 'unknown' };
}

module.exports = { classify };
