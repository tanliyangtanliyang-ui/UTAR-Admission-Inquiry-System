'use strict';

// This module accepts published repository records only. It never opens candidate
// JSON, computes fees, matches applicants, or changes publication state.
const KINDS = ['programme', 'indicative_fee', 'fee_group', 'scholarship_information', 'financial_assistance'];
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9:_-]{0,119}$/.test(value);
const str = (value, max = 2000) => typeof value === 'string' && value.trim() && value.length <= max && !/[\u0000-\u0008]/.test(value) && !/(?:[A-Z]:\\|database[\\/](?:local|staging|evidence)|DB_PASSWORD)/i.test(value);
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const timestamp = value => typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
const money = value => typeof value === 'string' && /^\d{1,10}\.\d{2}$/.test(value);
const texts = value => Array.isArray(value) && value.length <= 100 && value.every(x => str(x));
const safeURL = value => { try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && !['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname) && str(value, 2048); } catch { return false; } };
function nullable(value, check) { return value === null || check(value); }
function fields(object, required, optional = []) {
  return object && typeof object === 'object' && !Array.isArray(object) && required.every(k => Object.hasOwn(object, k)) && Object.keys(object).every(k => [...required, ...optional].includes(k));
}
function validatePayload(kind, p) {
  if (!KINDS.includes(kind) || !fields(p, ['title'], ['name','aliases','campus','faculty','duration','credits','mqaReference','studyVariants','intakes','amount','currency','variationPercent','taxNote','tuition','otherFees','totalFees','programmeIds','sponsor','description','conditions','benefit','durationNote','renewal','deadline','availability','stacking','routeType'])) return false;
  if (!str(p.title, 255)) return false;
  for (const k of ['name','campus','faculty','duration','mqaReference','taxNote','sponsor','description','benefit','durationNote','renewal','deadline','availability','stacking']) if (Object.hasOwn(p, k) && !nullable(p[k], x => str(x))) return false;
  for (const k of ['aliases','conditions']) if (Object.hasOwn(p, k) && !texts(p[k])) return false;
  if (p.credits !== undefined && !nullable(p.credits, x => Number.isInteger(x) && x > 0 && x <= 500)) return false;
  if (p.studyVariants !== undefined && (!Array.isArray(p.studyVariants) || p.studyVariants.length > 10 || !p.studyVariants.every(x => fields(x,['id','label']) && id(x.id) && str(x.label, 160)))) return false;
  if (p.intakes !== undefined && (!Array.isArray(p.intakes) || p.intakes.length > 30 || !p.intakes.every(x => fields(x,['id','label','startsOn']) && id(x.id) && str(x.label, 160) && date(x.startsOn)))) return false;
  if (kind === 'programme' && !(str(p.name, 255) && str(p.campus, 160))) return false;
  if (kind === 'indicative_fee' && !(money(p.amount) && p.currency === 'MYR' && nullable(p.variationPercent, x => typeof x === 'string' && /^(?:\d{1,2}(?:\.\d{1,2})?|100(?:\.00)?)$/.test(x)) && Object.hasOwn(p,'taxNote'))) return false;
  if (kind === 'fee_group') {
    if (p.currency !== 'MYR' || !Array.isArray(p.programmeIds) || !p.programmeIds.length || p.programmeIds.length > 100 || !p.programmeIds.every(id)) return false;
    for (const k of ['tuition','otherFees','totalFees']) if (!fields(p[k],['minimum','maximum']) || !money(p[k].minimum) || !money(p[k].maximum) || Number(p[k].minimum) > Number(p[k].maximum)) return false;
  }
  if (kind === 'scholarship_information' && !(Object.hasOwn(p,'benefit') && texts(p.conditions) && str(p.availability,160))) return false;
  if (kind === 'financial_assistance' && !['loan','savings_withdrawal','grant','scholarship','discretionary_emergency_assistance'].includes(p.routeType)) return false;
  return true;
}
function publicRecord(record, query, allowFixtures, now) {
  const fixture = record?.classification === 'engineering_test_fixture';
  if (!record || (fixture ? !allowFixtures : record.classification !== 'published_official_information') || !id(record.id) || !id(record.versionId) || !validatePayload(record.kind, record.payload)) return null;
  const publication = record.publication;
  if (!publication || publication.status !== 'published' || publication.decision !== 'approved' || !str(publication.authorId,120) || !str(publication.reviewerId,120) || publication.authorId === publication.reviewerId || !Array.isArray(publication.contributorIds) || publication.contributorIds.includes(publication.reviewerId)) return null;
  if (!timestamp(publication.publishedAt) || Date.parse(publication.publishedAt) > now || !timestamp(publication.reviewedAt) || Date.parse(publication.reviewedAt) > Date.parse(publication.publishedAt) || !date(publication.from) || (publication.to !== null && !date(publication.to))) return null;
  const today = new Date(now + 8 * 3600000).toISOString().slice(0,10);
  if (publication.from > today || (publication.to && publication.to < today)) return null;
  const scope = record.scope;
  if (!scope || !id(scope.programmeId) || !['Malaysian','international'].includes(scope.studentCategory) || !id(scope.studyVariant) || !['confirmed','unknown','not_applicable'].includes(scope.intakeStatus) || (scope.intakeStatus === 'confirmed' ? !id(scope.intakeId) : scope.intakeId !== null)) return null;
  for (const k of ['programmeId','studentCategory','studyVariant','intakeId']) if (query[k] !== undefined && scope[k] !== query[k]) return null;
  if (!texts(record.limitations) || !record.limitations.length || !Array.isArray(record.evidence) || !record.evidence.length) return null;
  if (record.evidence.length > 30 || !record.evidence.every(e =>
    id(e.sourceId) && safeURL(e.url) && str(e.title,255) && timestamp(e.collectedAt) && timestamp(e.checkedAt) && timestamp(e.reviewedAt) && timestamp(e.validUntil) &&
    e.approved === true && e.accessible === true && e.freshnessEnabled === true &&
    Number.isInteger(e.maxCheckAgeHours) && e.maxCheckAgeHours > 0 && Number.isInteger(e.maxReviewAgeDays) && e.maxReviewAgeDays > 0 &&
    Date.parse(e.collectedAt) <= Date.parse(e.reviewedAt) && Date.parse(e.checkedAt) <= now && Date.parse(e.reviewedAt) <= now && Date.parse(e.validUntil) >= now &&
    now - Date.parse(e.checkedAt) <= e.maxCheckAgeHours * 3600000 && now - Date.parse(e.reviewedAt) <= e.maxReviewAgeDays * 86400000 && nullable(e.effectivePeriod,x => str(x)))) return null;
  return { id:record.id,versionId:record.versionId,kind:record.kind,scope:{programmeId:scope.programmeId,studentCategory:scope.studentCategory,studyVariant:scope.studyVariant,intakeStatus:scope.intakeStatus,intakeId:scope.intakeId},data:structuredClone(record.payload),limitations:[...record.limitations],publication:{status:'published',publishedAt:publication.publishedAt,reviewedAt:publication.reviewedAt,from:publication.from,to:publication.to},sources:record.evidence.map(e => ({sourceId:e.sourceId,url:e.url,title:e.title,collectedAt:e.collectedAt,checkedAt:e.checkedAt,reviewedAt:e.reviewedAt,effectivePeriod:e.effectivePeriod})),classification:fixture ? 'engineering_test_fixture' : 'published_official_information' };
}
function createInformationService(reader, { clock = Date.now } = {}) {
  return async (kind, query) => {
    const unavailable = () => ({status:'unavailable',mode:'official',classification:'information_unavailable',information:null,records:[],reason:'approved_applicable_information_unavailable'});
    if (!reader?.readPublishedInformation || !KINDS.includes(kind)) return unavailable();
    try {
      const records = await reader.readPublishedInformation({kind,...query});
      if (!Array.isArray(records) || records.length > 1000) return unavailable();
      const fixtures = reader.engineeringFixtures === true && reader.storage === 'memory';
      const approved = records.filter(r => r.kind === kind).map(r => publicRecord(r,query,fixtures,clock())).filter(Boolean);
      const unique = [...new Map(approved.map(r => [r.versionId+':'+r.scope.programmeId+':'+r.scope.studentCategory+':'+r.scope.studyVariant+':'+r.scope.intakeId,r])).values()];
      if (!unique.length) return unavailable();
      return {status:'available',mode:'official',classification:fixtures ? 'engineering_test_fixture' : 'published_official_information',schemaVersion:1,resource:kind,records:unique,limitations:['Informational publication does not authorize personalized official calculations or scholarship matching.',...(fixtures ? ['Fictional engineering fixtures only; no genuine UTAR information or approvals.'] : [])]};
    } catch { return unavailable(); }
  };
}
module.exports = { createInformationService, validatePayload, publicRecord, KINDS };
