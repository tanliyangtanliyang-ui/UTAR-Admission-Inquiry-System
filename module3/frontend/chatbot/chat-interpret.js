// Deterministic prototype grammar; no trained NLP model or confidence scores.
export function interpret(text) {
  const t = text.trim().toLowerCase();
  const result = { entities: {}, facts: {} };
  const e = result.entities;
  const aliases = /\b(?:ig|ise|information systems engineering)\b/;
  if (aliases.test(t)) e.programmeId = 'utar-ise-kampar';
  if (/\b(?:sungai long|medicine|accounting|business administration|computer science|software engineering|engineering programme)\b/.test(t) ||
      (/\b(?:programme|program)\s+(?:is|named|called)\s+/.test(t) && !aliases.test(t))) result.unsupportedProgramme = true;
  const local = /\b(?:malaysian|local|domestic)\b/.test(t);
  const international = /\b(?:international|foreign|overseas)\b/.test(t);
  if (local && international) result.ambiguous = true;
  else if (local) e.studentCategory = 'Malaysian';
  else if (international) e.studentCategory = 'international';
  const namedProgramme = t.match(/\b(?:fees?|tuition|costs?|estimate)\s+(?:for|of)\s+(.+)/);
  if (namedProgramme && !aliases.test(namedProgramme[1]) && !/\b(?:[a-z]{4}\d{4}|my|this|that|the|a course|one course|selected|full|whole|entire|programme|program|trimester|semester|term|malaysian|local|international|foreign|overseas|students?)\b/.test(namedProgramme[1])) result.unsupportedProgramme = true;
  const codes = [...new Set(text.toUpperCase().match(/\b[A-Z]{4}\d{4}\b/g) || [])];
  if (codes.length) { e.courseCodes = codes; e.scope = 'courses'; }
  const term = t.match(/\b(?:trimester|semester|term)\s*(\d+)\b/);
  if (term) { e.term = Number(term[1]); if (!codes.length) e.scope = 'trimester'; }
  if (/\b(?:full|whole|entire)\s+(?:programme|program|degree)|\bprogramme[- ]level\b/.test(t)) e.scope = 'programme';
  if (/\b(?:course[- ]level|selected courses|one course)\b/.test(t)) e.scope = 'courses';
  const q = t.match(/\b(stpm|a[- ]?levels?|uec|foundation|matriculation|diploma)\b/);
  if (q) result.facts.qualification = /^a/.test(q[1]) ? 'A-Level' : ({ stpm:'STPM', uec:'UEC', foundation:'Foundation', matriculation:'Matriculation', diploma:'Diploma' })[q[1]];
  const grade = t.match(/\b(\d{1,2})\s*(?:grade\s*)?a(?:'s|s)?\b|\bgrade a count\s*(\d{1,2})\b/);
  if (grade) result.facts.gradeACount = Number(grade[1] ?? grade[2]);
  const cgpa = t.match(/\bcgpa\s*(?:of|is|=|:)?\s*(\d(?:\.\d{1,4})?)\b/);
  if (cgpa) result.facts.cgpa = cgpa[1];
  if (/\b(?:synthetic|simulation)[ -]cohort\b/.test(t)) result.facts.intakeId = 'simulation-cohort';
  else if (/\b(?:intake|cohort)\b.*\b(?:20\d{2}|january|may|june|october|november)\b/.test(t)) result.realIntake = true;
  if (/\bnot admitted\b/.test(t)) result.facts.admitted = false;
  else if (/\badmitted\b/.test(t)) result.facts.admitted = true;
  const date = t.match(/\b(?:date|apply|applied|application)\s*(?:on|is|:)?\s*(\d{4}-\d{2}-\d{2})\b/);
  if (date) result.facts.applicationDate = date[1];
  const award = t.match(/\bsim-(?:merit|fixed|tuition-partner|resource-partner|discretionary|international-merit)\b/g);
  if (award) e.awardIds = [...new Set(award)];
  else {
    const names = [['international merit','sim-international-merit'],['discretionary','sim-discretionary'],['fixed tuition','sim-fixed'],
      ['partner tuition','sim-tuition-partner'],['partner resource','sim-resource-partner'],['merit award','sim-merit']];
    let remaining = t;
    const found = [];
    for (const [name, id] of names) {
      if (remaining.includes(name)) { found.push(id); remaining = remaining.replaceAll(name, ' '); }
    }
    if (found.length) e.awardIds = [...new Set(found)];
  }
  if (e.awardIds?.length && /\b(?:apply|use|choose|select)\b/.test(t) && /\b(?:and|plus)\b|\+/.test(t)) {
    let remaining=t;
    for(const id of e.awardIds)remaining=remaining.replaceAll(id,' ');
    for(const name of ['international merit','fixed tuition','partner tuition','partner resource','discretionary','merit award'])remaining=remaining.replaceAll(name,' ');
    remaining=remaining.replace(/\b(?:apply|use|choose|select|simulation|award|awards|scholarship|scholarships|the|and|plus)\b/g,' ').replace(/[+,!.?]/g,' ').trim();
    if(remaining)result.unresolvedAwardSelection=true;
  }
  if (/^(?:reset|start over|new conversation|clear conversation)[.!]?$/.test(t)) result.command = 'reset';
  else if (/\b(?:withdraw|revoke|stop|cancel)\s+(?:my\s+)?(?:academic\s+)?(?:simulation|consent)\b/.test(t)) result.command = 'withdraw';
  else if (/^(?:cancel|stop)[.!]?$/.test(t)) result.command = 'cancel';
  else if (/^(?:yes|yes please|i agree|i choose academic simulation|accept simulation|use simulation|simulate)[.!]?$/.test(t)) result.command = 'accept';
  else if (/^(?:no|no thanks|reject simulation|keep official information|official only)[.!]?$/.test(t)) result.command = 'reject';
  else if (/^(?:retry|try again)[.!]?$/.test(t)) result.command = 'retry';
  if (/\b(?:transfers?|exempt(?:ions?)?|replacements?|electives?|sst|tax)\b/.test(t)) result.inquiry = 'advanced';
  else if (/\b(?:net|after scholarship|remaining balance|integrated|apply.*award|apply.*scholarship)\b/.test(t) || award || e.awardIds) result.inquiry = 'net';
  else if (/\b(?:sources?|verified|verification|references?|last checked)\b/.test(t)) result.inquiry = 'sources';
  else if (/\b(?:loan|financial assistance|financial aid|ptptn|mara|epf|funding)\b/.test(t)) result.inquiry = 'assistance';
  else if (/\b(?:deadlines?|closing dates?)\b/.test(t)) result.inquiry = 'deadlines';
  else if (/\b(?:eligible|eligibility|qualify|match)\b/.test(t)) result.inquiry = 'match';
  else if (/\b(?:scholarship|scholarships|awards)\b/.test(t)) result.inquiry = 'scholarships';
  else if (/\b(?:tuition|fees?|cost|estimate|price)\b/.test(t) || codes.length || term) result.inquiry = 'fees';
  if (/^\s*(?:hi|hello|hey|help|what can you do)[!? .]*$/i.test(text)) result.greeting = true;
  return result;
}
