'use strict';

const PROGRAMME_ID = 'utar-ise-kampar';
const CATEGORIES = ['Malaysian', 'international'];
const electiveGroups = ['general', 'option1', 'option2'];

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function invalid(message) {
  throw new ApiError(400, 'INVALID_INPUT', message);
}

function record(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(`${label} must be an object.`);
  if (Object.keys(value).some(key => !allowed.includes(key))) invalid(`${label} contains an unsupported field.`);
  return value;
}

function mode(value) {
  if (value !== 'official' && value !== 'simulation') invalid('Select mode explicitly: official or simulation.');
  return value;
}

function programme(value = PROGRAMME_ID) {
  identifier(value, 'programmeId');
  if (value !== PROGRAMME_ID) throw new ApiError(404, 'PROGRAMME_NOT_FOUND', 'The programme is outside the Module 3 catalogue.');
  return value;
}

function category(value) {
  if (!CATEGORIES.includes(value)) invalid('studentCategory must be Malaysian or international.');
  return value;
}

function identifier(value, label) {
  if (typeof value !== 'string' || value.length > 64 || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(value)) invalid(`${label} must be a valid identifier.`);
  return value;
}

function term(value) {
  if (!Number.isInteger(value) || value < 1 || value > 9) invalid('term must be an integer from 1 to 9.');
  return value;
}

function items(value, label, min, max) {
  if (!Array.isArray(value) || value.length < min || value.length > max) invalid(`${label} must contain ${min} to ${max} items.`);
  return value;
}

function unique(values, label) {
  if (new Set(values).size !== values.length) invalid(`${label} cannot contain duplicates.`);
  return values;
}

function ids(value, label, max) {
  return unique(items(value, label, 1, max).map(item => identifier(item, label)), label);
}

function electives(value) {
  record(value, electiveGroups, 'electives');
  return Object.fromEntries(Object.entries(value).map(([group, list]) => [group, ids(list, group, group === 'general' ? 3 : 1)]));
}

function actualDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function facts(value = {}) {
  record(value, ['programmeId', 'studentCategory', 'qualification', 'gradeACount', 'cgpa', 'intakeId', 'admitted', 'applicationDate'], 'facts');
  // Null and omitted are both missing. Supplied values must satisfy their types and ranges.
  const result = Object.fromEntries(Object.entries(value).filter(([, fact]) => fact !== null));
  if (result.programmeId !== undefined) programme(result.programmeId);
  if (result.studentCategory !== undefined) category(result.studentCategory);
  if (result.qualification !== undefined && !['STPM', 'A-Level', 'UEC', 'Foundation', 'Matriculation', 'Diploma'].includes(result.qualification)) {
    invalid('qualification is outside the supported qualification types.');
  }
  if (result.gradeACount !== undefined && (!Number.isInteger(result.gradeACount) || result.gradeACount < 0 || result.gradeACount > 20)) {
    invalid('gradeACount must be an integer from 0 to 20.');
  }
  if (result.cgpa !== undefined && (typeof result.cgpa !== 'string' || !/^(?:[0-3](?:\.\d{1,4})?|4(?:\.0{1,4})?)$/.test(result.cgpa))) {
    invalid('cgpa must be a decimal string from 0 to 4, with at most four decimal places.');
  }
  if (result.intakeId !== undefined) identifier(result.intakeId, 'intakeId');
  if (result.admitted !== undefined && typeof result.admitted !== 'boolean') invalid('admitted must be boolean.');
  if (result.applicationDate !== undefined && !actualDate(result.applicationDate)) invalid('applicationDate must be a valid YYYY-MM-DD date.');
  return result;
}

function checkFactCategory(values, studentCategory) {
  if (studentCategory !== undefined && values.studentCategory !== undefined && values.studentCategory !== studentCategory) {
    invalid('studentCategory must agree with facts.studentCategory.');
  }
}

function match(body) {
  record(body, ['mode', 'programmeId', 'studentCategory', 'facts'], 'Request');
  const result = { mode: mode(body.mode), programmeId: programme(body.programmeId), facts: facts(body.facts) };
  if (body.studentCategory !== undefined) result.studentCategory = category(body.studentCategory);
  checkFactCategory(result.facts, result.studentCategory);
  return result;
}

function transfer(row) {
  record(row, ['courseCode', 'approved', 'approvedCredits'], 'Transfer');
  identifier(row.courseCode, 'courseCode');
  if (row.approved !== true) invalid('Transfer scenarios require approved: true as a hypothetical input.');
  if (!Number.isInteger(row.approvedCredits) || row.approvedCredits < 1 || row.approvedCredits > 12) {
    invalid('approvedCredits must be an integer from 1 to 12.');
  }
  return row;
}

function exemption(row) {
  record(row, ['courseCode', 'replacementCode', 'approved'], 'Exemption');
  identifier(row.courseCode, 'courseCode');
  identifier(row.replacementCode, 'replacementCode');
  if (row.approved !== true) invalid('Exemption scenarios require approved: true as a hypothetical input.');
  return row;
}

function estimate(body) {
  record(body, ['mode', 'programmeId', 'studentCategory', 'scope', 'term', 'courseCodes', 'electives', 'transfers', 'exemptions',
    'includePeriodCharges', 'includeDeposit', 'includeTax', 'scholarships'], 'Request');
  const result = { ...body, mode: mode(body.mode), programmeId: programme(body.programmeId), studentCategory: category(body.studentCategory) };
  if (!['courses', 'trimester', 'programme'].includes(result.scope)) invalid('scope must be courses, trimester or programme.');
  if (result.term !== undefined) term(result.term);
  if (result.scope === 'trimester' && result.term === undefined) invalid('Specify term for trimester scope.');
  if (result.scope === 'programme' && result.term !== undefined) invalid('term is unavailable for programme scope.');
  if (result.scope === 'courses') {
    result.courseCodes = ids(body.courseCodes, 'courseCodes', 45);
    if (result.electives !== undefined) invalid('Use courseCodes for course scope.');
    if (result.term === undefined && (result.includePeriodCharges === true || result.includeDeposit === true)) invalid('Specify term for period charges or deposits.');
  } else if (result.courseCodes !== undefined) {
    invalid('courseCodes is available for course scope only.');
  }
  if (body.electives !== undefined) result.electives = electives(body.electives);
  for (const flag of ['includePeriodCharges', 'includeDeposit', 'includeTax']) {
    if (body[flag] !== undefined && typeof body[flag] !== 'boolean') invalid(`${flag} must be boolean.`);
  }
  if (body.includeTax && body.studentCategory !== 'international') invalid('The optional tax scenario is available for international students only.');
  for (const [field, parse] of [['transfers', transfer], ['exemptions', exemption]]) {
    if (body[field] !== undefined) {
      result[field] = items(body[field], field, 0, field === 'transfers' ? 12 : 45).map(parse);
      unique(result[field].map(row => row.courseCode), field);
    }
  }
  if (body.scholarships !== undefined) {
    const selection = record(body.scholarships, ['facts', 'awardIds'], 'Scholarship scenario');
    result.scholarships = { facts: facts(selection.facts) };
    checkFactCategory(result.scholarships.facts, result.studentCategory);
    if (selection.awardIds !== undefined) result.scholarships.awardIds = ids(selection.awardIds, 'awardIds', 6);
  }
  return result;
}

function query(value, fields = []) {
  record(value, ['mode', 'programmeId', ...fields], 'Query');
  const result = { ...value, mode: mode(value.mode), programmeId: programme(value.programmeId) };
  if (value.studentCategory !== undefined) category(value.studentCategory);
  if (value.term !== undefined) {
    if (typeof value.term !== 'string' || !/^[1-9]$/.test(value.term)) invalid('term must be an integer from 1 to 9.');
    result.term = Number(value.term);
  }
  if (value.group !== undefined && !['core', ...electiveGroups].includes(value.group)) invalid('group is outside the model.');
  return result;
}

function queryElectives(value) {
  const groups = {};
  for (const group of electiveGroups) {
    if (value[group] === undefined) continue;
    if (typeof value[group] !== 'string' || value[group].length > 200) invalid(`${group} must be a comma-separated list of course codes.`);
    groups[group] = value[group].split(',');
  }
  return electives(groups);
}

module.exports = { ApiError, CATEGORIES, invalid, category, estimate, match, query, queryElectives };
