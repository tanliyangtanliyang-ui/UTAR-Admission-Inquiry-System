import model from './nlp-model.js';
import { decide, normalize } from './nlp-core.js';
import { interpret as deterministic } from './chat-interpret.js';

const mapping={module3_ask_tuition:'fees',fees_courses:'fees',fees_trimester:'fees',advanced:'advanced',module3_find_scholarship:'scholarships',match:'match',deadlines:'deadlines',net:'net',module3_ask_funding:'assistance',sources:'sources'};
export const classifyIntent=text=>decide(text,model);
// Domain and multi-goal guards are independent of the statistical posterior.
export function mixedInquiry(text){
  const t=normalize(text);
  return /\b(?:fee|tuition|course prices) (?:or|and) scholarship\b|\b(?:loans?|borrowing|repayment).*(?:and|or).*(?:deadlines?|closing dates?|exemptions?)\b|\b(?:exemptions?|transfers?).*(?:and|or).*(?:deadlines?|closing dates?|loans?)\b|\bcourse prices or eligibility\b|\bqualification or .*term fee\b|\beligibility and borrowing\b|\bnet cost or .*deadline\b|\b(?:then|and).*(?:library hours|dormitory availability)\b/.test(t);
}
export function outsideDomain(text){
  return /\b(?:library|hostel|dormitory|parking|cafeteria|shuttle|visa|mortgage|housing loan|bank account|atm|train fare|bus ticket|courier|weather|recipe|joke|swimming pool|sports centre|campus gym|binary search)\b|\b(?:admission|admissions|application) (?:status|form|decision|documents)\b|\b(?:entry|entrance|admission) (?:requirements?|score|grades?)\b|\b(?:debug|sorting algorithm|source code|transfer (?:this |a )?(?:photo|music|file))\b/.test(normalize(text));
}
export function interpretHybrid(text,{classifier=classifyIntent}={}){
  const parsed=deterministic(text);
  if(/\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+20\d{2}\b/i.test(text))parsed.realIntake=true;
  // No statistical class can create or override a command or a deterministic
  // category conflict. A command still needs the provider's current offer state.
  if(parsed.command||parsed.ambiguous)return {...parsed,nlp:{path:'deterministic_control'}};
  if(outsideDomain(text))return {entities:{},facts:{},nlp:{path:'rejected',reason:'outside_module3'}};
  if(mixedInquiry(text))return {entities:{},facts:{},nlp:{path:'rejected',reason:'multiple_goals'}};
  if(parsed.entities.courseCodes?.length||parsed.entities.term!==undefined)return {...parsed,nlp:{path:'deterministic_explicit_entity'}};
  const result=classifier(text);
  // Explicit slot corrections are not classification decisions.
  const slotOnly=!parsed.inquiry&&(Object.keys(parsed.entities).length||Object.keys(parsed.facts).length||parsed.realIntake||/\b(?:part[- ]time|full[- ]time|work[- ]based)\b/i.test(text));
  if(slotOnly||parsed.greeting)return {...parsed,nlp:{path:'deterministic_context'}};
  if(result.accepted&&mapping[result.intent]){
    parsed.inquiry=mapping[result.intent];
    if(result.intent==='fees_courses'&&!parsed.entities.scope)parsed.entities.scope='courses';
    if(result.intent==='fees_trimester'&&!parsed.entities.scope)parsed.entities.scope='trimester';
    return {...parsed,nlp:{path:'statistical',intent:result.intent,score:result.ranking[0].score,margin:result.margin}};
  }
  // Narrow fallback anchors preserve established short commands. They never
  // grant consent, change identity, calculate a number, or publish anything.
  if(parsed.inquiry&&/\b(?:fees?|tuition|scholarships?|sources?|references?|loans?|ptptn|epf|exemptions?|transfers?|net cost|cgpa|trimester|semester)\b/i.test(text)&&result.reason!=='out_of_scope')return {...parsed,nlp:{path:'deterministic_fallback',reason:result.reason}};
  return {entities:{},facts:{},nlp:{path:'rejected',reason:result.reason}};
}
